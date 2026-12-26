-- Triggers, privileges and Row Level Security.

-- Internal functions live outside the API-exposed schema.
create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------------------
-- Trigger functions
-- ---------------------------------------------------------------------------

create function private.touch_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.id := old.id;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;

create function private.check_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown timezone' using errcode = '22023';
  end if;
  return new;
end $$;

-- True once the owner is gone, i.e. the row is being removed by account deletion.
create function private.owner_deleted(owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from auth.users where id = owner);
$$;

create function private.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  rec uuid := case when tg_op = 'DELETE' then old.id else new.id end;
begin
  if private.owner_deleted(owner) then
    return null;
  end if;
  insert into public.audit_logs (user_id, table_name, record_id, action, old_data, new_data)
  values (owner, tg_table_name, rec, lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;

-- Ledger rows are permanent. The single permitted change is marking one as replaced
-- by a correction, once. This binds every role, including our own functions.
create function private.guard_ledger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if private.owner_deleted(old.user_id) then
      return old;
    end if;
    raise exception 'Ledger entries cannot be deleted' using errcode = '42501';
  end if;
  if (to_jsonb(old) ? 'voided_by')
     and to_jsonb(old) ->> 'voided_by' is null
     and to_jsonb(new) ->> 'voided_by' is not null
     and to_jsonb(new) - 'voided_by' = to_jsonb(old) - 'voided_by' then
    return new;
  end if;
  raise exception 'Ledger entries cannot be changed' using errcode = '42501';
end $$;

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 80));
  insert into public.expense_categories (user_id, name)
  select new.id, c from unnest(array[
    'Food', 'Shopping', 'Travel', 'Education', 'Entertainment', 'Subscriptions', 'Bills']) as c;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create trigger check_timezone before insert or update of timezone on public.profiles
  for each row execute function private.check_timezone();

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'expense_categories', 'recurring_rules', 'income_records', 'savings_goals',
    'savings_contributions', 'savings_withdrawals', 'goal_transfers', 'borrowers', 'loans',
    'collections', 'investments', 'expenses', 'budgets', 'reminders'] loop
    execute format('create trigger touch_row before update on public.%I
      for each row execute function private.touch_row()', t);
  end loop;

  -- Borrowers are left out on purpose: auditing them would keep a person's
  -- contact details after the user deletes them.
  foreach t in array array[
    'income_records', 'savings_goals', 'savings_contributions', 'savings_withdrawals',
    'goal_transfers', 'loans', 'investments', 'expenses'] loop
    execute format('create trigger write_audit after insert or update or delete on public.%I
      for each row execute function private.write_audit()', t);
  end loop;

  foreach t in array array[
    'loan_corrections', 'loan_charge_events', 'repayments', 'repayment_allocations'] loop
    execute format('create trigger guard_ledger before update or delete on public.%I
      for each row execute function private.guard_ledger()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: start from nothing, because Supabase may grant broad defaults.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
-- PUBLIC's built-in EXECUTE can only be revoked globally, not per schema.
alter default privileges revoke execute on functions from public;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
create policy own_select on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy own_update on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
grant select on public.profiles to authenticated;
grant update (display_name, currency, date_format, timezone, theme, expenses_enabled)
  on public.profiles to authenticated;

do $$
declare t text;
begin
  -- Readable by their owner. Writes go only through database functions, which
  -- enforce balances, allocation order and idempotency.
  foreach t in array array[
    'audit_logs', 'income_records', 'savings_goals', 'savings_contributions',
    'savings_withdrawals', 'goal_transfers', 'loans', 'loan_corrections',
    'loan_charge_events', 'repayments', 'repayment_allocations', 'loan_documents',
    'notifications'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own_select on public.%I for select to authenticated
      using ((select auth.uid()) = user_id)', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;

  -- Simple records the owner may manage directly.
  foreach t in array array[
    'borrowers', 'collections', 'investments', 'expenses', 'expense_categories',
    'budgets', 'recurring_rules', 'reminders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own_select on public.%I for select to authenticated
      using ((select auth.uid()) = user_id)', t);
    execute format('create policy own_insert on public.%I for insert to authenticated
      with check ((select auth.uid()) = user_id)', t);
    execute format('create policy own_update on public.%I for update to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy own_delete on public.%I for delete to authenticated
      using ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Users may mark their notifications as read or remove them, nothing else.
create policy own_update on public.notifications for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_delete on public.notifications for delete to authenticated
  using ((select auth.uid()) = user_id);
grant update (read_at), delete on public.notifications to authenticated;
