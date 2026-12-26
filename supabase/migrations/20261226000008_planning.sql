-- Planning: when there will be money to lend, who is waiting for it, and what would change if more
-- were lent. Expected payments come from Collections and charges from the lending functions.
--
-- Free to lend = the available balance without what is set aside as savings. Money that is late
-- isn't counted on, and neither are loans without a date.

create type public.request_status as enum ('waiting', 'lent', 'declined');

-- People who asked for money. First come, first served.
create table public.lend_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  person text not null check (char_length(btrim(person)) between 1 and 120),
  amount public.money_positive not null,
  note text not null default '' check (char_length(note) <= 500),
  status public.request_status not null default 'waiting',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lend_requests_user_idx on public.lend_requests (user_id, status, created_at);
create trigger touch_row before update on public.lend_requests for each row execute function private.touch_row();

alter table public.lend_requests enable row level security;
create policy own_select on public.lend_requests for select to authenticated using ((select auth.uid()) = user_id);
create policy own_insert on public.lend_requests for insert to authenticated with check ((select auth.uid()) = user_id);
create policy own_update on public.lend_requests for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_delete on public.lend_requests for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.lend_requests to authenticated;

-- Days to add to a promised date, in case someone pays late.
alter table public.profiles add column lend_margin_days smallint not null default 0 check (lend_margin_days between 0 and 30);
grant update (lend_margin_days) on public.profiles to authenticated;

-- The balance, and the part of it that can be lent. The same balance as progress_summary, whose
-- rules are explained in 20261226000004_progress.sql, without working out any interest.
create function public.free_money()
returns table (available numeric, set_aside numeric, free numeric)
language sql stable set search_path = '' as $$
  with t as (select public.my_today() as d),
  cash as (
    select x.received_on as on_date, x.amount::numeric as amount from public.income_records x, t where x.received_on <= t.d
    union all
    select x.contributed_on, x.amount::numeric from public.savings_contributions x, t where x.source <> 'income' and x.contributed_on <= t.d
    union all
    select x.spent_on, -x.amount::numeric from public.expenses x, t where x.spent_on <= t.d
    union all
    select x.purchased_on, -x.invested_amount::numeric from public.investments x, t where x.purchased_on <= t.d
    union all
    select x.disbursed_on, -x.principal::numeric from public.loans x, t where x.disbursed_on <= t.d
    union all
    select x.paid_on, x.amount::numeric from public.repayments x, t where x.voided_by is null and x.kind = 'payment' and x.paid_on <= t.d
  ),
  days as (select c.on_date, sum(sum(c.amount)) over (order by c.on_date) as total from cash c group by c.on_date),
  b as (
    select coalesce((select d.total from days d order by d.on_date desc limit 1), 0) + greatest(-(select min(d.total) from days d), 0) as available,
           (select s.net::numeric from public.savings_summary() s) as set_aside
  )
  select coalesce(b.available, 0), b.set_aside, greatest(coalesce(b.available, 0) - b.set_aside, 0) from b;
$$;

-- Payments still to come, from today on, with the free money there would be after each.
create function public.expected_money()
returns table (loan_id uuid, borrower_name text, expected_on date, amount numeric, free_after numeric)
language sql stable set search_path = '' as $$
  with f as materialized (select m.free from public.free_money() m),
  c as materialized (
    select p.loan_id, b.name, p.expected_on, p.pending, p.collection_id
    from public.collection_positions() p join public.borrowers b on b.id = p.borrower_id
    where p.pending > 0 and p.expected_on >= public.my_today()
  )
  select c.loan_id, c.name, c.expected_on, c.pending,
         f.free + sum(c.pending) over (order by c.expected_on, lower(c.name), c.loan_id, c.collection_id nulls last)
  from c cross join f order by c.expected_on, lower(c.name), c.loan_id, c.collection_id nulls last;
$$;

-- For each total, the first day on which that much is free, with the margin. Null if expected money
-- isn't enough. Many totals at once, because working out what is expected is the slow part.
create function public.free_from(p_totals numeric[])
returns table (total numeric, ready_on date)
language sql stable set search_path = '' as $$
  with f as materialized (select m.free from public.free_money() m),
  e as materialized (select x.expected_on, x.free_after from public.expected_money() x),
  margin as materialized (select p.lend_margin_days::integer as days from public.profiles p where p.id = (select auth.uid()))
  select t.total, case when f.free >= t.total then public.my_today()
                       else (select min(e.expected_on) from e where e.free_after >= t.total) + margin.days end
  from (select distinct unnest(p_totals) as total) t cross join f cross join margin;
$$;

create function public.lending_room()
returns table (free text, available text, set_aside text, promised text, late text, undated text, expected text, margin_days integer, monthly_rate text)
language sql stable set search_path = '' as $$
  with s as materialized (select * from public.free_money()),
  c as materialized (select * from public.collection_positions()),
  o as materialized (
    select p.loan_id, p.principal, p.principal_left + p.charges_left as owed, l.charge_model, p.per_period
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
            when 'daily' then 30.4375 when 'weekly' then 4.348214 when 'monthly' then 1 else 0 end) * 100 / sum(o.principal), 1)::text end from o)
  from s;
