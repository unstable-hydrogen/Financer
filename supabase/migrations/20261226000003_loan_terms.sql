-- Loans can be charged daily, weekly or monthly. The rules stay the same for all of them: simple
-- addition on the original principal, completed periods only, and repayments pay charges first.
-- Existing loans keep their model, amounts and history.

-- These hold the amount or the rate for every model now, not only the weekly and monthly one.
alter table public.loans rename column weekly_charge to charge_amount;
alter table public.loans rename column monthly_rate_percent to rate_percent;

create function private.is_fixed(p_model public.charge_model) returns boolean
language sql immutable set search_path = '' as $$
  select p_model in ('daily_fixed', 'weekly_fixed', 'monthly_fixed');
$$;
create function private.is_percent(p_model public.charge_model) returns boolean
language sql immutable set search_path = '' as $$
  select p_model in ('daily_percent', 'monthly_percent');
$$;

do $$
declare c record;
begin
  for c in select conname from pg_catalog.pg_constraint
           where conrelid = 'public.loans'::regclass and contype = 'c'
             and pg_catalog.pg_get_constraintdef(oid) like '%charge_model%' loop
    execute format('alter table public.loans drop constraint %I', c.conname);
  end loop;
end $$;
-- Exactly the parameter the model needs, and no other.
alter table public.loans
  add constraint loans_charge_amount_check
    check ((charge_model in ('daily_fixed', 'weekly_fixed', 'monthly_fixed')) = (charge_amount is not null)),
  add constraint loans_charge_rate_check
    check ((charge_model in ('daily_percent', 'monthly_percent')) = (rate_percent is not null));

-- ---------------------------------------------------------------------------
-- Charge rules
-- ---------------------------------------------------------------------------

create or replace function public.charge_date(p_model public.charge_model, p_start date, p_n integer) returns date
language sql immutable set search_path = '' as $$
  select case
    when p_model in ('daily_fixed', 'daily_percent') then p_start + p_n
    when p_model = 'weekly_fixed' then p_start + 7 * p_n
    when p_model in ('monthly_fixed', 'monthly_percent') then (p_start + make_interval(months => p_n))::date
  end;
$$;

-- A period that ends on p_as_of counts as completed.
create or replace function public.periods_completed(p_model public.charge_model, p_start date, p_as_of date) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_model = 'none' or p_as_of <= p_start then 0
    when p_model in ('daily_fixed', 'daily_percent') then p_as_of - p_start
    when p_model = 'weekly_fixed' then (p_as_of - p_start) / 7
    else m.n - case when (p_start + make_interval(months => m.n))::date > p_as_of then 1 else 0 end
  end
  from (select ((extract(year from p_as_of) - extract(year from p_start)) * 12
              + extract(month from p_as_of) - extract(month from p_start))::integer as n) m;
$$;

drop function public.charge_per_period(public.charge_model, numeric, numeric, numeric);
-- Always based on the original principal: simple addition, never compounding.
create function public.charge_per_period(
  p_model public.charge_model, p_principal numeric, p_charge numeric, p_rate numeric
) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when p_model in ('daily_fixed', 'weekly_fixed', 'monthly_fixed') then p_charge
    when p_model in ('daily_percent', 'monthly_percent') then round(p_principal * p_rate / 100, 2)
    else 0
  end;
$$;

-- ---------------------------------------------------------------------------
-- Loans
-- ---------------------------------------------------------------------------

drop function private.check_loan_terms(numeric, date, public.charge_model, numeric, numeric, date);
create function private.check_loan_terms(
  p_principal numeric, p_on date, p_model public.charge_model, p_charge numeric, p_rate numeric, p_due date
) returns void
language plpgsql stable set search_path = '' as $$
begin
  perform private.check_money(p_principal);
  perform private.check_past(p_on);
  if private.is_fixed(p_model) then
    perform private.check_money(p_charge);
  elsif private.is_percent(p_model) then
    if p_rate is null or p_rate <= 0 or p_rate > 999 or p_rate <> round(p_rate, 4) then
      raise exception 'Enter a rate above 0 and up to 999 percent.';
    end if;
    if public.charge_per_period(p_model, p_principal, null, p_rate) <= 0 then
      raise exception 'This rate is too small to add a charge to this principal.';
    end if;
  end if;
  if p_due < p_on then
    raise exception 'The due date can''t be before the loan was given.';
  end if;
end $$;

