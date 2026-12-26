-- Investments, and the optional section for expenses, budgets and recurring entries.
-- Income is written by the functions beside allocate_income, because it decides the savings rate.

-- ---------------------------------------------------------------------------
-- Investments. Users type in current values; nothing is fetched or estimated.
-- ---------------------------------------------------------------------------

alter table public.investments add check (purchased_on >= date '1950-01-01');
alter table public.expenses add check (spent_on >= date '1950-01-01');

create function public.investments_overview(p_id uuid default null)
returns table (
  id uuid, name text, category public.investment_category, invested text, current_value text,
  profit text, profit_percent text, purchased_on date, notes text, valued_at timestamptz
)
language sql stable set search_path = '' as $$
  select i.id, i.name, i.category, i.invested_amount::text, i.current_value::text,
         (i.current_value - i.invested_amount)::text,
         round((i.current_value - i.invested_amount) * 100 / i.invested_amount, 1)::text,
         i.purchased_on, i.notes,
         coalesce((select max(a.created_at) from public.audit_logs a
                   where a.table_name = 'investments' and a.record_id = i.id and a.action = 'update'
                     and a.old_data -> 'current_value' <> a.new_data -> 'current_value'), i.created_at)
  from public.investments i
  where p_id is null or i.id = p_id
  order by i.current_value desc, lower(i.name), i.id;
$$;

-- What an investment was recorded as before each change of its amounts.
create function public.investment_changes(p_id uuid)
returns table (changed_at timestamptz, invested text, current_value text)
language sql stable set search_path = '' as $$
  select a.created_at, (a.old_data ->> 'invested_amount')::numeric(14, 2)::text,
         (a.old_data ->> 'current_value')::numeric(14, 2)::text
  from public.audit_logs a
  where a.table_name = 'investments' and a.record_id = p_id and a.action = 'update'
    and (a.old_data -> 'current_value', a.old_data -> 'invested_amount')
        is distinct from (a.new_data -> 'current_value', a.new_data -> 'invested_amount')
  order by a.created_at desc
  limit 100;
$$;

create function public.investments_by_category()
returns table (
  category public.investment_category, holdings integer, invested text, current_value text,
  profit text, profit_percent text
)
language sql stable set search_path = '' as $$
  select i.category, count(*)::integer, sum(i.invested_amount)::text, sum(i.current_value)::text,
         sum(i.current_value - i.invested_amount)::text,
         round(sum(i.current_value - i.invested_amount) * 100 / sum(i.invested_amount), 1)::text
  from public.investments i
  group by i.category
  order by sum(i.current_value) desc, i.category;
$$;

create function public.investments_summary()
returns table (holdings integer, invested text, current_value text, profit text, profit_percent text)
language sql stable set search_path = '' as $$
  select count(*)::integer, round(coalesce(sum(i.invested_amount), 0), 2)::text,
         round(coalesce(sum(i.current_value), 0), 2)::text,
         round(coalesce(sum(i.current_value - i.invested_amount), 0), 2)::text,
         round(sum(i.current_value - i.invested_amount) * 100 / sum(i.invested_amount), 1)::text
  from public.investments i;
$$;

-- ---------------------------------------------------------------------------
-- Recurring income and expenses, added when the user opens the app
-- ---------------------------------------------------------------------------

-- The last date an entry was added for. Starting from yesterday means that a new rule never
-- fills in the past, and that an entry the user deletes isn't added again.
alter table public.recurring_rules
  add column posted_until date default (public.my_today() - 1),
  add check (starts_on >= date '2000-01-01');

-- The next date a rule adds an entry, or null once it has ended.
create function private.next_entry(r public.recurring_rules) returns date
language sql immutable set search_path = '' as $$
  select case when r.ends_on is null or d.next_on <= r.ends_on then d.next_on end
  from (select case when r.posted_until is null or r.posted_until < r.starts_on then r.starts_on
                    else private.next_occurrence(r.frequency, r.starts_on, r.posted_until) end as next_on) d;
$$;

create function private.post_recurring(uid uuid) returns void
language plpgsql set search_path = '' as $$
declare
  today date := public.my_today();
  r public.recurring_rules;
  next_on date;
begin
  if not exists (select 1 from public.profiles where id = uid and expenses_enabled) then
    return;
  end if;
  -- Locking the rules makes a second tab wait, then find that nothing is due any more.
  for r in
    select x.* from public.recurring_rules x
    where x.user_id = uid and x.active and private.next_entry(x) <= today
    for update
  loop
    loop
      next_on := private.next_entry(r);
      exit when next_on is null or next_on > today;
      if r.kind = 'income' then
        insert into public.income_records (user_id, amount, source, received_on, note, recurring_rule_id)
        values (uid, r.amount, r.income_source, next_on, r.description, r.id)
        on conflict (recurring_rule_id, received_on) do nothing;
      else
        insert into public.expenses (user_id, category_id, amount, spent_on, note, recurring_rule_id)
        values (uid, r.category_id, r.amount, next_on, r.description, r.id)
        on conflict (recurring_rule_id, spent_on) do nothing;
      end if;
      r.posted_until := next_on;
    end loop;
    update public.recurring_rules set posted_until = r.posted_until where id = r.id;
  end loop;
