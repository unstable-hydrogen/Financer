-- Collections, reminders, notifications and analytics.

-- ---------------------------------------------------------------------------
-- Collections: expectations come from due dates and scheduled partial amounts;
-- received and pending amounts are always worked out from the lending ledger.
-- ---------------------------------------------------------------------------

-- The day an amount was scheduled. Repayments made before then don't count towards it.
alter table public.collections add column counts_from date not null default current_date;

-- Charging periods that end after p_from, up to p_to. None if p_to is earlier.
create function public.periods_between(p_model public.charge_model, p_start date, p_from date, p_to date) returns integer
language sql immutable set search_path = '' as $$
  select greatest(public.periods_completed(p_model, p_start, p_to) - public.periods_completed(p_model, p_start, p_from), 0);
$$;

-- Each repayment fills the loan's earliest unfilled scheduled amount; what is left over
-- counts towards the full amount due on the due date. Amounts still to come assume that nothing
-- more is paid. See loan_positions about p_user_id.
create function public.collection_positions(p_loan_id uuid default null, p_user_id uuid default null)
returns table (
  collection_id uuid, loan_id uuid, borrower_id uuid, source text, expected_on date,
  expected numeric, received numeric, pending numeric, note text, status text
)
language plpgsql stable set search_path = '' as $$
declare
  today date := public.my_today();
  l record;
  pay record;
  plans public.collections[];
  got numeric[];
  part numeric;
  loose numeric;     -- received beyond every scheduled amount
  claimed numeric;   -- already pending on an earlier date
  due_next boolean;
begin
  for l in
    select x.id, x.borrower_id, x.due_on, x.charge_model, x.disbursed_on,
           p.principal_left + p.charges_left as owed, case when p.principal_left > 0 then p.per_period else 0 end as per_period
    from public.loan_positions(today, p_loan_id, p_user_id) p join public.loans x on x.id = p.loan_id
    where x.due_on is not null or exists (select 1 from public.collections e where e.loan_id = x.id)
  loop
    plans := array(select e from public.collections e where e.loan_id = l.id
                   order by e.expected_on, e.created_at, e.id);
    got := array_fill(0::numeric, array[cardinality(plans)]);
    loose := 0;
    for pay in
      select r.paid_on, r.recorded_at, r.amount::numeric as amount from public.repayments r
      where r.loan_id = l.id and r.voided_by is null and r.kind = 'payment'
      order by r.paid_on, r.seq
    loop
      for i in 1 .. cardinality(plans) loop
        exit when pay.amount = 0;
        if (pay.paid_on, pay.recorded_at) >= ((plans[i]).counts_from, (plans[i]).created_at) then
          part := least(pay.amount, (plans[i]).expected_amount - got[i]);
          got[i] := got[i] + part;
          pay.amount := pay.amount - part;
        end if;
      end loop;
      loose := loose + pay.amount;
    end loop;

    -- In date order, so the pending amounts of a loan never add up to more than is owed.
    claimed := 0;
    due_next := l.due_on is not null;
    for i in 1 .. cardinality(plans) + 1 loop
      if due_next and (i > cardinality(plans) or (plans[i]).expected_on > l.due_on) then
        due_next := false;
        pending := greatest(l.owed + l.per_period * public.periods_between(l.charge_model, l.disbursed_on, today, l.due_on) - claimed, 0);
        claimed := claimed + pending;
        expected := loose + pending;
        if expected > 0 then
          collection_id := null; loan_id := l.id; borrower_id := l.borrower_id; source := 'due';
          expected_on := l.due_on; received := loose; note := '';
          status := case when pending = 0 then 'received' when expected_on < today then 'overdue' else 'pending' end;
          return next;
        end if;
      end if;
      exit when i > cardinality(plans);

      collection_id := (plans[i]).id; loan_id := l.id; borrower_id := l.borrower_id; source := 'scheduled';
      expected_on := (plans[i]).expected_on; expected := (plans[i]).expected_amount; note := (plans[i]).note;
      received := got[i];
      pending := least(expected - received, greatest(
        l.owed + l.per_period * public.periods_between(l.charge_model, l.disbursed_on, today, expected_on) - claimed, 0));
      claimed := claimed + pending;
      -- Closed: no longer needed, because the loan was settled or waived another way.
      status := case when received >= expected then 'received' when pending = 0 then 'closed'
                     when expected_on < today then 'overdue' else 'pending' end;
      return next;
    end loop;
  end loop;