drop function public.create_loan(uuid, uuid, numeric, date, public.charge_model, numeric, numeric, date, text);
create function public.create_loan(
  p_request_id uuid, p_borrower_id uuid, p_principal numeric, p_on date, p_model public.charge_model,
  p_charge numeric default null, p_rate numeric default null, p_due date default null, p_notes text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior public.loans;
  result uuid;
begin
  select * into prior from public.loans where user_id = uid and request_id = p_request_id;
  if found then
    if (prior.borrower_id, prior.principal, prior.disbursed_on, prior.charge_model, prior.charge_amount,
        prior.rate_percent, prior.due_on, prior.notes)
       is distinct from (p_borrower_id, p_principal, p_on, p_model, case when private.is_fixed(p_model) then p_charge end,
        case when private.is_percent(p_model) then p_rate end, p_due, coalesce(p_notes, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  perform private.check_loan_terms(p_principal, p_on, p_model, p_charge, p_rate, p_due);
  if not exists (select 1 from public.borrowers where id = p_borrower_id and user_id = uid) then
    raise exception 'That borrower doesn''t exist.';
  end if;
  insert into public.loans (user_id, request_id, borrower_id, principal, disbursed_on, charge_model,
                            charge_amount, rate_percent, due_on, notes)
  values (uid, p_request_id, p_borrower_id, p_principal, p_on, p_model,
          case when private.is_fixed(p_model) then p_charge end,
          case when private.is_percent(p_model) then p_rate end, p_due, coalesce(p_notes, ''))
  returning id into result;
  return result;
end $$;

drop function public.update_loan(uuid, numeric, date, public.charge_model, numeric, numeric, date, text);
create function public.update_loan(
  p_id uuid, p_principal numeric, p_on date, p_model public.charge_model,
  p_charge numeric default null, p_rate numeric default null, p_due date default null, p_notes text default ''
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  l public.loans;
  charge numeric := case when private.is_fixed(p_model) then p_charge end;
  rate numeric := case when private.is_percent(p_model) then p_rate end;
begin
  select * into l from public.loans where id = p_id and user_id = uid for update;
  if not found then raise exception 'That loan doesn''t exist.'; end if;
  perform private.check_loan_terms(p_principal, p_on, p_model, p_charge, p_rate, p_due);
  if exists (select 1 from public.repayments where loan_id = p_id)
     and (l.principal::numeric, l.disbursed_on, l.charge_model) is distinct from (p_principal, p_on, p_model)
      or exists (select 1 from public.repayments where loan_id = p_id)
     and (l.charge_amount::numeric is distinct from charge or l.rate_percent is distinct from rate) then
    raise exception 'The amount, start date and charges are locked once a repayment has been recorded.';
  end if;
  update public.loans
  set principal = p_principal, disbursed_on = p_on, charge_model = p_model, charge_amount = charge,
      rate_percent = rate, due_on = p_due, notes = coalesce(p_notes, '')
  where id = p_id;
end $$;

-- What the terms on the form would add, worked out by the rules above. Nothing is saved.
create function public.preview_loan(
  p_principal numeric, p_on date, p_model public.charge_model, p_charge numeric default null, p_rate numeric default null
) returns table (period_no integer, charged_on date, per_period text, charges text, owed text)
language plpgsql stable security definer set search_path = '' as $$
declare per numeric;
begin
  perform private.require_user();
  perform private.check_loan_terms(p_principal, p_on, p_model, p_charge, p_rate, null);
  per := public.charge_per_period(p_model, p_principal, p_charge, p_rate);
  return query
    select n, public.charge_date(p_model, p_on, n), round(per, 2)::text, round(per * n, 2)::text,
           round(p_principal + per * n, 2)::text
    from generate_series(1, 3) n where p_model <> 'none' order by n;
end $$;

-- The two functions below only follow the new column names.
create or replace function private.post_repayment(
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
         public.charge_per_period(l.charge_model, l.principal, l.charge_amount, l.rate_percent),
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

create or replace function public.loan_positions(p_as_of date, p_loan_id uuid default null, p_user_id uuid default null)
returns table (
  loan_id uuid, borrower_id uuid, principal numeric, per_period numeric,
  principal_recovered numeric, principal_waived numeric, principal_left numeric,
  charges_accrued numeric, charges_collected numeric, charges_waived numeric, charges_left numeric,
  next_charge_on date
)
language sql stable set search_path = '' as $$
  with b as (
    select l.*, public.charge_per_period(l.charge_model, l.principal, l.charge_amount, l.rate_percent) as per_period,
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

drop function public.loans_overview(date, uuid, uuid);
create function public.loans_overview(
  p_as_of date default null, p_borrower_id uuid default null, p_loan_id uuid default null
)
returns table (
  id uuid, borrower_id uuid, borrower_name text, principal text, disbursed_on date,
  charge_model public.charge_model, charge_amount text, rate_percent text, per_period text,
  due_on date, notes text,
  principal_recovered text, principal_waived text, principal_left text,
  charges_accrued text, charges_collected text, charges_waived text, charges_left text,
  outstanding text, next_charge_on date, status text, has_repayments boolean, last_repayment_on date
)
language sql stable set search_path = '' as $$
  with d as (select coalesce(p_as_of, public.my_today()) as as_of)
  select l.id, l.borrower_id, b.name, l.principal::text, l.disbursed_on, l.charge_model,
         l.charge_amount::text, trim_scale(l.rate_percent)::text, round(p.per_period, 2)::text,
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

grant execute on function
  public.charge_per_period(public.charge_model, numeric, numeric, numeric),
  public.create_loan(uuid, uuid, numeric, date, public.charge_model, numeric, numeric, date, text),
  public.update_loan(uuid, numeric, date, public.charge_model, numeric, numeric, date, text),
  public.preview_loan(numeric, date, public.charge_model, numeric, numeric),
  public.loans_overview(date, uuid, uuid)
to authenticated;
