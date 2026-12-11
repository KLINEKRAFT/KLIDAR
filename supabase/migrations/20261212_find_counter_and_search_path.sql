-- M0: find numbers come from a per-owner counter, functions get a fixed search_path,
-- and RLS policies read auth.uid() once per statement.
-- Safe to re-run. Run after 20261211_notebook.sql in project tbmanlryzjvxzybzzhxr.

-- Per-owner counter, so deleting the highest find never hands its number out again.
create table if not exists public.find_counters (
  owner uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  last_seq integer not null default 0
);

alter table public.find_counters enable row level security;

drop policy if exists "find_counters_select_own" on public.find_counters;
drop policy if exists "find_counters_insert_own" on public.find_counters;
drop policy if exists "find_counters_update_own" on public.find_counters;
create policy "find_counters_select_own" on public.find_counters for select to authenticated using (owner = (select auth.uid()));
create policy "find_counters_insert_own" on public.find_counters for insert to authenticated with check (owner = (select auth.uid()));
create policy "find_counters_update_own" on public.find_counters for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

-- Start each counter at the highest number already used, so nothing is reused.
insert into public.find_counters (owner, last_seq)
select f.owner, max(f.seq) from public.finds f group by f.owner
on conflict (owner) do update set last_seq = greatest(public.find_counters.last_seq, excluded.last_seq);

-- Next find number for the signed-in user (N-01, N-02, ...). Never reuses a number.
create or replace function public.next_find_seq() returns integer
language plpgsql volatile security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  n integer;
begin
  if uid is null then
    raise exception 'signed out';
  end if;
  insert into public.find_counters as c (owner, last_seq)
  values (uid, coalesce((select max(f.seq) from public.finds f where f.owner = uid), 0) + 1)
  on conflict (owner) do update
    set last_seq = greatest(c.last_seq, coalesce((select max(f.seq) from public.finds f where f.owner = uid), 0)) + 1
  returning c.last_seq into n;
  return n;
end $$;

revoke execute on function public.next_find_seq() from public, anon;
grant execute on function public.next_find_seq() to authenticated;

create or replace function public.finds_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end $$;

create or replace function public.known_sites_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end $$;

-- Owner-only policies, rewritten so auth.uid() is evaluated once per statement.
do $$
declare t text;
begin
  foreach t in array array['known_sites', 'finds', 'find_sightings', 'find_snapshots'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for select to authenticated using (owner = (select auth.uid()))', t || '_select_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (owner = (select auth.uid()))', t || '_delete_own', t);
  end loop;
  foreach t in array array['known_sites', 'finds'] loop
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner = (select auth.uid()))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()))', t || '_update_own', t);
  end loop;
  -- Child rows may only point at a find the caller owns (FK checks ignore RLS).
  foreach t in array array['find_sightings', 'find_snapshots'] loop
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner = (select auth.uid()) and exists (select 1 from public.finds f where f.id = find_id and f.owner = (select auth.uid())))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()) and exists (select 1 from public.finds f where f.id = find_id and f.owner = (select auth.uid())))', t || '_update_own', t);
  end loop;
end $$;

-- Covering indexes for the owner foreign keys.
create index if not exists finds_owner_idx on public.finds (owner);
create index if not exists find_sightings_owner_idx on public.find_sightings (owner);
create index if not exists find_snapshots_owner_idx on public.find_snapshots (owner);
