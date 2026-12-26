-- Lending: charge accrual, repayment allocation, corrections and the ledger.
--
-- Charges are posted as rows only up to the latest active repayment. Later completed
-- periods are calculated when read, so no scheduled job is needed and a balance can be
-- asked for on any date.

-- When the user first entered a repayment. Corrections post it again but keep this time.
alter table public.repayments add column recorded_at timestamptz not null default now();

-- Few rows are ever corrected, so these stay small. Without them, deleting an account would
-- search every charge and repayment on the site once per correction.
create index loan_charge_events_correction_idx on public.loan_charge_events (correction_id) where correction_id is not null;
create index loan_charge_events_voided_idx on public.loan_charge_events (voided_by) where voided_by is not null;
create index repayments_correction_idx on public.repayments (correction_id) where correction_id is not null;
create index repayments_voided_idx on public.repayments (voided_by) where voided_by is not null;

-- ---------------------------------------------------------------------------
-- Charge rules (pure functions, no user data)
-- ---------------------------------------------------------------------------

-- Date on which period n completes. Months are always counted from the original date,
-- so 31 Jan gives 28/29 Feb, 31 Mar, 30 Apr.
create function public.charge_date(p_model public.charge_model, p_start date, p_n integer) returns date
language sql immutable set search_path = '' as $$
  select case p_model
    when 'weekly_fixed' then p_start + 7 * p_n
    when 'monthly_percent' then (p_start + make_interval(months => p_n))::date
  end;
$$;

-- A period that ends on p_as_of counts as completed.
create function public.periods_completed(p_model public.charge_model, p_start date, p_as_of date) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_model = 'none' or p_as_of <= p_start then 0
    when p_model = 'weekly_fixed' then (p_as_of - p_start) / 7
    else m.n - case when (p_start + make_interval(months => m.n))::date > p_as_of then 1 else 0 end
  end
  from (select ((extract(year from p_as_of) - extract(year from p_start)) * 12
              + extract(month from p_as_of) - extract(month from p_start))::integer as n) m;
$$;

-- Always based on the original principal: simple addition, never compounding.
create function public.charge_per_period(
  p_model public.charge_model, p_principal numeric, p_weekly numeric, p_rate numeric
) returns numeric
language sql immutable set search_path = '' as $$
  select case p_model
    when 'weekly_fixed' then p_weekly
    when 'monthly_percent' then round(p_principal * p_rate / 100, 2)
    else 0
  end;
$$;

-- ---------------------------------------------------------------------------
-- Loans
-- ---------------------------------------------------------------------------

create function private.check_loan_terms(
  p_principal numeric, p_on date, p_model public.charge_model, p_weekly numeric, p_rate numeric, p_due date
) returns void
language plpgsql stable set search_path = '' as $$
begin
  perform private.check_money(p_principal);
  perform private.check_past(p_on);
  if p_model = 'weekly_fixed' then
    perform private.check_money(p_weekly);
  elsif p_model = 'monthly_percent' then
    if p_rate is null or p_rate <= 0 or p_rate > 999 or p_rate <> round(p_rate, 4) then
      raise exception 'Enter a monthly rate above 0 and up to 999 percent.';
    end if;
    if public.charge_per_period(p_model, p_principal, null, p_rate) <= 0 then
      raise exception 'This rate is too small to add a charge to this principal.';
    end if;
  end if;
  if p_due < p_on then
    raise exception 'The due date can''t be before the loan was given.';
  end if;
end $$;

