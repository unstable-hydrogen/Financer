-- From its due date on, a loan counts as an asset with its interest, paid or not. Lend 2,000 that
-- comes to 3,000 by the due date, and the user has 3,000 from that day. This replaces the rule that
-- interest counts only once it has been paid, which still holds before the due date and for loans
-- without one. The available balance doesn't change: that is only money already received.
--
--  * Actual   = money available + principal lent out + interest owed on loans that have fallen due.
--  * Expected = actual + the rest of the interest owed + what open loans will still add.

drop function public.progress_summary(uuid, date);
drop function public.money_days(date, uuid);
drop function public.money_events(date);

create function public.money_events(p_today date)
returns table (on_date date, kind text, amount numeric, due_on date)
language sql stable set search_path = '' as $$
  select received_on, 'income', amount::numeric, null::date from public.income_records where received_on <= p_today
  union all
  select contributed_on, 'direct', amount::numeric, null from public.savings_contributions
  where source <> 'income' and contributed_on <= p_today
  union all
  select spent_on, 'spent', amount::numeric, null from public.expenses where spent_on <= p_today
  union all
  select purchased_on, 'invested', invested_amount::numeric, null from public.investments where purchased_on <= p_today
  union all
  select disbursed_on, 'lent', principal::numeric, null from public.loans where disbursed_on <= p_today
  union all
  select x.accrued_on, 'charged', x.amount, l.due_on
  from public.loan_charges(p_today) x join public.loans l on l.id = x.loan_id
  union all
  select r.paid_on, v.kind, v.amount, l.due_on
  from public.repayments r join public.repayment_allocations a on a.repayment_id = r.id join public.loans l on l.id = r.loan_id
  cross join lateral (values
    (case r.kind when 'payment' then 'principal_paid' else 'principal_waived' end, a.principal_paid::numeric),
    (case r.kind when 'payment' then 'interest_paid' else 'interest_waived' end, a.charges_paid::numeric)
  ) v (kind, amount)
  where r.voided_by is null and r.paid_on <= p_today and v.amount > 0;
$$;

-- See 20261226000004_progress.sql about had_before and reserved. Matured is the part of charges_due
-- that belongs to loans whose due date has arrived.
create function public.money_days(p_today date, p_goal_id uuid default null)
returns table (on_date date, available numeric, had_before numeric, lent_out numeric, charges_due numeric, matured numeric, reserved numeric)
language sql stable set search_path = '' as $$
  with events as (select * from public.money_events(p_today)),
  moves as (
    select e.on_date,
      case when e.kind in ('income', 'direct', 'principal_paid', 'interest_paid') then e.amount
           when e.kind in ('spent', 'invested', 'lent') then -e.amount else 0 end as cash,
      case when e.kind = 'lent' then e.amount
           when e.kind in ('principal_paid', 'principal_waived') then -e.amount else 0 end as lent,
      case when e.kind = 'charged' then e.amount
           when e.kind in ('interest_paid', 'interest_waived') then -e.amount else 0 end as due,
      0::numeric as matured, 0::numeric as kept
    from events e
    union all
    -- On its due date, everything a loan has been charged and not been paid becomes the user's.
    -- What is charged or paid after that counts on the day itself.
    select greatest(e.on_date, e.due_on), 0, 0, 0, case when e.kind = 'charged' then e.amount else -e.amount end, 0
    from events e
    where e.kind in ('charged', 'interest_paid', 'interest_waived') and e.due_on <= p_today
    union all
    select m.moved_on, 0, 0, 0, 0, m.amount
    from (
      select goal_id as pot, contributed_on as moved_on, amount::numeric as amount from public.savings_contributions
      union all
      select goal_id, withdrawn_on, -amount::numeric from public.savings_withdrawals
      union all
      select from_goal_id, transferred_on, -amount::numeric from public.goal_transfers
      union all
      select to_goal_id, transferred_on, amount::numeric from public.goal_transfers
    ) m
    join public.savings_goals g on g.id = m.pot
    where m.moved_on <= p_today and case when p_goal_id is null then g.status <> 'active' else g.id <> p_goal_id end
  ),
  days as (
    select m.on_date, sum(m.cash) as cash, sum(m.lent) as lent, sum(m.due) as due, sum(m.matured) as matured, sum(m.kept) as kept
    from moves m group by m.on_date
  ),
  totals as (
    select d.on_date, sum(d.cash) over w as cash, sum(d.lent) over w as lent, sum(d.due) over w as due,
           sum(d.matured) over w as matured, sum(d.kept) over w as kept
    from days d window w as (order by d.on_date)
  ),
  before as (
    select t.*, greatest(-min(t.cash) over (order by t.on_date), 0) as had from totals t
  )
  select b.on_date, b.cash + b.had, b.had, b.lent, b.due, b.matured, b.kept from before b;
$$;

create function public.progress_summary(p_goal_id uuid default null, p_today date default null)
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
         coalesce(bool_or(p.per_period > 0 and (l.due_on is null or l.due_on < today)), false), count(*)::integer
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

create or replace function public.progress_series(p_goal_id uuid default null, p_reach date default null, p_today date default null)
returns table (unit text, on_date date, actual text, expected text)
language sql stable set search_path = '' as $$
  with t as (select coalesce(p_today, public.my_today()) as today),
  days as materialized (select d.* from t, public.money_days(t.today, p_goal_id) d),
  first as (select min(d.on_date) as on_date from days d where d.available <> 0 or d.lent_out <> 0),
  units (unit, step, size, back, least_on, most_on) as (values
    ('day', interval '1 day', 1.0, 30, 14, 60),
    ('week', interval '7 days', 7.0, 26, 8, 52),
    ('month', interval '1 month', 30.44, 12, 6, 60),
    ('year', interval '1 year', 365.25, 5, 3, 10)
  ),
  points as (
    select u.unit, (t.today + u.step * n)::date as on_date
    from units u cross join t cross join first f
    cross join lateral generate_series(-u.back,
      least(greatest(coalesce(ceil((p_reach - t.today) / u.size)::integer + 2, 0), u.least_on), u.most_on)) n
    where n >= 0 or (t.today + u.step * n)::date >= f.on_date
    union
    -- Where the records start, if that falls between two steps.
    select u.unit, f.on_date from units u cross join t cross join first f
    where f.on_date <= t.today and f.on_date > (t.today - u.step * u.back)::date
    union
    -- The day the goal is met, in every view that reaches that far.
    select u.unit, p_reach from units u cross join t cross join first f
    where p_reach > t.today and p_reach <= (t.today + u.step * u.most_on)::date
  ),
  ahead as materialized (
    select c.* from t, public.expected_charges(t.today, array(select distinct p.on_date from points p, t where p.on_date > t.today)) c
  ),
  found as (
    select p.unit, p.on_date, p.on_date > t.today as later, a.amount,
           greatest(coalesce(d.available + d.lent_out + d.matured - d.reserved, 0), 0) as have, coalesce(d.charges_due - d.matured, 0) as due
    from points p cross join t
    left join ahead a on a.on_date = p.on_date
    left join lateral (select x.* from days x where x.on_date <= p.on_date order by x.on_date desc limit 1) d on true
  )
  select f.unit, f.on_date, case when not f.later then round(f.have, 2)::text end,
         round(f.have + f.due + coalesce(f.amount, 0), 2)::text
  from found f order by f.unit, f.on_date;
$$;

grant execute on function
  public.money_events(date),
  public.money_days(date, uuid),
  public.progress_summary(uuid, date)
to authenticated;
