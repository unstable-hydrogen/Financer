-- Owing: people who owe the user money without any interest, kept apart from Lending.
--
-- It is stored like a loan without charges, so that repayments, corrections, the balance, the
-- calendar and "when can I lend" treat it with the same tested code. Everything that is about
-- lending leaves it out. No existing record changes.

alter table public.loans add column is_owing boolean not null default false;
alter table public.loans add constraint loans_owing_check check (not is_owing or charge_model = 'none');

-- Takes a name. Someone who is known already isn't added a second time.
create function public.create_owing(
  p_request_id uuid, p_person text, p_amount numeric, p_on date, p_due date default null, p_notes text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  person uuid;
  result uuid;
begin
  select id into result from public.loans where user_id = uid and request_id = p_request_id;
  if found then return result; end if;
  perform private.check_loan_terms(p_amount, p_on, 'none', null, null, p_due);
  if coalesce(btrim(p_person), '') = '' then raise exception 'Enter a name.'; end if;
  select id into person from public.borrowers
  where user_id = uid and lower(btrim(name)) = lower(btrim(p_person)) order by created_at, id limit 1;
  if not found then
    insert into public.borrowers (user_id, name) values (uid, btrim(p_person)) returning id into person;
  end if;
  insert into public.loans (user_id, request_id, borrower_id, principal, disbursed_on, charge_model, due_on, notes, is_owing)
  values (uid, p_request_id, person, p_amount, p_on, 'none', p_due, coalesce(p_notes, ''), true)
  returning id into result;
  return result;
end $$;

drop function public.loans_overview(date, uuid, uuid);
create function public.loans_overview(
  p_as_of date default null, p_borrower_id uuid default null, p_loan_id uuid default null,
  p_owing boolean default false
)
returns table (
  id uuid, borrower_id uuid, borrower_name text, principal text, disbursed_on date,
  charge_model public.charge_model, charge_amount text, rate_percent text, per_period text,
  due_on date, notes text,
  principal_recovered text, principal_waived text, principal_left text,
  charges_accrued text, charges_collected text, charges_waived text, charges_left text,
  outstanding text, next_charge_on date, status text, has_repayments boolean, last_repayment_on date, is_owing boolean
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
         (select max(r.paid_on) from public.repayments r where r.loan_id = l.id and r.voided_by is null), l.is_owing
  from d
  cross join lateral public.loan_positions(d.as_of, p_loan_id) p
  join public.loans l on l.id = p.loan_id
  join public.borrowers b on b.id = l.borrower_id
  where (p_borrower_id is null or l.borrower_id = p_borrower_id)
    and (l.id = p_loan_id or p_loan_id is null and l.is_owing = p_owing)
  order by (p.principal_left = 0), l.due_on nulls last, l.disbursed_on desc, l.id;
$$;

create or replace function public.lending_summary(p_as_of date default null)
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
  join public.loans l on l.id = p.loan_id and not l.is_owing;
$$;

drop function public.borrowers_overview(date);
-- only_owing marks people who are here because they owe money without interest, and nothing else.
create function public.borrowers_overview(p_as_of date default null)
returns table (
  id uuid, name text, phone text, open_loans integer, total_loans integer,
  principal_lent text, principal_recovered text, charges_accrued text, charges_collected text,
  principal_left text, charges_left text, outstanding text, only_owing boolean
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
         round(coalesce(sum(p.principal_left + p.charges_left), 0), 2)::text,
         count(p.loan_id) = 0 and exists (select 1 from public.loans o where o.borrower_id = b.id and o.is_owing)
  from public.borrowers b
  left join (
    select x.* from public.loan_positions(coalesce(p_as_of, public.my_today())) x join public.loans l on l.id = x.loan_id and not l.is_owing
  ) p on p.borrower_id = b.id
  group by b.id
  order by coalesce(sum(p.principal_left + p.charges_left), 0) desc, lower(b.name);
$$;

create or replace function public.lending_by_month(p_months integer default 12, p_today date default null)
returns table (
  month date, lent text, principal_recovered text, charges_collected text, collected text, charges_accrued text
)
language sql stable set search_path = '' as $$
  with t as (select coalesce(p_today, public.my_today()) as today),
  m as (
    select (date_trunc('month', t.today) - make_interval(months => n))::date as month
    from t, generate_series(0, least(greatest(p_months, 1), 60) - 1) n
  ),
  l as (
    select date_trunc('month', disbursed_on)::date as month, sum(principal) as lent
    from public.loans where not is_owing group by 1
  ),
  r as (
    select date_trunc('month', r.paid_on)::date as month, sum(a.principal_paid) as principal, sum(a.charges_paid) as charges
    from public.repayments r join public.repayment_allocations a on a.repayment_id = r.id
    join public.loans l on l.id = r.loan_id and not l.is_owing
    where r.voided_by is null and r.kind = 'payment' group by 1
  ),
  c as (
    select date_trunc('month', x.accrued_on)::date as month, sum(x.amount) as accrued
    from t cross join lateral public.loan_charges(t.today) x group by 1
  )
  select m.month, round(coalesce(l.lent, 0), 2)::text, round(coalesce(r.principal, 0), 2)::text,
         round(coalesce(r.charges, 0), 2)::text, round(coalesce(r.principal + r.charges, 0), 2)::text,
         round(coalesce(c.accrued, 0), 2)::text
  from m left join l using (month) left join r using (month) left join c using (month)
  order by m.month;
$$;

create or replace function public.receipts(
  p_from date default null, p_to date default null, p_borrower_id uuid default null, p_limit integer default 200
)
returns table (
  id uuid, loan_id uuid, borrower_id uuid, borrower_name text, loan_principal text, paid_on date, amount text,
  charges_part text, principal_part text, note text
)
language sql stable set search_path = '' as $$
  select r.id, r.loan_id, b.id, b.name, l.principal::text, r.paid_on, r.amount::text,
         a.charges_paid::text, a.principal_paid::text, r.note
  from public.repayments r
  join public.repayment_allocations a on a.repayment_id = r.id
  join public.loans l on l.id = r.loan_id
  join public.borrowers b on b.id = l.borrower_id
  where r.voided_by is null and r.kind = 'payment'
    and (p_from is null or r.paid_on >= p_from) and (p_to is null or r.paid_on <= p_to)
    and (p_borrower_id is null or b.id = p_borrower_id and not l.is_owing)
  order by r.paid_on desc, r.seq desc
  limit least(greatest(p_limit, 1), 500);
$$;

create or replace function public.refresh_notifications() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  me public.profiles;
begin
  select * into me from public.profiles where id = uid;
  if not found then return 0; end if;

  with due as (
    select r.id as reminder_id, r.title, 'Due ' || private.show_date(r.due_on) as body, '/reminders' as link,
           'reminder:' || r.id || ':' || extract(epoch from private.due_moment(r, me.timezone))::bigint as key
    from public.reminders r
    where me.notify_reminders and r.user_id = uid and r.status = 'pending' and r.notify
      and private.due_moment(r, me.timezone) <= now()
    union all
    -- RLS doesn't apply in here, so the calculation is told whose loans to use.
    select null,
           left(case when l.is_owing then b.name || ' hasn''t paid you back yet'
                     when c.source = 'due' then 'Loan to ' || b.name || ' is overdue'
                              else 'Payment from ' || b.name || ' is overdue' end, 200),
           'Was due ' || private.show_date(c.expected_on), '/lending/loans/' || l.id,
           'overdue:' || coalesce(c.collection_id, l.id) || ':' || c.expected_on
    from public.collection_positions(null, uid) c
    join public.loans l on l.id = c.loan_id
    join public.borrowers b on b.id = c.borrower_id
    where me.notify_overdue_loans and c.status = 'overdue'
  ),
  dealt_with as (
    update public.notifications n set read_at = now()
    where n.user_id = uid and n.read_at is null and not exists (select 1 from due where due.key = n.dedupe_key)
  )
  insert into public.notifications (user_id, reminder_id, title, body, link, dedupe_key)
  select uid, due.reminder_id, due.title, due.body, due.link, due.key from due
  on conflict (user_id, dedupe_key) do nothing;

  return (select count(*) from public.notifications where user_id = uid and read_at is null);
end $$;

create or replace function public.progress_summary(p_goal_id uuid default null, p_today date default null)
returns table (
  target text, target_date date, available text, had_before text, set_aside text, lent_out text, charges_due text, matured text, reserved text,
  actual text, expected text, difference text, remaining text, percent text,
  open_loans integer, status text, reach_on date, most text,
  income text, direct text, spent text, invested text, lent text, principal_paid text, interest_paid text
)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_variable
declare
  today date := coalesce(p_today, public.my_today());
  horizon date := (today + interval '10 years')::date;
  goal numeric;
  ends date;
  now_ record;
  e record;
  have numeric;
  due numeric;
  still_adding boolean;
  low date;
  high date;
  middle date;
  models public.charge_model[];
  starts date[];
  stops date[];
  per numeric[];
  furthest numeric;
begin
  select sum(g.target_amount), case when count(*) = 1 then max(g.target_date) end into goal, ends
  from public.savings_goals g where g.status = 'active' and (p_goal_id is null or g.id = p_goal_id);

  select * into now_ from public.money_days(today, p_goal_id) d order by d.on_date desc limit 1;
  have := greatest(coalesce(now_.available + now_.lent_out + now_.matured - now_.reserved, 0), 0);
  due := coalesce(now_.charges_due - now_.matured, 0);

  select coalesce(sum(x.amount) filter (where x.kind = 'income'), 0) as income,
         coalesce(sum(x.amount) filter (where x.kind = 'direct'), 0) as direct,
         coalesce(sum(x.amount) filter (where x.kind = 'spent'), 0) as spent,
         coalesce(sum(x.amount) filter (where x.kind = 'invested'), 0) as invested,
         coalesce(sum(x.amount) filter (where x.kind = 'lent'), 0) as lent,
         coalesce(sum(x.amount) filter (where x.kind = 'principal_paid'), 0) as principal_paid,
         coalesce(sum(x.amount) filter (where x.kind = 'interest_paid'), 0) as interest_paid
  into e from public.money_events(today) x;

  select array_agg(l.charge_model order by l.id), array_agg(l.disbursed_on order by l.id),
         array_agg(case when l.due_on >= today then l.due_on end order by l.id), array_agg(p.per_period order by l.id),
         coalesce(bool_or(p.per_period > 0 and (l.due_on is null or l.due_on < today)), false), (count(*) filter (where not l.is_owing))::integer
  into models, starts, stops, per, still_adding, open_loans
  from public.loan_positions(today) p join public.loans l on l.id = p.loan_id
  where p.principal_left > 0;

  if goal is null then status := 'no_goal';
  elsif have >= goal then status := 'reached';
  elsif have + due >= goal then status := 'collect';
  elsif open_loans = 0 then status := 'no_loans';
  else
    select have + due + c.amount into furthest from public.expected_charges(today, array[horizon]) c;
    if furthest < goal then
      status := case when still_adding then 'far' else 'short' end;
      most := round(furthest, 2)::text;
    else
      -- The total never falls, so halving the range finds the first day it is enough.
      status := 'projected';
      low := today;
      high := horizon;
      while high - low > 1 loop
        middle := low + (high - low) / 2;
        if have + due + (select sum(per[i] * public.periods_between(models[i], starts[i], today, least(middle, coalesce(stops[i], middle))))
                         from generate_subscripts(per, 1) i) >= goal then
          high := middle;
        else
          low := middle;
        end if;
      end loop;
      reach_on := high;
    end if;
  end if;

  target := round(goal, 2)::text;
  target_date := ends;
  available := round(coalesce(now_.available, 0), 2)::text;
  had_before := round(coalesce(now_.had_before, 0), 2)::text;
  select s.net into set_aside from public.savings_summary() s;
  lent_out := round(coalesce(now_.lent_out, 0), 2)::text;
  charges_due := round(due, 2)::text;
  matured := round(coalesce(now_.matured, 0), 2)::text;
  reserved := round(coalesce(now_.reserved, 0), 2)::text;
  actual := round(have, 2)::text;
  expected := round(have + due, 2)::text;
  difference := round(due, 2)::text;
  remaining := round(greatest(goal - have, 0), 2)::text;
  percent := trunc(have * 100 / goal, 1)::text;
  income := round(e.income, 2)::text;
  direct := round(e.direct, 2)::text;
  spent := round(e.spent, 2)::text;
  invested := round(e.invested, 2)::text;
  lent := round(e.lent, 2)::text;
  principal_paid := round(e.principal_paid, 2)::text;
  interest_paid := round(e.interest_paid, 2)::text;
  return next;
end $$;

create or replace function public.lending_room()
returns table (free text, available text, set_aside text, promised text, late text, undated text, expected text, margin_days integer, monthly_rate text)
language sql stable set search_path = '' as $$
  with s as materialized (select * from public.free_money()),
  c as materialized (select * from public.collection_positions()),
  o as materialized (
    select p.loan_id, p.principal, p.principal_left + p.charges_left as owed, l.charge_model, p.per_period, l.is_owing
    from public.loan_positions(public.my_today()) p join public.loans l on l.id = p.loan_id where p.principal_left > 0
  )
  select round(s.free, 2)::text, round(s.available, 2)::text, round(s.set_aside, 2)::text,
         round(coalesce((select sum(r.amount) from public.lend_requests r where r.status = 'waiting'), 0), 2)::text,
         round(coalesce((select sum(c.pending) from c where c.status = 'overdue'), 0), 2)::text,
         round(coalesce((select sum(o.owed) from o where not exists (select 1 from c where c.loan_id = o.loan_id and c.pending > 0)), 0), 2)::text,
         round(coalesce((select sum(c.pending) from c where c.expected_on >= public.my_today()), 0), 2)::text,
         (select p.lend_margin_days::integer from public.profiles p where p.id = (select auth.uid())),
         -- What open loans add in an average month, as a share of what was lent.
         (select case when sum(o.principal) > 0 then round(sum(o.per_period * case split_part(o.charge_model::text, '_', 1)
            when 'daily' then 30.4375 when 'weekly' then 4.348214 when 'monthly' then 1 else 0 end) * 100 / sum(o.principal), 1)::text end from o where not o.is_owing)
  from s;
$$;

grant execute on function
  public.create_owing(uuid, text, numeric, date, date, text),
  public.loans_overview(date, uuid, uuid, boolean),
  public.borrowers_overview(date)
to authenticated;