end $$;

create function public.collections_list(
  p_from date default null, p_to date default null, p_loan_id uuid default null, p_open boolean default false
)
returns table (
  collection_id uuid, loan_id uuid, borrower_id uuid, borrower_name text, loan_principal text, source text,
  expected_on date, expected text, received text, pending text, note text, status text
)
language sql stable set search_path = '' as $$
  select c.collection_id, c.loan_id, c.borrower_id, b.name, l.principal::text, c.source, c.expected_on,
         round(c.expected, 2)::text, round(c.received, 2)::text, round(c.pending, 2)::text, c.note, c.status
  from public.collection_positions(p_loan_id) c
  join public.loans l on l.id = c.loan_id
  join public.borrowers b on b.id = c.borrower_id
  where (p_from is null or c.expected_on >= p_from) and (p_to is null or c.expected_on <= p_to)
    and (not p_open or c.pending > 0)
  order by c.expected_on, lower(b.name), c.source desc, c.collection_id;
$$;

-- Settled is how much of the expected money has been received so far, whenever it arrived.
-- Received is money that arrived in the period, whatever it was for.
create function public.collections_totals(p_from date, p_to date)
returns table (expected text, settled text, pending text, received text, overdue text, overdue_count integer)
language sql stable set search_path = '' as $$
  with c as (select * from public.collection_positions()),
  r as (select coalesce(sum(amount), 0) as total from public.repayments
        where voided_by is null and kind = 'payment' and paid_on between p_from and p_to)
  select round(coalesce(sum(c.received + c.pending) filter (where c.expected_on between p_from and p_to), 0), 2)::text,
         round(coalesce(sum(c.received) filter (where c.expected_on between p_from and p_to), 0), 2)::text,
         round(coalesce(sum(c.pending) filter (where c.expected_on between p_from and p_to), 0), 2)::text,
         round((select total from r), 2)::text,
         round(coalesce(sum(c.pending) filter (where c.status = 'overdue'), 0), 2)::text,
         (count(*) filter (where c.status = 'overdue'))::integer
  from c;
$$;

