-- Push messages: notifications that reach a phone or computer while Financer is closed.
-- The app sends them (src/app/api/push/route.ts). Nothing is sent until a user turns them on.

-- One row per browser. The address and keys come from that browser.
create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Only the browsers' own push services, so the server can't be pointed at any other address.
  endpoint text not null unique check (
    char_length(endpoint) <= 1000
    and endpoint ~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);
create index push_devices_user_idx on public.push_devices (user_id);

alter table public.push_devices enable row level security;
create policy own_select on public.push_devices for select to authenticated
  using ((select auth.uid()) = user_id);
grant select on public.push_devices to authenticated;
grant select, delete on public.push_devices to service_role;

alter table public.notifications add column pushed_at timestamptz;

-- Turns push on for one browser. A browser keeps its address whoever is logged in, so the
-- address moves to the current user.
create function public.save_push_device(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  delete from public.push_devices where endpoint = p_endpoint;
  insert into public.push_devices (user_id, endpoint, p256dh, auth, created_at)
  values (uid, p_endpoint, p_p256dh, p_auth, clock_timestamp());
  -- Ten is plenty. Older ones belong to browsers that are no longer used.
  delete from public.push_devices where user_id = uid and id not in (
    select id from public.push_devices where user_id = uid order by created_at desc, id limit 10);
end $$;

-- Turns push off for one browser, or for all of the user's. Returns how many that was.
create function public.remove_push_devices(p_endpoint text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  removed integer;
begin
  delete from public.push_devices where user_id = uid and (p_endpoint is null or endpoint = p_endpoint);
  get diagnostics removed = row_count;
  return removed;
end $$;

-- What to send now, one entry per message and device. Each message is handed out once. It works
-- through the users in batches, to stay within the time Supabase allows a call: "next" is what to
-- pass as p_after for the following batch, or null after the last one.
-- This covers all users, so only the server's secret key may call it.
create function public.take_push_messages(p_after uuid default null, p_users integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  batch uuid[] := array(select distinct d.user_id from public.push_devices d
                        where p_after is null or d.user_id > p_after order by d.user_id limit p_users);
  u uuid;
  messages jsonb;
begin
  foreach u in array batch loop
    -- Acts as each user in turn, so that the rules are the same as inside the app.
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
      perform public.refresh_notifications();
    exception when others then
      raise warning 'Could not refresh notifications: %', sqlstate;
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);

  with ready as (
    select n.id
    from public.notifications n
    join public.profiles p on p.id = n.user_id
    left join public.reminders r on r.id = n.reminder_id
    where n.user_id = any (batch)
      and n.pushed_at is null and n.read_at is null and n.created_at > now() - interval '1 day'
      and exists (select 1 from public.push_devices d where d.user_id = n.user_id and d.created_at <= n.created_at)
      -- A time the user chose is kept. Anything else is due from midnight, so it waits for 9 am.
      and (r.due_time is not null or r.snoozed_until is not null
        or (now() at time zone p.timezone)::time >= time '09:00')
    for update of n skip locked
  ),
  taken as (
    update public.notifications n set pushed_at = now() from ready where n.id = ready.id
    returning n.user_id, n.reminder_id, n.title, n.body, n.link, n.created_at
  )
  -- These may show on a locked screen, so an overdue payment doesn't say whose it is.
  select coalesce(jsonb_agg(jsonb_build_object(
    'device_id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth,
    'title', case when t.reminder_id is null then 'A payment is overdue' else t.title end,
    'body', case when t.reminder_id is null then 'Open Financer to see which one.' else t.body end,
    'link', case when t.reminder_id is null then '/notifications' else t.link end,
    'tag', coalesce(t.reminder_id::text, 'overdue'))), '[]')
  into messages
  from taken t join public.push_devices d on d.user_id = t.user_id and d.created_at <= t.created_at;
  return jsonb_build_object('messages', messages, 'next', case when cardinality(batch) = p_users then batch[p_users] end);
end $$;

grant execute on function
  public.save_push_device(text, text, text),
  public.remove_push_devices(text)
to authenticated;
grant execute on function public.take_push_messages(uuid, integer) to service_role;