$$;

-- When someone could be given an amount, after everyone who is already waiting.
create function public.when_can_lend(p_amount numeric)
returns table (ready_on date, free text, promised text, missing text)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_variable
declare
  free_now numeric;
  ahead numeric;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99 then
    raise exception 'Enter an amount above zero.';
  end if;
  select m.free into free_now from public.free_money() m;
  select coalesce(sum(r.amount), 0) into ahead from public.lend_requests r where r.status = 'waiting';
  select f.ready_on into ready_on from public.free_from(array[ahead + p_amount]) f;
  free := round(free_now, 2)::text;
  promised := round(ahead, 2)::text;
  if ready_on is null then
    missing := round(ahead + p_amount - free_now - coalesce((select sum(e.amount) from public.expected_money() e), 0), 2)::text;
  end if;
  return next;
end $$;

-- Everyone who is waiting, with the day their turn comes.
create function public.lending_queue()
returns table (id uuid, person text, amount text, note text, asked_on date, ready_on date)
language sql stable set search_path = '' as $$
  with q as (
    select r.*, sum(r.amount) over (order by r.created_at, r.id) as total
    from public.lend_requests r where r.status = 'waiting'
  )
  select q.id, q.person, q.amount::text, q.note,
         (q.created_at at time zone (select p.timezone from public.profiles p where p.id = (select auth.uid())))::date,
         f.ready_on
  from q join public.free_from(array(select q.total from q)) f on f.total = q.total order by q.created_at, q.id;
$$;

