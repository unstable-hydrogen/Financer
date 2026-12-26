-- Financial safety: a reserve that is never lent, a limit for each person, where the money is, a
-- history of everything that moved, and checks for likely mistakes. No existing record changes, and
-- with no reserve or limit set, only recurring expenses due within 30 days lower what is free to lend.

alter table public.profiles
  add column reserve_amount public.money_nonneg not null default 0,
  add column person_limit public.money_positive;
grant update (reserve_amount, person_limit) on public.profiles to authenticated;

drop function public.lending_room();
drop function public.free_money();

-- Free to lend = balance - savings - reserve - recurring expenses of the next 30 days. The balance is
-- the same as in progress_summary. What is promised to people who are waiting comes off afterwards.
create function public.free_money()
returns table (available numeric, set_aside numeric, free numeric, reserve numeric, bills numeric)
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
           (select s.net::numeric from public.savings_summary() s) as set_aside,
           coalesce((select p.reserve_amount::numeric from public.profiles p where p.id = (select auth.uid())), 0) as reserve,
           coalesce((select -sum(e.amount) from public.upcoming_entries(public.my_today() + 30) e where e.amount < 0), 0) as bills
  )
  select coalesce(b.available, 0), b.set_aside, greatest(coalesce(b.available, 0) - b.set_aside - b.reserve - b.bills, 0), b.reserve, b.bills from b;
$$;

create function public.lending_room()
returns table (free text, available text, set_aside text, promised text, late text, undated text, expected text, margin_days integer, monthly_rate text,
  reserve text, bills text, can_lend text)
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
            when 'daily' then 30.4375 when 'weekly' then 4.348214 when 'monthly' then 1 else 0 end) * 100 / sum(o.principal), 1)::text end from o where not o.is_owing),
         round(s.reserve, 2)::text, round(s.bills, 2)::text,
         round(greatest(s.free - coalesce((select sum(r.amount) from public.lend_requests r where r.status = 'waiting'), 0), 0), 2)::text
  from s;
$$;

-- Every figure of the money map. Cash is divided in this order: savings, the reserve, bills, promises,
-- and what is left can be lent. If there isn't enough, the later ones get less, and "short" says how
-- much is missing, so the parts always add up to the cash that is really there.
create function public.money_position()
returns table (
  cash text, in_savings text, in_reserve text, for_bills text, promised text, can_lend text, short text,
  reserve_wanted text, promised_wanted text, principal_out text, interest_due text, interest_collected text, principal_collected text,
  assets text, overdue text, total text
)
language sql stable set search_path = '' as $$
  with r as materialized (select * from public.lending_room()),
  p as materialized (select * from public.progress_summary()),
  a as (select r.available::numeric as cash, r.set_aside::numeric as savings, r.reserve::numeric as reserve, r.bills::numeric as bills, r.promised::numeric as promised from r),
  b as (
    select a.*, least(a.cash, a.savings) as s1, least(greatest(a.cash - a.savings, 0), a.reserve) as s2,
           least(greatest(a.cash - a.savings - a.reserve, 0), a.bills) as s3,
           least(greatest(a.cash - a.savings - a.reserve - a.bills, 0), a.promised) as s4
    from a
  )
  select round(b.cash, 2)::text, round(b.s1, 2)::text, round(b.s2, 2)::text, round(b.s3, 2)::text, round(b.s4, 2)::text,
         round(b.cash - b.s1 - b.s2 - b.s3 - b.s4, 2)::text,
         round(greatest(b.savings + b.reserve + b.bills + b.promised - b.cash, 0), 2)::text,
         round(b.reserve, 2)::text, round(b.promised, 2)::text,
         p.lent_out, round(p.charges_due::numeric + p.matured::numeric, 2)::text, p.interest_paid, p.principal_paid,
         round(p.lent_out::numeric + p.charges_due::numeric + p.matured::numeric, 2)::text, r.late,
         round(b.cash + p.lent_out::numeric, 2)::text
  from b, p, r;
$$;