end $$;

-- An entry moved to another date no longer stands for its recurring date.
create function private.detach_moved_entry() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.recurring_rule_id := null;
  return new;
end $$;
create trigger detach_moved_entry before update of spent_on on public.expenses
  for each row when (old.spent_on <> new.spent_on) execute function private.detach_moved_entry();
create trigger detach_moved_entry before update of received_on on public.income_records
  for each row when (old.received_on <> new.received_on) execute function private.detach_moved_entry();

-- A new schedule applies from today. Whatever was due until now has already been added.
create function private.restart_rule() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.posted_until := greatest(new.posted_until, public.my_today() - 1);
  return new;
end $$;
create trigger restart_rule before update of frequency, starts_on, ends_on on public.recurring_rules
  for each row when ((old.frequency, old.starts_on, old.ends_on) is distinct from (new.frequency, new.starts_on, new.ends_on))
  execute function private.restart_rule();

-- Resuming a rule carries on from today instead of filling in the time it was paused.
create function public.set_recurring(p_id uuid, p_active boolean) returns void
language sql set search_path = '' as $$
  update public.recurring_rules
  set active = p_active,
      posted_until = case when p_active and not active then greatest(posted_until, public.my_today() - 1)
                          else posted_until end
  where id = p_id;
$$;

create function public.recurring_list()
returns table (
  id uuid, kind public.entry_kind, amount text, income_source public.income_source, category_id uuid,
  category_name text, description text, frequency public.repeat_frequency, starts_on date, ends_on date,
  active boolean, next_on date
)
language sql stable security definer set search_path = '' as $$
  -- Definer only so that it can use a private helper; rows are filtered by the caller's id.
  select r.id, r.kind, r.amount::text, r.income_source, r.category_id, c.name, r.description, r.frequency,
         r.starts_on, r.ends_on, r.active, private.next_entry(r)
  from public.recurring_rules r left join public.expense_categories c on c.id = r.category_id
  where r.user_id = private.require_user()
  order by r.active desc, private.next_entry(r) nulls last, r.kind, r.created_at;
$$;

-- Called once per page view: adds what has fallen due and returns the number of unread notifications.
create function public.catch_up() returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform private.post_recurring(private.require_user());
  return public.refresh_notifications();
end $$;

-- ---------------------------------------------------------------------------
-- Budgets. One applies every month until it is changed; zero ends it.
-- ---------------------------------------------------------------------------

alter table public.budgets alter column amount type public.money_nonneg;

-- For the functions below. The app reads budgets from them, as text.
create function public.budgets_for(p_month date)
returns table (category_id uuid, amount numeric)
language sql stable set search_path = '' as $$
  select b.category_id, b.amount::numeric
  from (select distinct on (x.category_id) x.category_id, x.amount
        from public.budgets x
        where x.month <= date_trunc('month', p_month)::date
        order by x.category_id, x.month desc) b
  where b.amount > 0;
$$;

-- p_items: [{"category_id": null for all spending, "amount": "0" for no budget}, ...]
create function public.save_budgets(p_items jsonb) returns void
language sql set search_path = '' as $$
  insert into public.budgets (user_id, category_id, month, amount)
  select (select auth.uid()), x.category_id, date_trunc('month', public.my_today())::date, x.amount
  from jsonb_to_recordset(p_items) as x (category_id uuid, amount numeric)
  left join public.budgets_for(public.my_today()) b on b.category_id is not distinct from x.category_id
  where x.amount <> coalesce(b.amount, 0)
  on conflict (user_id, month, category_id) do update set amount = excluded.amount;
$$;

-- ---------------------------------------------------------------------------
-- Monthly overview
-- ---------------------------------------------------------------------------

create function public.categories_overview()
returns table (id uuid, name text, archived boolean, in_use boolean)
language sql stable set search_path = '' as $$
  select c.id, c.name, c.archived_at is not null,
         exists (select 1 from public.expenses e where e.category_id = c.id)
           or exists (select 1 from public.recurring_rules r where r.category_id = c.id)
  from public.expense_categories c
  order by c.archived_at is not null, lower(c.name);
$$;

create function public.money_month(p_month date)
returns table (income text, expenses text, difference text, budget text, budget_left text, budget_used text)
language sql stable set search_path = '' as $$
  with m as (select date_trunc('month', p_month)::date as first, (date_trunc('month', p_month) + interval '1 month')::date as after),
  i as (select coalesce(sum(x.amount), 0) as total from public.income_records x, m where x.received_on >= m.first and x.received_on < m.after),
  e as (select coalesce(sum(x.amount), 0) as total from public.expenses x, m where x.spent_on >= m.first and x.spent_on < m.after)
  select round(i.total, 2)::text, round(e.total, 2)::text, round(i.total - e.total, 2)::text,
         b.amount::text, round(b.amount - e.total, 2)::text, round(e.total * 100 / b.amount, 1)::text
  from i cross join e left join public.budgets_for(p_month) b on b.category_id is null;