create function public.create_loan(
  p_request_id uuid, p_borrower_id uuid, p_principal numeric, p_on date, p_model public.charge_model,
  p_weekly numeric default null, p_rate numeric default null, p_due date default null, p_notes text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior public.loans;
  result uuid;
begin
  select * into prior from public.loans where user_id = uid and request_id = p_request_id;
  if found then
    if (prior.borrower_id, prior.principal, prior.disbursed_on, prior.charge_model, prior.weekly_charge,
        prior.monthly_rate_percent, prior.due_on, prior.notes)
       is distinct from (p_borrower_id, p_principal, p_on, p_model, case when p_model = 'weekly_fixed' then p_weekly end,
        case when p_model = 'monthly_percent' then p_rate end, p_due, coalesce(p_notes, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  perform private.check_loan_terms(p_principal, p_on, p_model, p_weekly, p_rate, p_due);
  if not exists (select 1 from public.borrowers where id = p_borrower_id and user_id = uid) then
    raise exception 'That borrower doesn''t exist.';
  end if;
  insert into public.loans (user_id, request_id, borrower_id, principal, disbursed_on, charge_model,
                            weekly_charge, monthly_rate_percent, due_on, notes)
  values (uid, p_request_id, p_borrower_id, p_principal, p_on, p_model,
          case when p_model = 'weekly_fixed' then p_weekly end,
          case when p_model = 'monthly_percent' then p_rate end, p_due, coalesce(p_notes, ''))
  returning id into result;
  return result;
end $$;

create function public.update_loan(
  p_id uuid, p_principal numeric, p_on date, p_model public.charge_model,
  p_weekly numeric default null, p_rate numeric default null, p_due date default null, p_notes text default ''
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  l public.loans;
  weekly numeric := case when p_model = 'weekly_fixed' then p_weekly end;
  rate numeric := case when p_model = 'monthly_percent' then p_rate end;
begin
  select * into l from public.loans where id = p_id and user_id = uid for update;
  if not found then raise exception 'That loan doesn''t exist.'; end if;
  perform private.check_loan_terms(p_principal, p_on, p_model, p_weekly, p_rate, p_due);
  if exists (select 1 from public.repayments where loan_id = p_id)
     and (l.principal::numeric, l.disbursed_on, l.charge_model) is distinct from (p_principal, p_on, p_model)
      or exists (select 1 from public.repayments where loan_id = p_id)
     and (l.weekly_charge::numeric is distinct from weekly or l.monthly_rate_percent is distinct from rate) then
    raise exception 'The amount, start date and charges are locked once a repayment has been recorded.';
  end if;
  update public.loans
  set principal = p_principal, disbursed_on = p_on, charge_model = p_model, weekly_charge = weekly,
      monthly_rate_percent = rate, due_on = p_due, notes = coalesce(p_notes, '')
  where id = p_id;
end $$;

create function public.delete_loan(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  perform 1 from public.loans where id = p_id and user_id = uid for update;
  if not found then raise exception 'That loan doesn''t exist.'; end if;
  if exists (select 1 from public.repayments where loan_id = p_id) then
    raise exception 'A loan with recorded repayments can''t be deleted.';
  end if;
  if exists (select 1 from public.loan_documents where loan_id = p_id) then
    raise exception 'Delete this loan''s documents first.';
  end if;
  delete from public.loans where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- Repayments
-- ---------------------------------------------------------------------------

-- The single place where a repayment is allocated. The caller holds the loan row lock
-- and guarantees that no later active repayment exists.
create function private.post_repayment(
  l public.loans, p_kind public.repayment_kind, p_amount numeric, p_on date, p_note text,
  p_request_id uuid, p_correction_id uuid, p_recorded_at timestamptz
) returns uuid
language plpgsql set search_path = '' as $$
declare
  principal_left numeric;
  charges_left numeric;
  charges_part numeric;
  last_period integer;
  result uuid;
begin
  select l.principal - coalesce(sum(a.principal_paid), 0), -coalesce(sum(a.charges_paid), 0)
  into principal_left, charges_left
  from public.repayments r join public.repayment_allocations a on a.repayment_id = r.id
  where r.loan_id = l.id and r.voided_by is null;

  if principal_left <= 0 then
    raise exception '%', format('This loan is already fully repaid before the %s of %s on %s.',
      p_kind, p_amount, private.show_date(p_on));
  end if;

  -- 1. Post every period completed up to and including the repayment date.
  select coalesce(max(period_no), 0) into last_period
  from public.loan_charge_events where loan_id = l.id and voided_by is null;
  insert into public.loan_charge_events (user_id, loan_id, period_no, accrued_on, amount, correction_id)
  select l.user_id, l.id, n, public.charge_date(l.charge_model, l.disbursed_on, n),
         public.charge_per_period(l.charge_model, l.principal, l.weekly_charge, l.monthly_rate_percent),
         p_correction_id
  from generate_series(last_period + 1,
         public.periods_completed(l.charge_model, l.disbursed_on, p_on)) n;

  select charges_left + coalesce(sum(amount), 0) into charges_left
  from public.loan_charge_events where loan_id = l.id and voided_by is null;

  if p_amount > principal_left + charges_left then
    raise exception '%', format('A %s of %s on %s is more than the %s owed on that date.',
      p_kind, p_amount, private.show_date(p_on), (principal_left + charges_left)::text);
  end if;

  -- 2. Charges first, then principal.
  charges_part := least(p_amount, charges_left);
  insert into public.repayments (user_id, loan_id, kind, amount, paid_on, note, request_id, correction_id, recorded_at)
  values (l.user_id, l.id, p_kind, p_amount, p_on, coalesce(p_note, ''), p_request_id, p_correction_id, p_recorded_at)
  returning id into result;
  insert into public.repayment_allocations
    (user_id, loan_id, repayment_id, charges_before, principal_before,
     charges_paid, principal_paid, charges_after, principal_after)
  values (l.user_id, l.id, result, charges_left, principal_left,
          charges_part, p_amount - charges_part,
          charges_left - charges_part, principal_left - (p_amount - charges_part));
  return result;
end $$;

create function public.record_repayment(
  p_request_id uuid, p_loan_id uuid, p_amount numeric, p_on date,
  p_kind public.repayment_kind default 'payment', p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  l public.loans;
  prior public.repayments;
  latest date;
begin
  select * into l from public.loans where id = p_loan_id and user_id = uid for update;
  if not found then raise exception 'That loan doesn''t exist.'; end if;
  select * into prior from public.repayments where user_id = uid and request_id = p_request_id;
  if found then
    if (prior.loan_id, prior.amount, prior.paid_on, prior.kind, prior.note)
       is distinct from (p_loan_id, p_amount, p_on, p_kind, coalesce(p_note, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  perform private.check_money(p_amount);
  perform private.check_past(p_on);
  if p_on < l.disbursed_on then
    raise exception 'The date can''t be before the loan was given.';
  end if;
  select max(paid_on) into latest from public.repayments where loan_id = l.id and voided_by is null;
  if p_on < latest then
    raise exception '%', format('A later repayment exists on %s. Give a reason to add this one before it.',
      private.show_date(latest));
  end if;
  return private.post_repayment(l, p_kind, p_amount, p_on, p_note, p_request_id, null, now());
end $$;

-- Adds an earlier repayment, or replaces or removes one. Everything from that point on is
-- marked as replaced (never erased) and posted again with the same allocation code.
create function public.correct_repayment(
  p_request_id uuid, p_loan_id uuid, p_action text, p_reason text,
  p_repayment_id uuid default null, p_amount numeric default null, p_on date default null,
  p_kind public.repayment_kind default 'payment', p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  l public.loans;
  target public.repayments;
  correction uuid;
  kept_until date;
  r record;
begin
  select * into l from public.loans where id = p_loan_id and user_id = uid for update;
  if not found then raise exception 'That loan doesn''t exist.'; end if;
  if exists (select 1 from public.loan_corrections where user_id = uid and request_id = p_request_id) then
    raise exception 'This correction has already been made.';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Give a reason for this correction.';
  end if;
  if p_action not in ('add', 'replace', 'remove') then
    raise exception 'Unknown correction.';
  end if;
  if p_action <> 'remove' then
    perform private.check_money(p_amount);
    perform private.check_past(p_on);
    if p_on < l.disbursed_on then
      raise exception 'The date can''t be before the loan was given.';
    end if;
  end if;
  if p_action <> 'add' then
    select * into target from public.repayments
    where id = p_repayment_id and loan_id = l.id and voided_by is null;
    if not found then raise exception 'That repayment doesn''t exist or was already replaced.'; end if;
  end if;

  insert into public.loan_corrections (user_id, loan_id, reason, request_id)
  values (uid, l.id, btrim(p_reason), p_request_id) returning id into correction;

  update public.repayments x set voided_by = correction
  where x.loan_id = l.id and x.voided_by is null
    and ((p_action <> 'add' and (x.paid_on, x.seq) >= (target.paid_on, target.seq))
      or (p_action <> 'remove' and x.paid_on > p_on));

  -- Keep the rule that charges are posted only up to the latest active repayment.
  select coalesce(max(paid_on), l.disbursed_on) into kept_until
  from public.repayments where loan_id = l.id and voided_by is null;
  update public.loan_charge_events set voided_by = correction
  where loan_id = l.id and voided_by is null and accrued_on > kept_until;

  for r in
    select e.* from (
      -- A repayment moved to another day goes after those already on that day.
      select case when x.id = target.id and x.paid_on <> p_on then 9223372036854775807 else x.seq end as seq,
             case when x.id = target.id then p_kind else x.kind end as kind,
             case when x.id = target.id then p_amount else x.amount::numeric end as amount,
             case when x.id = target.id then p_on else x.paid_on end as paid_on,
             case when x.id = target.id then p_note else x.note end as note,
             x.recorded_at
      from public.repayments x
      where x.voided_by = correction and not (p_action = 'remove' and x.id = target.id)
      union all
      select 9223372036854775807, p_kind, p_amount, p_on, p_note, now() where p_action = 'add'
    ) e
    order by e.paid_on, e.seq
  loop
    perform private.post_repayment(l, r.kind, r.amount, r.paid_on, r.note, gen_random_uuid(), correction, r.recorded_at);
  end loop;
  return correction;
end $$;

-- ---------------------------------------------------------------------------
-- Readers
-- ---------------------------------------------------------------------------

-- Balances of every loan on a date. Numeric, for use by other SQL; the app reads the
-- text versions below.
-- p_loan_id limits the work to a single loan. These are the caller's own loans, unless a function
-- that Row Level Security doesn't apply to asks for another user's with p_user_id.
create function public.loan_positions(p_as_of date, p_loan_id uuid default null, p_user_id uuid default null)
returns table (
  loan_id uuid, borrower_id uuid, principal numeric, per_period numeric,
  principal_recovered numeric, principal_waived numeric, principal_left numeric,
  charges_accrued numeric, charges_collected numeric, charges_waived numeric, charges_left numeric,
  next_charge_on date
)
language sql stable set search_path = '' as $$
  with b as (
    select l.*, public.charge_per_period(l.charge_model, l.principal, l.weekly_charge, l.monthly_rate_percent) as per_period,
           public.periods_completed(l.charge_model, l.disbursed_on, p_as_of) as periods,
           coalesce(p.principal_paid, 0) as principal_paid, coalesce(p.principal_waived, 0) as principal_waived,
           coalesce(p.charges_paid, 0) as charges_paid, coalesce(p.charges_waived, 0) as charges_waived,
           l.principal - coalesce(p.principal_paid, 0) - coalesce(p.principal_waived, 0) as principal_left,
           coalesce(c.last_period, 0) as last_period, coalesce(c.amount, 0) as posted
    from public.loans l
    -- One lookup per loan, so the time taken grows in step with the number of loans.
    cross join lateral (
      select sum(a.principal_paid) filter (where r.kind = 'payment') as principal_paid,
             sum(a.principal_paid) filter (where r.kind = 'waiver') as principal_waived,
             sum(a.charges_paid) filter (where r.kind = 'payment') as charges_paid,
             sum(a.charges_paid) filter (where r.kind = 'waiver') as charges_waived
      from public.repayments r join public.repayment_allocations a on a.repayment_id = r.id
      where r.loan_id = l.id and r.voided_by is null and r.paid_on <= p_as_of
    ) p
    cross join lateral (
      select max(e.period_no) as last_period, sum(e.amount) as amount
      from public.loan_charge_events e
      where e.loan_id = l.id and e.voided_by is null and e.accrued_on <= p_as_of
    ) c
    where l.disbursed_on <= p_as_of and (p_loan_id is null or l.id = p_loan_id)
      and l.user_id = coalesce(p_user_id, (select auth.uid()))
  ),
  a as (
    select b.*, b.posted + case when b.principal_left > 0
      then greatest(b.periods - b.last_period, 0) * b.per_period else 0 end as accrued
    from b
  )
  select a.id, a.borrower_id, a.principal::numeric, a.per_period, a.principal_paid, a.principal_waived,
         a.principal_left, a.accrued, a.charges_paid, a.charges_waived,
         a.accrued - a.charges_paid - a.charges_waived,
         case when a.principal_left > 0
           then public.charge_date(a.charge_model, a.disbursed_on, a.periods + 1) end
  from a;
$$;

create function public.loans_overview(
  p_as_of date default null, p_borrower_id uuid default null, p_loan_id uuid default null
)
returns table (
  id uuid, borrower_id uuid, borrower_name text, principal text, disbursed_on date,
  charge_model public.charge_model, weekly_charge text, monthly_rate_percent text, per_period text,
  due_on date, notes text,
  principal_recovered text, principal_waived text, principal_left text,
  charges_accrued text, charges_collected text, charges_waived text, charges_left text,
  outstanding text, next_charge_on date, status text, has_repayments boolean, last_repayment_on date
)
language sql stable set search_path = '' as $$
  with d as (select coalesce(p_as_of, public.my_today()) as as_of)
  select l.id, l.borrower_id, b.name, l.principal::text, l.disbursed_on, l.charge_model,
         l.weekly_charge::text, trim_scale(l.monthly_rate_percent)::text, round(p.per_period, 2)::text,
         l.due_on, l.notes,
         round(p.principal_recovered, 2)::text, round(p.principal_waived, 2)::text, round(p.principal_left, 2)::text,
         round(p.charges_accrued, 2)::text, round(p.charges_collected, 2)::text,
         round(p.charges_waived, 2)::text, round(p.charges_left, 2)::text,
         round(p.principal_left + p.charges_left, 2)::text, p.next_charge_on,
         case when p.principal_left = 0 then 'closed' when l.due_on < d.as_of then 'overdue' else 'active' end,
         exists (select 1 from public.repayments r where r.loan_id = l.id),
         (select max(r.paid_on) from public.repayments r where r.loan_id = l.id and r.voided_by is null)
  from d
  cross join lateral public.loan_positions(d.as_of, p_loan_id) p
  join public.loans l on l.id = p.loan_id
  join public.borrowers b on b.id = l.borrower_id
  where (p_borrower_id is null or l.borrower_id = p_borrower_id)
    and (p_loan_id is null or l.id = p_loan_id)
  order by (p.principal_left = 0), l.due_on nulls last, l.disbursed_on desc, l.id;
$$;

create function public.lending_summary(p_as_of date default null)
returns table (
  principal_lent text, principal_recovered text, principal_waived text, principal_left text,
  charges_accrued text, charges_collected text, charges_waived text, charges_left text,
  outstanding text, open_loans integer, overdue_loans integer
)
language sql stable set search_path = '' as $$
  with d as (select coalesce(p_as_of, public.my_today()) as as_of)
  select round(coalesce(sum(p.principal), 0), 2)::text,
         round(coalesce(sum(p.principal_recovered), 0), 2)::text,
         round(coalesce(sum(p.principal_waived), 0), 2)::text,
         round(coalesce(sum(p.principal_left), 0), 2)::text,
         round(coalesce(sum(p.charges_accrued), 0), 2)::text,
         round(coalesce(sum(p.charges_collected), 0), 2)::text,
         round(coalesce(sum(p.charges_waived), 0), 2)::text,
         round(coalesce(sum(p.charges_left), 0), 2)::text,
         round(coalesce(sum(p.principal_left + p.charges_left), 0), 2)::text,
         (count(*) filter (where p.principal_left > 0))::integer,
         (count(*) filter (where p.principal_left > 0 and l.due_on < d.as_of))::integer
  from d
  cross join lateral public.loan_positions(d.as_of) p
  join public.loans l on l.id = p.loan_id;
$$;

create function public.borrowers_overview(p_as_of date default null)
returns table (
  id uuid, name text, phone text, open_loans integer, total_loans integer,
  principal_lent text, principal_recovered text, charges_accrued text, charges_collected text,
  principal_left text, charges_left text, outstanding text
)
language sql stable set search_path = '' as $$
  select b.id, b.name, b.phone,
         (count(p.loan_id) filter (where p.principal_left > 0))::integer, count(p.loan_id)::integer,
         round(coalesce(sum(p.principal), 0), 2)::text,
         round(coalesce(sum(p.principal_recovered), 0), 2)::text,
         round(coalesce(sum(p.charges_accrued), 0), 2)::text,
         round(coalesce(sum(p.charges_collected), 0), 2)::text,
         round(coalesce(sum(p.principal_left), 0), 2)::text,
         round(coalesce(sum(p.charges_left), 0), 2)::text,
         round(coalesce(sum(p.principal_left + p.charges_left), 0), 2)::text
  from public.borrowers b
  left join public.loan_positions(coalesce(p_as_of, public.my_today())) p on p.borrower_id = b.id
  group by b.id
  order by coalesce(sum(p.principal_left + p.charges_left), 0) desc, lower(b.name);
$$;

-- Every charge up to a date: those already posted, then the completed periods since.
create function public.loan_charges(p_as_of date, p_loan_id uuid default null)
returns table (loan_id uuid, period_no integer, accrued_on date, amount numeric)
language sql stable set search_path = '' as $$
  with posted as (
    select e.loan_id, e.period_no, e.accrued_on, e.amount::numeric as amount
    from public.loan_charge_events e
    where e.voided_by is null and e.accrued_on <= p_as_of and (p_loan_id is null or e.loan_id = p_loan_id)
  ),
  latest as (select posted.loan_id, max(posted.period_no) as period_no from posted group by posted.loan_id)
  select * from posted
  union all
  select l.id, n, public.charge_date(l.charge_model, l.disbursed_on, n), p.per_period
  from public.loan_positions(p_as_of, p_loan_id) p
  join public.loans l on l.id = p.loan_id
  left join latest on latest.loan_id = l.id
  cross join lateral generate_series(coalesce(latest.period_no, 0) + 1,
    public.periods_completed(l.charge_model, l.disbursed_on, p_as_of)) n
  where p.principal_left > 0;
$$;

-- Chronological ledger with the balance after every event. On the same day, charges come
-- before repayments because they are allocated in that order.
create function public.loan_ledger(p_loan_id uuid, p_as_of date default null)
returns table (
  line integer, event text, event_date date, amount text, period_no integer, repayment_id uuid, note text,
  charges_part text, principal_part text, principal_left text, charges_left text, outstanding text
)
language sql stable set search_path = '' as $$
  with l as (select * from public.loans where id = p_loan_id),
  d as (select coalesce(p_as_of, public.my_today()) as as_of),

  e as (
    select 'loan' as event, l.disbursed_on as event_date, 0 as rank, 0::bigint as ord, l.principal::numeric as amount,
           null::integer as period_no, null::uuid as repayment_id, l.notes as note,
           0::numeric as charges_part, 0::numeric as principal_part,
           l.principal::numeric as principal_change, 0::numeric as charges_change
    from l, d where l.disbursed_on <= d.as_of
    union all
    select 'charge', c.accrued_on, 1, c.period_no, c.amount, c.period_no, null, '', 0, 0, 0, c.amount
    from d cross join lateral public.loan_charges(d.as_of, p_loan_id) c
    union all
    select r.kind::text, r.paid_on, 2, r.seq, r.amount, null, r.id, r.note,
           a.charges_paid, a.principal_paid, -a.principal_paid, -a.charges_paid
    from public.repayments r join public.repayment_allocations a on a.repayment_id = r.id cross join d
    where r.loan_id = p_loan_id and r.voided_by is null and r.paid_on <= d.as_of
  ),
  w as (
    select e.*, row_number() over o as line,
           sum(e.principal_change) over o as principal_left, sum(e.charges_change) over o as charges_left
    from e window o as (order by e.event_date, e.rank, e.ord)
  )
  select w.line::integer, w.event, w.event_date, round(w.amount, 2)::text, w.period_no, w.repayment_id, w.note,
         round(w.charges_part, 2)::text, round(w.principal_part, 2)::text,
         round(w.principal_left, 2)::text, round(w.charges_left, 2)::text,
         round(w.principal_left + w.charges_left, 2)::text
  from w order by w.line;
$$;

-- Runs the real operation and then undoes it, so a preview can never disagree with the result.
create function public.preview_repayment(
  p_loan_id uuid, p_action text, p_repayment_id uuid default null, p_amount numeric default null,
  p_on date default null, p_kind public.repayment_kind default 'payment'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  request uuid := gen_random_uuid();
  posted uuid;
  correction uuid;
  result jsonb;
begin
  begin
    if p_action = 'record' then
      posted := public.record_repayment(request, p_loan_id, p_amount, p_on, p_kind);
    else
      correction := public.correct_repayment(request, p_loan_id, p_action, 'Preview', p_repayment_id,
                                             p_amount, p_on, p_kind);
    end if;
    select jsonb_build_object('entries', coalesce(jsonb_agg(jsonb_build_object(
      'kind', r.kind, 'paid_on', r.paid_on, 'amount', r.amount::text,
      'charges_paid', a.charges_paid::text, 'principal_paid', a.principal_paid::text,
      'charges_after', a.charges_after::text, 'principal_after', a.principal_after::text,
      'outstanding_after', (a.charges_after + a.principal_after)::text) order by r.paid_on, r.seq), '[]'))
    into result
    from public.repayments r join public.repayment_allocations a on a.repayment_id = r.id
    where r.user_id = uid and (r.id = posted or r.correction_id = correction);
    select result || jsonb_build_object('outstanding_today', (p.principal_left + p.charges_left)::text)
    into result
    from public.loan_positions(public.my_today(), p_loan_id) p;
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then
    return result;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Documents (the file itself is protected by storage policies)
-- ---------------------------------------------------------------------------

create function public.add_loan_document(
  p_loan_id uuid, p_path text, p_name text, p_mime text, p_size integer
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  result uuid;
begin
  perform 1 from public.loans where id = p_loan_id and user_id = uid for update;
  if not found then raise exception 'That loan doesn''t exist.'; end if;
  -- Paths are made from the file's content, so the same file sent again is already here.
  select id into result from public.loan_documents where user_id = uid and storage_path = p_path;
  if found then return result; end if;
  if (select count(*) from public.loan_documents where loan_id = p_loan_id) >= 10 then
    raise exception 'A loan can have up to 10 documents.';
  end if;
  insert into public.loan_documents (user_id, loan_id, storage_path, file_name, mime_type, size_bytes)
  values (uid, p_loan_id, p_path, p_name, p_mime, p_size) returning id into result;
  return result;
end $$;

create function public.remove_loan_document(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  delete from public.loan_documents where id = p_id and user_id = uid;
  if not found then raise exception 'That document doesn''t exist.'; end if;
end $$;

grant execute on function
  public.charge_date(public.charge_model, date, integer),
  public.periods_completed(public.charge_model, date, date),
  public.charge_per_period(public.charge_model, numeric, numeric, numeric),
  public.create_loan(uuid, uuid, numeric, date, public.charge_model, numeric, numeric, date, text),
  public.update_loan(uuid, numeric, date, public.charge_model, numeric, numeric, date, text),
  public.delete_loan(uuid),
  public.record_repayment(uuid, uuid, numeric, date, public.repayment_kind, text),
  public.correct_repayment(uuid, uuid, text, text, uuid, numeric, date, public.repayment_kind, text),
  public.preview_repayment(uuid, text, uuid, numeric, date, public.repayment_kind),
  public.loan_positions(date, uuid, uuid),
  public.loans_overview(date, uuid, uuid),
  public.lending_summary(date),
  public.borrowers_overview(date),
  public.loan_charges(date, uuid),
  public.loan_ledger(uuid, date),
  public.add_loan_document(uuid, text, text, text, integer),
  public.remove_loan_document(uuid)
to authenticated;