-- What a loan comes to on the day it is due, if nothing is paid before.
create function public.preview_settlement(
  p_principal numeric, p_on date, p_model public.charge_model, p_due date, p_charge numeric default null, p_rate numeric default null
) returns table (interest text, total text)
language sql stable set search_path = '' as $$
  select round(x.interest, 2)::text, round(p_principal + x.interest, 2)::text
  from (select public.charge_per_period(p_model, p_principal, p_charge, p_rate) * public.periods_completed(p_model, p_on, p_due) as interest) x;
$$;

-- Everything that happened to the money, newest first. Interest is what loans added, not what was
-- paid. A row's reference says which page it belongs to.
create function public.activity(
  p_kind text default null, p_from date default null, p_to date default null, p_min numeric default null, p_limit integer default 50, p_offset integer default 0
)
returns table (kind text, on_date date, recorded_at timestamptz, amount text, name text, note text, ref text, ref_id uuid)
language sql stable set search_path = '' as $$
  with e as (
    select case when l.is_owing then 'owing' else 'lent' end as kind, l.disbursed_on as on_date, l.created_at as recorded_at, -l.principal::numeric as amount,
           b.name, l.notes as note, 'loan' as ref, l.id as ref_id
    from public.loans l join public.borrowers b on b.id = l.borrower_id
    union all
    select 'interest', c.accrued_on, null, c.amount, b.name, '', 'loan', l.id
    from public.loan_charges(public.my_today()) c join public.loans l on l.id = c.loan_id join public.borrowers b on b.id = l.borrower_id
    union all
    select case r.kind when 'payment' then 'repayment' else 'waiver' end, r.paid_on, r.recorded_at, r.amount::numeric, b.name, r.note, 'loan', l.id
    from public.repayments r join public.loans l on l.id = r.loan_id join public.borrowers b on b.id = l.borrower_id where r.voided_by is null
    union all
    select 'correction', (c.created_at at time zone (select p.timezone from public.profiles p where p.id = (select auth.uid())))::date, c.created_at, null, b.name, c.reason, 'loan', l.id
    from public.loan_corrections c join public.loans l on l.id = c.loan_id join public.borrowers b on b.id = l.borrower_id
    union all
    select 'saved', c.contributed_on, c.created_at, c.amount::numeric, g.name, c.note, 'saving', c.id
    from public.savings_contributions c left join public.savings_goals g on g.id = c.goal_id
    union all
    select 'withdrawn', w.withdrawn_on, w.created_at, -w.amount::numeric, g.name, w.note, 'saving', w.id
    from public.savings_withdrawals w left join public.savings_goals g on g.id = w.goal_id
    union all
    select 'moved', t.transferred_on, t.created_at, t.amount::numeric, coalesce(f.name, 'Unallocated') || ' to ' || coalesce(g.name, 'unallocated'), t.note, 'saving', t.id
    from public.goal_transfers t left join public.savings_goals f on f.id = t.from_goal_id left join public.savings_goals g on g.id = t.to_goal_id
    union all
    select 'invested', i.purchased_on, i.created_at, -i.invested_amount::numeric, i.name, i.notes, 'investment', i.id from public.investments i
    union all
    select 'income', i.received_on, i.created_at, i.amount::numeric, initcap(i.source::text), i.note, 'income', i.id from public.income_records i
    union all
    select 'expense', x.spent_on, x.created_at, -x.amount::numeric, c.name, x.note, 'expense', x.id
    from public.expenses x join public.expense_categories c on c.id = x.category_id
  )
  select e.kind, e.on_date, e.recorded_at, round(e.amount, 2)::text, coalesce(e.name, ''), e.note, e.ref, e.ref_id
  from e
  where (p_kind is null or e.kind = p_kind) and (p_from is null or e.on_date >= p_from) and (p_to is null or e.on_date <= p_to)
    and (p_min is null or abs(e.amount) >= p_min)
  order by e.on_date desc, e.recorded_at desc nulls last, e.kind, e.ref_id, e.amount
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
$$;