$$;

-- Categories with spending or a budget in a month.
create function public.month_categories(p_month date)
returns table (category_id uuid, name text, spent text, budget text, budget_left text)
language sql stable set search_path = '' as $$
  with m as (select date_trunc('month', p_month)::date as first, (date_trunc('month', p_month) + interval '1 month')::date as after),
  s as (
    select e.category_id, sum(e.amount) as spent from public.expenses e, m
    where e.spent_on >= m.first and e.spent_on < m.after group by e.category_id
  )
  select c.id, c.name, round(coalesce(s.spent, 0), 2)::text, b.amount::text, round(b.amount - coalesce(s.spent, 0), 2)::text
  from public.expense_categories c
  left join s on s.category_id = c.id
  left join public.budgets_for(p_month) b on b.category_id = c.id
  where s.spent is not null or b.amount is not null
  order by coalesce(s.spent, 0) desc, lower(c.name);
$$;

-- Income and expenses of a month, or one entry. An income recorded together with a savings
-- allocation is edited there, so allocation_id says which entry to open.
create function public.money_entries(p_month date default null, p_id uuid default null)
returns table (
  kind public.entry_kind, id uuid, entry_date date, amount text, income_source public.income_source,
  category_id uuid, category_name text, note text, recurring boolean, saved text, allocation_id uuid
)
language sql stable set search_path = '' as $$
  with m as (select date_trunc('month', p_month)::date as first, (date_trunc('month', p_month) + interval '1 month')::date as after)
  select t.kind, t.id, t.entry_date, t.amount::text, t.income_source, t.category_id, t.category_name, t.note,
         t.recurring, t.saved::text, t.allocation_id
  from (
    select 'income'::public.entry_kind as kind, i.id, i.received_on as entry_date, i.amount, i.source as income_source,
           null::uuid as category_id, null::text as category_name, i.note, i.recurring_rule_id is not null as recurring,
           (select sum(c.amount) from public.savings_contributions c where c.income_id = i.id) as saved,
           (select c.id from public.savings_contributions c where c.income_id = i.id and c.request_id = i.request_id) as allocation_id,
           i.created_at
    from public.income_records i, m
    where (p_month is null or (i.received_on >= m.first and i.received_on < m.after)) and (p_id is null or i.id = p_id)
    union all
    select 'expense', e.id, e.spent_on, e.amount, null, e.category_id, c.name, e.note, e.recurring_rule_id is not null,
           null, null, e.created_at
    from public.expenses e join public.expense_categories c on c.id = e.category_id, m
    where (p_month is null or (e.spent_on >= m.first and e.spent_on < m.after)) and (p_id is null or e.id = p_id)
  ) t
  order by t.entry_date desc, t.created_at desc, t.id
  limit 1000;
$$;

-- ---------------------------------------------------------------------------
-- Analytics
-- ---------------------------------------------------------------------------

create function public.money_by_month(p_months integer default 12, p_today date default null)
returns table (month date, income text, expenses text)
language sql stable set search_path = '' as $$
  with m as (
    select (date_trunc('month', coalesce(p_today, public.my_today())) - make_interval(months => n))::date as month
    from generate_series(0, least(greatest(p_months, 1), 60) - 1) n
  ),
  i as (select date_trunc('month', received_on)::date as month, sum(amount) as total from public.income_records group by 1),
  e as (select date_trunc('month', spent_on)::date as month, sum(amount) as total from public.expenses group by 1)
  select m.month, round(coalesce(i.total, 0), 2)::text, round(coalesce(e.total, 0), 2)::text
  from m left join i using (month) left join e using (month)
  order by m.month;
$$;

create function public.spending_by_category(p_months integer default 12, p_today date default null)
returns table (category_id uuid, name text, spent text, share text)
language sql stable set search_path = '' as $$
  with m as (select date_trunc('month', coalesce(p_today, public.my_today())) as month),
  p as (
    -- Plain dates, so that the index on them can be used.
    select (m.month - make_interval(months => least(greatest(p_months, 1), 60) - 1))::date as first,
           (m.month + interval '1 month')::date as after
    from m
  )
  select c.id, c.name, sum(e.amount)::text, round(sum(e.amount) * 100 / sum(sum(e.amount)) over (), 1)::text
  from p join public.expenses e on e.spent_on >= p.first and e.spent_on < p.after
  join public.expense_categories c on c.id = e.category_id
  group by c.id, c.name
  order by sum(e.amount) desc, lower(c.name);
$$;

grant execute on function
  public.investments_overview(uuid),
  public.investment_changes(uuid),
  public.investments_by_category(),
  public.investments_summary(),
  public.set_recurring(uuid, boolean),
  public.recurring_list(),
  public.catch_up(),
  public.budgets_for(date),
  public.save_budgets(jsonb),
  public.categories_overview(),
  public.money_month(date),
  public.month_categories(date),
  public.money_entries(date, uuid),
  public.money_by_month(integer, date),
  public.spending_by_category(integer, date)
to authenticated;
