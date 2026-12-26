-- Savings and goals: the only way to write to these tables.
--
-- Writers are SECURITY DEFINER, so each one identifies the caller with
-- private.require_user() and filters every statement by that id.
-- Readers are SECURITY INVOKER, so Row Level Security applies to them.
-- Messages raised with the default code (P0001) are written for the user to read.
-- Readers return money as text, so it never becomes a floating-point number in JavaScript.

create function private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  return uid;
end $$;

-- Today where the user lives.
create function public.my_today() returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone p.timezone)::date from public.profiles p where p.id = (select auth.uid());
$$;

create function private.check_money(n numeric) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if n is null or n <= 0 or n > 999999999999.99 or n <> round(n, 2) then
    raise exception 'Enter an amount above zero, with at most two decimal places.';
  end if;
  return n;
end $$;

create function private.check_past(d date) returns date
language plpgsql stable set search_path = '' as $$
begin
  if d is null or d < date '1950-01-01' then
    raise exception 'Enter a valid date.';
  end if;
  if d > public.my_today() then
    raise exception 'The date can''t be in the future.';
  end if;
  return d;
end $$;

create function private.show_date(d date) returns text
language sql immutable set search_path = '' as $$ select to_char(d, 'DD Mon YYYY') $$;

-- Serialises one user's savings changes, so concurrent requests can't both spend the same money.
create function private.lock_savings(uid uuid) returns void
language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('savings:' || uid::text, 0));
$$;

-- Every movement of saved money. A null pot is unallocated savings.
create function private.savings_moves(uid uuid)
returns table (pot uuid, moved_on date, amount numeric)
language sql stable set search_path = '' as $$
  select goal_id, contributed_on, amount::numeric from public.savings_contributions where user_id = uid
  union all
  select goal_id, withdrawn_on, -amount::numeric from public.savings_withdrawals where user_id = uid
  union all
  select from_goal_id, transferred_on, -amount::numeric from public.goal_transfers where user_id = uid
  union all
  select to_goal_id, transferred_on, amount::numeric from public.goal_transfers where user_id = uid;
$$;

-- Checked after every change: no pot may ever have been below zero on any date.
create function private.assert_savings(uid uuid) returns void
language plpgsql stable set search_path = '' as $$
declare
  bad record;
begin
  select r.pot, r.moved_on, r.balance, g.name into bad
  from (
    select d.pot, d.moved_on, sum(d.amount) over (partition by d.pot order by d.moved_on) as balance
    from (select m.pot, m.moved_on, sum(m.amount) as amount
          from private.savings_moves(uid) m group by m.pot, m.moved_on) d
  ) r
  left join public.savings_goals g on g.id = r.pot
  where r.balance < 0
  order by r.moved_on
  limit 1;
  if found then
    raise exception '%', format('There isn''t enough in %s on %s: it would be short by %s.',
      coalesce('"' || bad.name || '"', 'unallocated savings'),
      private.show_date(bad.moved_on), (-bad.balance)::text);
  end if;

  if exists (
    select 1 from public.savings_goals g
    where g.user_id = uid and g.status = 'cancelled'
      and (select coalesce(sum(m.amount), 0) from private.savings_moves(uid) m where m.pot = g.id) <> 0
  ) then
    raise exception 'This would leave money in a cancelled goal. Reopen the goal first.';
  end if;
end $$;

create function private.check_goal_accepts(uid uuid, goal uuid) returns void
language plpgsql stable set search_path = '' as $$
declare s public.goal_status;
begin
  if goal is null then return; end if;
  select status into s from public.savings_goals where id = goal and user_id = uid;
  if not found then raise exception 'That goal doesn''t exist.'; end if;
  if s <> 'active' then
    raise exception 'That goal is %. Only active goals can receive money.', s;
  end if;
end $$;

create function private.already_submitted() returns void
language plpgsql immutable set search_path = '' as $$
begin
  raise exception 'This form was already submitted with different details. Open a new form to add another entry.';
end $$;