create function public.receipts(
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
    and (p_borrower_id is null or b.id = p_borrower_id)
  order by r.paid_on desc, r.seq desc
  limit least(greatest(p_limit, 1), 500);
$$;

-- ---------------------------------------------------------------------------
-- Reminders. These functions never touch lending records.
-- ---------------------------------------------------------------------------

-- Original date of a repeating reminder, so one on the 31st returns to the 31st after February.
alter table public.reminders add column anchor_on date;

create function private.my_timezone() returns text
language sql stable security definer set search_path = '' as $$
  select timezone from public.profiles where id = auth.uid();
$$;

create function private.next_occurrence(
  p_repeat public.repeat_frequency, p_anchor date, p_after date
) returns date
language plpgsql immutable set search_path = '' as $$
declare
  k integer;
  d date;
begin
  if p_repeat = 'daily' then return greatest(p_after, p_anchor) + 1; end if;
  if p_repeat = 'weekly' then return p_anchor + 7 * (greatest(p_after - p_anchor, 0) / 7 + 1); end if;
  k := greatest((extract(year from p_after) - extract(year from p_anchor))::integer
       * case p_repeat when 'yearly' then 1 else 12 end
       + case p_repeat when 'yearly' then 0
              else (extract(month from p_after) - extract(month from p_anchor))::integer end, 1);
  loop
    d := (p_anchor + case p_repeat when 'yearly' then make_interval(years => k) else make_interval(months => k) end)::date;
    exit when d > p_after;
    k := k + 1;
  end loop;
  return d;
end $$;

-- When a reminder is due. Without a time, it is due from the start of its day.
create function private.due_moment(r public.reminders, tz text) returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(r.snoozed_until, (r.due_on + coalesce(r.due_time, time '00:00')) at time zone tz);
$$;

-- Completes or dismisses a reminder. A repeating one is logged and moves to its next date,
-- which is returned. p_due_on is the date the user saw: a request repeated after a lost
-- connection, or sent from an old tab, must not use up the next date as well.
create function public.resolve_reminder(p_id uuid, p_status public.reminder_status, p_due_on date) returns date
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  r public.reminders;
  next_on date;
begin
  select * into r from public.reminders where id = p_id and user_id = uid for update;
  if not found then raise exception 'That reminder doesn''t exist.'; end if;
  if p_status <> 'pending' and (r.status = p_status or (r.repeat <> 'none' and r.due_on > p_due_on)) then
    return case when r.status = 'pending' then r.due_on end;
  end if;
  if p_status = 'pending' or r.status <> 'pending' then
    raise exception 'That reminder has already been dealt with.';
  end if;
  if r.repeat = 'none' then
    update public.reminders set status = p_status, snoozed_until = null where id = p_id;
    return null;
  end if;
  insert into public.reminders (user_id, title, description, category, borrower_id, loan_id, due_on, due_time,
                                priority, status, notify)
  values (uid, r.title, r.description, r.category, r.borrower_id, r.loan_id, r.due_on, r.due_time,
          r.priority, p_status, false);
  next_on := private.next_occurrence(r.repeat, coalesce(r.anchor_on, r.due_on), greatest(r.due_on, public.my_today()));
  update public.reminders
  set due_on = next_on, anchor_on = coalesce(r.anchor_on, r.due_on), snoozed_until = null
  where id = p_id;
  return next_on;
end $$;

create function public.snooze_reminder(p_id uuid, p_for text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  tz text := private.my_timezone();
  morning time := time '09:00';
  r public.reminders;
  until timestamptz;
begin
  select * into r from public.reminders where id = p_id and user_id = uid and status = 'pending' for update;
  if not found then raise exception 'That reminder doesn''t exist or is already done.'; end if;
  until := case p_for
    when 'hour' then now() + interval '1 hour'
    when 'tomorrow' then (public.my_today() + 1 + morning) at time zone tz
    when 'week' then (public.my_today() + 7 + morning) at time zone tz
  end;
  if until is null then raise exception 'Choose how long to snooze for.'; end if;
  if until <= private.due_moment(r, tz) then
    raise exception 'This reminder isn''t due before then, so there''s nothing to snooze.';
  end if;
  update public.reminders set snoozed_until = until where id = p_id;
  return until;
end $$;

create function public.reminders_list(p_loan_id uuid default null)
returns table (
  id uuid, title text, description text, category public.reminder_category, borrower_id uuid,
  borrower_name text, loan_id uuid, loan_principal text, due_on date, due_time text,
  repeat public.repeat_frequency, priority public.priority_level, status public.reminder_status,
  snoozed_until timestamptz, notify boolean, bucket text
)
language sql stable security definer set search_path = '' as $$
  -- Definer only so that it can use private helpers; every row is filtered by the caller's id.
  with me as (select private.require_user() as uid, private.my_timezone() as tz, public.my_today() as today),
  r as (
    select x.*, me.today, private.due_moment(x, me.tz) as due_at,
           (private.due_moment(x, me.tz) at time zone me.tz)::date as due_day
    from public.reminders x join me on x.user_id = me.uid
    where p_loan_id is null or x.loan_id = p_loan_id
  )
  select r.id, r.title, r.description, r.category, r.borrower_id, b.name, r.loan_id, l.principal::text,
         r.due_on, to_char(r.due_time, 'HH24:MI'), r.repeat, r.priority, r.status, r.snoozed_until, r.notify,
         case
           when r.status <> 'pending' then 'done'
           when r.due_day < r.today then 'overdue'
           when r.due_day = r.today and r.due_time is not null and r.snoozed_until is null and r.due_at < now() then 'overdue'
           when r.due_day = r.today then 'today'
           else 'upcoming'
         end
  from r
  left join public.borrowers b on b.id = r.borrower_id
  left join public.loans l on l.id = r.loan_id
  order by case when r.status = 'pending' then 0 else 1 end,
           case when r.status = 'pending' then r.due_at end,
           case when r.status <> 'pending' then r.updated_at end desc, r.priority desc, r.id
  limit 500;
$$;

-- ---------------------------------------------------------------------------
-- In-app notifications, brought up to date when the user opens the app
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column notify_reminders boolean not null default true,
  add column notify_overdue_loans boolean not null default true;
grant update (notify_reminders, notify_overdue_loans) on public.profiles to authenticated;

-- Adds anything newly due, marks what has been dealt with as read, and returns the number
-- unread. The unique dedupe key means each event is announced once, however often this runs.
create function public.refresh_notifications() returns integer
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
           left(case c.source when 'due' then 'Loan to ' || b.name || ' is overdue'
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

-- ---------------------------------------------------------------------------
-- Analytics: one row per month, including months where nothing happened
-- ---------------------------------------------------------------------------

-- A month's savings rate is the share of that month's income that was saved, even if the
-- saving happened later.
create function public.savings_by_month(p_months integer default 12, p_today date default null)
returns table (
  month date, income text, contributions text, withdrawals text, net text, balance text, savings_rate text
)
language sql stable set search_path = '' as $$
  with m as (
    select (date_trunc('month', coalesce(p_today, public.my_today())) - make_interval(months => n))::date as month
    from generate_series(0, least(greatest(p_months, 1), 60) - 1) n
  ),
  i as (
    select date_trunc('month', r.received_on)::date as month, sum(r.amount) as income,
           sum((select sum(x.amount) from public.savings_contributions x where x.income_id = r.id)) as linked
    from public.income_records r group by 1
  ),
  c as (
    select date_trunc('month', contributed_on)::date as month, sum(amount) as added
    from public.savings_contributions group by 1
  ),
  w as (
    select date_trunc('month', withdrawn_on)::date as month, sum(amount) as taken
    from public.savings_withdrawals group by 1
  ),
  f as (
    select m.month, coalesce(i.income, 0) as income, coalesce(c.added, 0) as added,
           coalesce(i.linked, 0) as linked, coalesce(w.taken, 0) as taken,
           (select coalesce(sum(x.added), 0) from c x where x.month <= m.month)
             - (select coalesce(sum(x.taken), 0) from w x where x.month <= m.month) as balance
    from m left join i using (month) left join c using (month) left join w using (month)
  )
  select f.month, round(f.income, 2)::text, round(f.added, 2)::text, round(f.taken, 2)::text,
         round(f.added - f.taken, 2)::text, round(f.balance, 2)::text,
         case when f.income > 0 then round(f.linked * 100 / f.income, 1)::text end
  from f order by f.month;
$$;

create function public.lending_by_month(p_months integer default 12, p_today date default null)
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
    from public.loans group by 1
  ),
  r as (
    select date_trunc('month', r.paid_on)::date as month, sum(a.principal_paid) as principal, sum(a.charges_paid) as charges
    from public.repayments r join public.repayment_allocations a on a.repayment_id = r.id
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
grant execute on function
  public.periods_between(public.charge_model, date, date, date),
  public.collection_positions(uuid, uuid),
  public.collections_list(date, date, uuid, boolean),
  public.collections_totals(date, date),
  public.receipts(date, date, uuid, integer),
  public.resolve_reminder(uuid, public.reminder_status, date),
  public.snooze_reminder(uuid, text),
  public.reminders_list(uuid),
  public.refresh_notifications(),
  public.savings_by_month(integer, date),
  public.lending_by_month(integer, date)
to authenticated;