-- Findings the user has looked at and accepted.
create table public.accepted_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null check (char_length(key) between 1 and 300),
  created_at timestamptz not null default now(),
  unique (user_id, key)
);
alter table public.accepted_checks enable row level security;
create policy own_select on public.accepted_checks for select to authenticated using ((select auth.uid()) = user_id);
create policy own_insert on public.accepted_checks for insert to authenticated with check ((select auth.uid()) = user_id);
create policy own_update on public.accepted_checks for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_delete on public.accepted_checks for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.accepted_checks to authenticated;

-- Likely mistakes. It only reports: nothing is ever changed. The key names the records involved, so a
-- finding that was accepted comes back if another record joins it.
create function public.find_issues()
returns table (key text, kind text, name text, amount text, on_date date, times integer, ref text, ref_id uuid)
language sql stable set search_path = '' as $$
  with all_issues as (
    select 'repayment:' || string_agg(r.id::text, ',' order by r.id) as key, 'same_repayment' as kind, b.name, r.amount::numeric as amount, r.paid_on as on_date,
           count(*)::integer as times, 'loan' as ref, l.id as ref_id
    from public.repayments r join public.loans l on l.id = r.loan_id join public.borrowers b on b.id = l.borrower_id
    where r.voided_by is null group by l.id, b.name, r.amount, r.paid_on, r.kind having count(*) > 1
    union all
    select 'loan:' || string_agg(l.id::text, ',' order by l.id), 'same_loan', b.name, l.principal::numeric, l.disbursed_on, count(*)::integer, 'borrower', b.id
    from public.loans l join public.borrowers b on b.id = l.borrower_id
    group by b.id, b.name, l.principal, l.disbursed_on, l.is_owing having count(*) > 1
    union all
    select 'income:' || string_agg(i.id::text, ',' order by i.id), 'same_income', initcap(i.source::text), i.amount::numeric, i.received_on, count(*)::integer, 'income', (array_agg(i.id order by i.id))[1]
    from public.income_records i group by i.source, i.amount, i.received_on having count(*) > 1
    union all
    select 'expense:' || string_agg(x.id::text, ',' order by x.id), 'same_expense', c.name, x.amount::numeric, x.spent_on, count(*)::integer, 'expense', (array_agg(x.id order by x.id))[1]
    from public.expenses x join public.expense_categories c on c.id = x.category_id
    group by c.id, c.name, x.amount, x.spent_on, x.note having count(*) > 1
    union all
    select 'person:' || string_agg(b.id::text, ',' order by b.id), 'same_person', min(b.name), null, null, count(*)::integer, 'borrower', (array_agg(b.id order by b.created_at, b.id))[1]
    from public.borrowers b group by lower(btrim(b.name)) having count(*) > 1
    union all
    -- Promises that nothing on its way can pay for.
    select 'promise:' || q.id || ':' || q.amount, 'promise', q.person, q.amount::numeric, q.asked_on, 1, 'plan', q.id
    from public.lending_queue() q where q.ready_on is null
    union all
    -- The books themselves: what is left must be what was lent less what was paid.
    select 'books:' || l.id, 'books', b.name, p.principal_left, null, 1, 'loan', l.id
    from public.loan_positions(public.my_today()) p join public.loans l on l.id = p.loan_id join public.borrowers b on b.id = l.borrower_id
    where p.principal_left < 0 or p.charges_left < 0
       or p.principal_left <> p.principal - coalesce((select sum(a.principal_paid) from public.repayments r
            join public.repayment_allocations a on a.repayment_id = r.id where r.loan_id = l.id and r.voided_by is null), 0)
       or exists (select 1 from public.repayments r join public.repayment_allocations a on a.repayment_id = r.id
                  where r.loan_id = l.id and r.amount <> a.charges_paid + a.principal_paid)
  )
  select i.key, i.kind, i.name, round(i.amount, 2)::text, i.on_date, i.times, i.ref, i.ref_id
  from all_issues i where not exists (select 1 from public.accepted_checks a where a.key = left(i.key, 300))
  order by i.kind = 'books' desc, i.on_date desc nulls last, i.name;
$$;

grant execute on function
  public.free_money(), public.lending_room(), public.money_position(),
  public.preview_settlement(numeric, date, public.charge_model, date, numeric, numeric),
  public.activity(text, date, date, numeric, integer, integer), public.find_issues()
to authenticated;