-- Savings taken from an income can't exceed it or come before it.
create function private.assert_income(p_income_id uuid) returns void
language plpgsql stable set search_path = '' as $$
declare
  i public.income_records;
  saved numeric;
  first_saved date;
begin
  select * into i from public.income_records where id = p_income_id;
  select coalesce(sum(amount), 0), min(contributed_on) into saved, first_saved
  from public.savings_contributions where income_id = p_income_id;
  if saved > i.amount then
    raise exception 'You can''t save more than the income you received.';
  end if;
  if first_saved < i.received_on then
    raise exception '%', format('This income arrived on %s, so savings from it can''t be dated earlier.',
      private.show_date(i.received_on));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Entries. Repeating a request returns the first result instead of a duplicate.
-- ---------------------------------------------------------------------------

create function public.add_savings(
  p_request_id uuid, p_amount numeric, p_on date, p_goal_id uuid default null, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior public.savings_contributions;
  result uuid;
begin
  perform private.lock_savings(uid);
  select * into prior from public.savings_contributions where user_id = uid and request_id = p_request_id;
  if found then
    if (prior.amount, prior.contributed_on, prior.goal_id, prior.note)
       is distinct from (p_amount, p_on, p_goal_id, coalesce(p_note, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  perform private.check_goal_accepts(uid, p_goal_id);
  insert into public.savings_contributions (user_id, request_id, amount, source, goal_id, contributed_on, note)
  values (uid, p_request_id, private.check_money(p_amount), 'direct', p_goal_id,
          private.check_past(p_on), coalesce(p_note, ''))
  returning id into result;
  return result;
end $$;

create function public.allocate_income(
  p_request_id uuid, p_income numeric, p_source public.income_source, p_savings numeric,
  p_on date, p_goal_id uuid default null, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior record;
  income uuid;
  result uuid;
begin
  perform private.lock_savings(uid);
  select c.id, c.amount, c.goal_id, c.contributed_on, c.note, i.amount as income_amount, i.source into prior
  from public.savings_contributions c join public.income_records i on i.id = c.income_id
  where c.user_id = uid and c.request_id = p_request_id;
  if found then
    if (prior.amount, prior.income_amount, prior.source, prior.contributed_on, prior.goal_id, prior.note)
       is distinct from (p_savings, p_income, p_source, p_on, p_goal_id, coalesce(p_note, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  if private.check_money(p_savings) > private.check_money(p_income) then
    raise exception 'You can''t save more than the income you received.';
  end if;
  perform private.check_goal_accepts(uid, p_goal_id);
  insert into public.income_records (user_id, request_id, amount, source, received_on, note)
  values (uid, p_request_id, p_income, p_source, private.check_past(p_on), coalesce(p_note, ''))
  returning id into income;
  insert into public.savings_contributions
    (user_id, request_id, amount, source, income_id, goal_id, contributed_on, note)
  values (uid, p_request_id, p_savings, 'income', income, p_goal_id, p_on, coalesce(p_note, ''))
  returning id into result;
  return result;
end $$;

-- Income recorded on its own. It counts towards the savings rate even if none of it is saved.
create function public.record_income(
  p_request_id uuid, p_amount numeric, p_source public.income_source, p_on date, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior public.income_records;
  result uuid;
begin
  perform private.lock_savings(uid);
  select * into prior from public.income_records where user_id = uid and request_id = p_request_id;
  if found then
    if (prior.amount, prior.source, prior.received_on, prior.note)
       is distinct from (p_amount, p_source, p_on, coalesce(p_note, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  insert into public.income_records (user_id, request_id, amount, source, received_on, note)
  values (uid, p_request_id, private.check_money(p_amount), p_source, private.check_past(p_on), coalesce(p_note, ''))
  returning id into result;
  return result;
end $$;

create function public.update_income(
  p_id uuid, p_amount numeric, p_source public.income_source, p_on date, p_note text default ''
) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  perform private.lock_savings(uid);
  update public.income_records
  set amount = private.check_money(p_amount), source = p_source, received_on = private.check_past(p_on),
      note = coalesce(p_note, '')
  where id = p_id and user_id = uid;
  if not found then raise exception 'That income doesn''t exist.'; end if;
  perform private.assert_income(p_id);
end $$;

create function public.delete_income(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  perform private.lock_savings(uid);
  if exists (select 1 from public.savings_contributions where income_id = p_id and user_id = uid) then
    raise exception 'Part of this income is in your savings. Delete that savings entry first.';
  end if;
  delete from public.income_records where id = p_id and user_id = uid;
  if not found then raise exception 'That income doesn''t exist.'; end if;
end $$;

-- Saves part of an income that is already recorded, so the income isn't counted twice.
create function public.save_from_income(
  p_request_id uuid, p_income_id uuid, p_amount numeric, p_on date, p_goal_id uuid default null, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior public.savings_contributions;
  result uuid;
begin
  perform private.lock_savings(uid);
  select * into prior from public.savings_contributions where user_id = uid and request_id = p_request_id;
  if found then
    if (prior.amount, prior.contributed_on, prior.income_id, prior.goal_id, prior.note)
       is distinct from (p_amount, p_on, p_income_id, p_goal_id, coalesce(p_note, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  if not exists (select 1 from public.income_records where id = p_income_id and user_id = uid) then
    raise exception 'That income doesn''t exist.';
  end if;
  perform private.check_goal_accepts(uid, p_goal_id);
  insert into public.savings_contributions
    (user_id, request_id, amount, source, income_id, goal_id, contributed_on, note)
  values (uid, p_request_id, private.check_money(p_amount), 'income', p_income_id, p_goal_id,
          private.check_past(p_on), coalesce(p_note, ''))
  returning id into result;
  perform private.assert_income(p_income_id);
  return result;
end $$;

create function public.withdraw_savings(
  p_request_id uuid, p_amount numeric, p_on date, p_goal_id uuid default null, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior public.savings_withdrawals;
  result uuid;
begin
  perform private.lock_savings(uid);
  select * into prior from public.savings_withdrawals where user_id = uid and request_id = p_request_id;
  if found then
    if (prior.amount, prior.withdrawn_on, prior.goal_id, prior.note)
       is distinct from (p_amount, p_on, p_goal_id, coalesce(p_note, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  if p_goal_id is not null and not exists (
    select 1 from public.savings_goals where id = p_goal_id and user_id = uid) then
    raise exception 'That goal doesn''t exist.';
  end if;
  insert into public.savings_withdrawals (user_id, request_id, amount, goal_id, withdrawn_on, note)
  values (uid, p_request_id, private.check_money(p_amount), p_goal_id,
          private.check_past(p_on), coalesce(p_note, ''))
  returning id into result;
  perform private.assert_savings(uid);
  return result;
end $$;

create function public.transfer_savings(
  p_request_id uuid, p_amount numeric, p_on date, p_from uuid default null, p_to uuid default null,
  p_note text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior public.goal_transfers;
  result uuid;
begin
  perform private.lock_savings(uid);
  select * into prior from public.goal_transfers where user_id = uid and request_id = p_request_id;
  if found then
    if (prior.amount, prior.transferred_on, prior.from_goal_id, prior.to_goal_id, prior.note)
       is distinct from (p_amount, p_on, p_from, p_to, coalesce(p_note, '')) then
      perform private.already_submitted();
    end if;
    return prior.id;
  end if;
  if p_from is not distinct from p_to then
    raise exception 'Choose two different places to move money between.';
  end if;
  if p_from is not null and not exists (
    select 1 from public.savings_goals where id = p_from and user_id = uid) then
    raise exception 'That goal doesn''t exist.';
  end if;
  perform private.check_goal_accepts(uid, p_to);
  insert into public.goal_transfers (user_id, request_id, amount, from_goal_id, to_goal_id, transferred_on, note)
  values (uid, p_request_id, private.check_money(p_amount), p_from, p_to,
          private.check_past(p_on), coalesce(p_note, ''))
  returning id into result;
  perform private.assert_savings(uid);
  return result;
end $$;

-- Corrections. The audit trigger keeps the previous values.
create function public.update_savings_entry(
  p_kind text, p_id uuid, p_amount numeric, p_on date, p_goal_id uuid default null,
  p_note text default '', p_income numeric default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  c public.savings_contributions;
  w public.savings_withdrawals;
begin
  perform private.lock_savings(uid);
  perform private.check_money(p_amount);
  perform private.check_past(p_on);
  if p_kind = 'contribution' then
    select * into c from public.savings_contributions where id = p_id and user_id = uid;
    if not found then raise exception 'That entry doesn''t exist.'; end if;
    if c.goal_id is distinct from p_goal_id then
      if c.source = 'opening' then
        raise exception 'A starting amount belongs to its goal. Use a transfer to move it.';
      end if;
      perform private.check_goal_accepts(uid, p_goal_id);
    end if;
    update public.savings_contributions
    set amount = p_amount, contributed_on = p_on, goal_id = p_goal_id, note = coalesce(p_note, '')
    where id = p_id;
    if c.source = 'income' then
      -- An allocation and its income come from one form, so they share a request id and are
      -- edited together. Savings taken from an income recorded earlier leave that income alone.
      if exists (select 1 from public.income_records where id = c.income_id and request_id = c.request_id) then
        perform private.check_money(p_income);
        update public.income_records set amount = p_income, received_on = p_on where id = c.income_id;
      end if;
      perform private.assert_income(c.income_id);
    end if;
  elsif p_kind = 'withdrawal' then
    select * into w from public.savings_withdrawals where id = p_id and user_id = uid;
    if not found then raise exception 'That entry doesn''t exist.'; end if;
    if p_goal_id is not null and not exists (
      select 1 from public.savings_goals where id = p_goal_id and user_id = uid) then
      raise exception 'That goal doesn''t exist.';
    end if;
    update public.savings_withdrawals
    set amount = p_amount, withdrawn_on = p_on, goal_id = p_goal_id, note = coalesce(p_note, '')
    where id = p_id;
  elsif p_kind = 'transfer' then
    -- Where a transfer went can't be edited; delete it and make a new one instead.
    update public.goal_transfers
    set amount = p_amount, transferred_on = p_on, note = coalesce(p_note, '')
    where id = p_id and user_id = uid;
    if not found then raise exception 'That entry doesn''t exist.'; end if;
  else
    raise exception 'Unknown entry type.';
  end if;
  perform private.assert_savings(uid);
end $$;

create function public.delete_savings_entry(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  c public.savings_contributions;
begin
  perform private.lock_savings(uid);
  if p_kind = 'contribution' then
    delete from public.savings_contributions where id = p_id and user_id = uid returning * into c;
    if not found then raise exception 'That entry doesn''t exist.'; end if;
    -- An income recorded on the same form as this allocation goes with it.
    delete from public.income_records i
    where i.id = c.income_id and i.request_id = c.request_id
      and not exists (select 1 from public.savings_contributions x where x.income_id = i.id);
  elsif p_kind = 'withdrawal' then
    delete from public.savings_withdrawals where id = p_id and user_id = uid;
    if not found then raise exception 'That entry doesn''t exist.'; end if;
  elsif p_kind = 'transfer' then
    delete from public.goal_transfers where id = p_id and user_id = uid;
    if not found then raise exception 'That entry doesn''t exist.'; end if;
  else
    raise exception 'Unknown entry type.';
  end if;
  perform private.assert_savings(uid);
end $$;

-- ---------------------------------------------------------------------------
-- Goals
-- ---------------------------------------------------------------------------

-- p_id is generated with the form, so submitting twice can't create two goals.
create function public.create_goal(
  p_id uuid, p_name text, p_description text, p_target numeric, p_starting numeric,
  p_starts_on date, p_target_date date, p_priority public.priority_level, p_icon text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  prior public.savings_goals;
  starting numeric;
begin
  perform private.lock_savings(uid);
  select * into prior from public.savings_goals where id = p_id and user_id = uid;
  if found then
    select coalesce(sum(amount), 0) into starting from public.savings_contributions where goal_id = p_id and source = 'opening';
    if (prior.name, prior.description, prior.target_amount, prior.starts_on, prior.target_date, prior.priority, prior.icon, starting)
       is distinct from (btrim(p_name), coalesce(p_description, ''), p_target, p_starts_on, p_target_date, p_priority, p_icon, coalesce(p_starting, 0)) then
      perform private.already_submitted();
    end if;
    return p_id;
  end if;
  if p_target_date <= p_starts_on then
    raise exception 'The target date must be after the start date.';
  end if;
  insert into public.savings_goals
    (id, user_id, name, description, target_amount, starts_on, target_date, priority, icon)
  values (p_id, uid, btrim(p_name), coalesce(p_description, ''), private.check_money(p_target),
          p_starts_on, p_target_date, p_priority, p_icon);
  if coalesce(p_starting, 0) <> 0 then
    insert into public.savings_contributions (user_id, amount, source, goal_id, contributed_on)
    values (uid, private.check_money(p_starting), 'opening', p_id, least(p_starts_on, public.my_today()));
  end if;
  return p_id;
end $$;

create function public.update_goal(
  p_id uuid, p_name text, p_description text, p_target numeric,
  p_starts_on date, p_target_date date, p_priority public.priority_level, p_icon text
) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if p_target_date <= p_starts_on then
    raise exception 'The target date must be after the start date.';
  end if;
  update public.savings_goals
  set name = btrim(p_name), description = coalesce(p_description, ''),
      target_amount = private.check_money(p_target), starts_on = p_starts_on,
      target_date = p_target_date, priority = p_priority, icon = p_icon
  where id = p_id and user_id = uid;
  if not found then raise exception 'That goal doesn''t exist.'; end if;
end $$;

create function public.set_goal_status(p_id uuid, p_status public.goal_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  g public.savings_goals;
  balance numeric;
  last_move date;
begin
  perform private.lock_savings(uid);
  select * into g from public.savings_goals where id = p_id and user_id = uid;
  if not found then raise exception 'That goal doesn''t exist.'; end if;
  if g.status = p_status then return; end if;
  if g.status in ('completed', 'cancelled') and p_status <> 'active' then
    raise exception 'Reopen this goal before changing its status.';
  end if;
  if p_status = 'cancelled' then
    select coalesce(sum(m.amount), 0), max(m.moved_on) into balance, last_move
    from private.savings_moves(uid) m where m.pot = p_id;
    if balance > 0 then
      insert into public.goal_transfers (user_id, from_goal_id, amount, transferred_on, note)
      values (uid, p_id, balance, greatest(public.my_today(), last_move), 'Goal cancelled');
    end if;
  end if;
  update public.savings_goals set status = p_status where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- Readers
-- ---------------------------------------------------------------------------

create function public.savings_summary()
returns table (
  total_income text, income_linked text, direct text, contributions text,
  withdrawals text, net text, unallocated text, savings_rate text
)
language sql stable set search_path = '' as $$
  with i as (select coalesce(sum(amount), 0) as total from public.income_records),
  c as (
    select coalesce(sum(amount) filter (where source = 'income'), 0) as linked,
           coalesce(sum(amount) filter (where source <> 'income'), 0) as direct,
           coalesce(sum(amount), 0) as total,
           coalesce(sum(amount) filter (where goal_id is null), 0) as loose
    from public.savings_contributions
  ),
  w as (
    select coalesce(sum(amount), 0) as total,
           coalesce(sum(amount) filter (where goal_id is null), 0) as loose
    from public.savings_withdrawals
  ),
  t as (
    select coalesce(sum(amount) filter (where to_goal_id is null), 0)
         - coalesce(sum(amount) filter (where from_goal_id is null), 0) as loose
    from public.goal_transfers
  )
  select round(i.total, 2)::text, round(c.linked, 2)::text, round(c.direct, 2)::text,
         round(c.total, 2)::text, round(w.total, 2)::text, round(c.total - w.total, 2)::text,
         round(c.loose - w.loose + t.loose, 2)::text,
         case when i.total > 0 then round(c.linked * 100 / i.total, 1)::text end
  from i, c, w, t;
$$;

-- income_id is set only when the income was recorded separately and is edited on its own page.
create function public.savings_history(
  p_limit integer default 50, p_offset integer default 0, p_goal_id uuid default null,
  p_entry_id uuid default null
)
returns table (
  kind text, id uuid, entry_date date, amount text, source text,
  goal_id uuid, goal_name text, to_goal_id uuid, to_goal_name text,
  income_amount text, income_id uuid, note text
)
language sql stable set search_path = '' as $$
  select h.kind, h.id, h.entry_date, h.amount::text, h.source,
         h.goal_id, g.name, h.to_goal_id, tg.name, h.income_amount::text, h.income_id, h.note
  from (
    select 'contribution' as kind, c.id, c.contributed_on as entry_date, c.amount, c.source::text as source,
           c.goal_id, null::uuid as to_goal_id, i.amount as income_amount,
           case when i.request_id <> c.request_id then i.id end as income_id, c.note, c.created_at
    from public.savings_contributions c left join public.income_records i on i.id = c.income_id
    union all
    select 'withdrawal', w.id, w.withdrawn_on, w.amount, null, w.goal_id, null, null, null, w.note, w.created_at
    from public.savings_withdrawals w
    union all
    select 'transfer', t.id, t.transferred_on, t.amount, null, t.from_goal_id, t.to_goal_id, null, null, t.note, t.created_at
    from public.goal_transfers t
  ) h
  left join public.savings_goals g on g.id = h.goal_id
  left join public.savings_goals tg on tg.id = h.to_goal_id
  where (p_goal_id is null or p_goal_id in (h.goal_id, h.to_goal_id))
    and (p_entry_id is null or h.id = p_entry_id)
  order by h.entry_date desc, h.created_at desc, h.id
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
$$;

-- Earlier versions of one savings entry, from the audit log.
create function public.entry_changes(p_id uuid)
returns table (changed_at timestamptz, old_amount text, new_amount text, old_date date, new_date date)
language sql stable set search_path = '' as $$
  select a.created_at, a.old_data ->> 'amount', a.new_data ->> 'amount',
         coalesce(a.old_data ->> 'contributed_on', a.old_data ->> 'withdrawn_on', a.old_data ->> 'transferred_on')::date,
         coalesce(a.new_data ->> 'contributed_on', a.new_data ->> 'withdrawn_on', a.new_data ->> 'transferred_on')::date
  from public.audit_logs a
  where a.record_id = p_id and a.action = 'update'
    and a.table_name in ('savings_contributions', 'savings_withdrawals', 'goal_transfers')
  order by a.created_at desc;
$$;
-- Pace ignores the starting amount and is reported only after 7 days, because a single
-- early deposit would otherwise predict an absurd finish date.
-- On track means within 5% of the target of a straight line from start to target date.
create function public.goals_overview(p_today date default null)
returns table (
  id uuid, name text, description text, icon text, priority public.priority_level,
  status public.goal_status, starts_on date, target_date date,
  target text, saved text, remaining text, percent text, days_left integer,
  required_daily text, required_weekly text, required_monthly text,
  pace_monthly text, projected_on date, progress text
)
language sql stable set search_path = '' as $$
  with today as (select coalesce(p_today, public.my_today()) as d),
  moves as (
    select goal_id as pot, contributed_on as moved_on, amount::numeric as amount, source = 'opening' as opening
    from public.savings_contributions where goal_id is not null
    union all
    select goal_id, withdrawn_on, -amount::numeric, false from public.savings_withdrawals where goal_id is not null
    union all
    select from_goal_id, transferred_on, -amount::numeric, false from public.goal_transfers where from_goal_id is not null
    union all
    select to_goal_id, transferred_on, amount::numeric, false from public.goal_transfers where to_goal_id is not null
  ),
  b as (
    select pot, sum(amount) as balance, coalesce(sum(amount) filter (where opening), 0) as opening,
           min(moved_on) filter (where not opening) as first_move
    from moves group by pot
  ),
  g as (
    select g.*, t.d as today,
           coalesce(b.balance, 0) as balance, coalesce(b.opening, 0) as opening,
           greatest(g.target_amount - coalesce(b.balance, 0), 0) as left_to_save,
           g.target_date - greatest(t.d, g.starts_on) as days,
           t.d - least(g.starts_on, coalesce(b.first_move, g.starts_on)) as elapsed
    from public.savings_goals g cross join today t left join b on b.pot = g.id
  ),
  p as (
    select g.*, case when g.elapsed >= 7 then (g.balance - g.opening) / g.elapsed end as daily_pace
    from g
  )
  select p.id, p.name, p.description, p.icon, p.priority, p.status, p.starts_on, p.target_date,
         p.target_amount::text, round(p.balance, 2)::text, round(p.left_to_save, 2)::text,
         trunc(p.balance * 100 / p.target_amount, 1)::text,
         p.target_date - p.today,
         case when p.days > 0 then (ceil(p.left_to_save * 100 / p.days) / 100)::numeric(16, 2)::text end,
         case when p.days > 0 then
           least(p.left_to_save, ceil(p.left_to_save * 700 / p.days) / 100)::numeric(16, 2)::text end,
         case when p.days > 0 then
           least(p.left_to_save, ceil(p.left_to_save * 3043.75 / p.days) / 100)::numeric(16, 2)::text end,
         round(p.daily_pace * 30.4375, 2)::text,
         case when p.left_to_save > 0 and p.daily_pace > 0 and p.left_to_save / p.daily_pace < 36500
           then p.today + ceil(p.left_to_save / p.daily_pace)::integer end,
         case
           when p.left_to_save = 0 then 'reached'
           when p.today > p.target_date then 'overdue'
           when p.today <= p.starts_on then 'not_started'
           when p.balance - (p.opening + (p.target_amount - p.opening) * (p.today - p.starts_on)
                / (p.target_date - p.starts_on)) > p.target_amount * 0.05 then 'ahead'
           when p.balance - (p.opening + (p.target_amount - p.opening) * (p.today - p.starts_on)
                / (p.target_date - p.starts_on)) < p.target_amount * -0.05 then 'behind'
           else 'on_track'
         end
  from p
  order by array_position(array['active', 'paused', 'completed', 'cancelled'], p.status::text),
           p.priority desc, p.target_date;
$$;

grant execute on function
  public.my_today(),
  public.add_savings(uuid, numeric, date, uuid, text),
  public.allocate_income(uuid, numeric, public.income_source, numeric, date, uuid, text),
  public.record_income(uuid, numeric, public.income_source, date, text),
  public.update_income(uuid, numeric, public.income_source, date, text),
  public.delete_income(uuid),
  public.save_from_income(uuid, uuid, numeric, date, uuid, text),
  public.withdraw_savings(uuid, numeric, date, uuid, text),
  public.transfer_savings(uuid, numeric, date, uuid, uuid, text),
  public.update_savings_entry(text, uuid, numeric, date, uuid, text, numeric),
  public.delete_savings_entry(text, uuid),
  public.create_goal(uuid, text, text, numeric, numeric, date, date, public.priority_level, text),
  public.update_goal(uuid, text, text, numeric, date, date, public.priority_level, text),
  public.set_goal_status(uuid, public.goal_status),
  public.savings_summary(),
  public.savings_history(integer, integer, uuid, uuid),
  public.goals_overview(date),
  public.entry_changes(uuid)
to authenticated;