-- The caller's recurring entries up to a date. It bypasses Row Level Security only because the
-- functions that work out dates are internal, so it reads nothing but the caller's own rules.
create function public.upcoming_entries(p_until date)
returns table (on_date date, name text, kind text, amount numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  uid uuid := private.require_user();
  until date := least(p_until, public.my_today() + 92);
begin
  return query
  with recursive rules as (
    select r.id, r.kind, r.amount::numeric as amount, r.frequency, r.starts_on, r.ends_on, private.next_entry(r) as due,
           coalesce(nullif(r.description, ''), c.name, initcap(r.income_source::text)) as name
    from public.recurring_rules r left join public.expense_categories c on c.id = r.category_id
    where r.user_id = uid and r.active and exists (select 1 from public.profiles p where p.id = uid and p.expenses_enabled)
  ),
  dates as (
    select x.id, x.due from rules x where x.due <= until
    union all
    select d.id, private.next_occurrence(x.frequency, x.starts_on, d.due) from dates d join rules x on x.id = d.id
    where private.next_occurrence(x.frequency, x.starts_on, d.due) <= least(until, coalesce(x.ends_on, until))
  )
  select greatest(d.due, public.my_today()), x.name, x.kind::text, case when x.kind = 'income' then x.amount else -x.amount end
  from dates d join rules x on x.id = d.id;
end $$;

-- What the next days should bring: expected payments and recurring entries, with the balance after each.
create function public.cash_flow(p_days integer default 30)
returns table (on_date date, name text, kind text, amount text, balance text)
language sql stable set search_path = '' as $$
  with t as (select public.my_today() + least(greatest(p_days, 1), 92) as until),
  moves as (
    select e.expected_on as on_date, e.borrower_name as name, 'payment' as kind, e.amount from public.expected_money() e, t where e.expected_on <= t.until
    union all
    select x.* from t, public.upcoming_entries(t.until) x
  )
  select m.on_date, m.name, m.kind, round(m.amount, 2)::text,
         round((select b.available from public.free_money() b)
           + sum(m.amount) over (order by m.on_date, m.amount desc, m.name, m.kind rows unbounded preceding), 2)::text
  from moves m order by m.on_date, m.amount desc, m.name, m.kind;
$$;

-- When a goal would be reached if this were lent today as well, on these terms. The money lent is the
-- user's own, so only what it earns brings the goal closer.
create function public.what_if(
  p_goal_id uuid, p_principal numeric, p_model public.charge_model, p_charge numeric default null, p_rate numeric default null
) returns table (status text, reach_on date, new_status text, new_reach_on date, per_period text)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_variable
declare
  today date := public.my_today();
  s record;
  per numeric := public.charge_per_period(p_model, p_principal, p_charge, p_rate);
  needed numeric;
  low date := today;
  high date := (today + interval '10 years')::date;
  middle date;
begin
  select * into s from public.progress_summary(p_goal_id);
  status := s.status;
  reach_on := s.reach_on;
  new_status := s.status;
  new_reach_on := s.reach_on;
  per_period := round(per, 2)::text;
  if s.status in ('projected', 'far', 'short', 'no_loans') and per > 0 then
    needed := s.target::numeric - s.expected::numeric;
    if (select c.amount from public.expected_charges(today, array[high]) c) + per * public.periods_between(p_model, today, today, high) < needed then
      new_status := 'far';
      new_reach_on := null;
    else
      while high - low > 1 loop
        middle := low + (high - low) / 2;
        if (select c.amount from public.expected_charges(today, array[middle]) c) + per * public.periods_between(p_model, today, today, middle) >= needed then
          high := middle;
        else
          low := middle;
        end if;
      end loop;
      new_status := 'projected';
      new_reach_on := high;
    end if;
  end if;
  return next;
end $$;

-- How people have kept to their due dates. A loan counts once it is fully repaid or past its date.
create function public.borrower_habits()
returns table (
  borrower_id uuid, name text, judged integer, on_time integer, average_late integer, longest_late integer, late_now integer,
  interest_paid text, owed text, share text
)
language sql stable set search_path = '' as $$
  with today as (select public.my_today() as d),
  l as (
    select o.id, o.borrower_id, o.status, o.outstanding::numeric as owed, o.charges_collected::numeric as interest,
           case when o.due_on is null then null
                when o.status = 'closed' then greatest(o.last_repayment_on - o.due_on, 0)
                when o.due_on < t.d then t.d - o.due_on end as late
    from public.loans_overview() o cross join today t
  ),
  total as (select sum(l.owed) as owed from l)
  select b.id, b.name, count(l.late)::integer, (count(*) filter (where l.late = 0))::integer,
         coalesce(round(avg(l.late) filter (where l.late > 0)), 0)::integer, coalesce(max(l.late), 0)::integer,
         (count(*) filter (where l.late > 0 and l.status <> 'closed'))::integer,
         round(sum(l.interest), 2)::text, round(sum(l.owed), 2)::text,
         case when total.owed > 0 then round(sum(l.owed) * 100 / total.owed, 1)::text else '0.0' end
  from public.borrowers b join l on l.borrower_id = b.id cross join total
  group by b.id, b.name, total.owed
  order by sum(l.owed) desc, lower(b.name);
$$;

-- What each loan has earned for the time the money was out: interest received, as a percentage a
-- month of the principal that was still out on each day.
create function public.loan_returns()
returns table (loan_id uuid, borrower_name text, principal text, disbursed_on date, status text, interest_paid text, days_out integer, monthly_percent text)
language sql stable set search_path = '' as $$
  with o as (select * from public.loans_overview()),
  m as (
    select o.id, o.principal::numeric * (public.my_today() - o.disbursed_on)
             - coalesce((select sum(a.principal_paid * (public.my_today() - r.paid_on)) from public.repayments r
                         join public.repayment_allocations a on a.repayment_id = r.id where r.loan_id = o.id and r.voided_by is null), 0) as money_days
    from o
  )
  select o.id, o.borrower_name, o.principal, o.disbursed_on, o.status, o.charges_collected,
         (case when o.status = 'closed' then o.last_repayment_on else public.my_today() end - o.disbursed_on),
         case when m.money_days > 0 then round(o.charges_collected::numeric * 100 * 30.4375 / m.money_days, 1)::text end
  from o join m on m.id = o.id
  order by case when m.money_days > 0 then o.charges_collected::numeric / m.money_days end desc nulls last, o.disbursed_on desc;
$$;

-- What is worth knowing today.
create function public.daily_brief()
returns table (
  due_today text, due_today_count integer, overdue text, overdue_count integer, interest_today text,
  received_today text, received_yesterday text, reminders_today integer, first_record date
)
language sql stable set search_path = '' as $$
  with t as (select public.my_today() as d), c as (select * from public.collection_positions()),
  paid as (
    select r.paid_on, sum(r.amount) as amount from public.repayments r, t
    where r.voided_by is null and r.kind = 'payment' and r.paid_on between t.d - 1 and t.d group by r.paid_on
  )
  select round(coalesce((select sum(c.pending) from c where c.expected_on = t.d), 0), 2)::text,
         (select count(*)::integer from c where c.expected_on = t.d and c.pending > 0),
         round(coalesce((select sum(c.pending) from c where c.status = 'overdue'), 0), 2)::text,
         (select count(*)::integer from c where c.status = 'overdue'),
         round(coalesce((select sum(x.amount) from public.loan_charges(t.d) x where x.accrued_on = t.d), 0), 2)::text,
         round(coalesce((select sum(p.amount) from paid p where p.paid_on = t.d), 0), 2)::text,
         round(coalesce((select sum(p.amount) from paid p where p.paid_on = t.d - 1), 0), 2)::text,
         (select count(*)::integer from public.reminders r where r.status = 'pending' and r.due_on <= t.d),
         (select min(e.on_date) from public.money_events(t.d) e)
  from t;
$$;

grant execute on function
  public.expected_money(), public.free_money(), public.free_from(numeric[]), public.lending_room(), public.when_can_lend(numeric), public.lending_queue(),
  public.upcoming_entries(date), public.cash_flow(integer), public.what_if(uuid, numeric, public.charge_model, numeric, numeric),
  public.borrower_habits(), public.loan_returns(), public.daily_brief()
to authenticated;
