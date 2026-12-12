-- KLIDAR notebook: saved finds, their re-sightings and snapshots.
-- Run once in the Supabase SQL editor (project tbmanlryzjvxzybzzhxr), after 20261211_known_sites.sql.

create table if not exists public.finds (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  seq integer not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  outline jsonb,
  score integer not null,
  height_m real,
  diameter_m real,
  evidence jsonb,
  alt text,
  status text not null default 'new' check (status in ('new', 'promising', 'unsure', 'ruled_out')),
  confidence smallint check (confidence between 1 and 5),
  notes text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  last_scan_missing boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner, seq)
);

create table if not exists public.find_sightings (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  find_id uuid not null references public.finds (id) on delete cascade,
  seen_at timestamptz not null default now(),
  score integer not null,
  height_m real,
  diameter_m real,
  engine_version text
);

create table if not exists public.find_snapshots (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  find_id uuid not null references public.finds (id) on delete cascade,
  path text not null,
  view text,
  width integer,
  height integer,
  caption text,
  taken_at timestamptz not null default now()
);

create index if not exists find_sightings_find_idx on public.find_sightings (find_id);
create index if not exists find_snapshots_find_idx on public.find_snapshots (find_id);

alter table public.finds enable row level security;
alter table public.find_sightings enable row level security;
alter table public.find_snapshots enable row level security;

do $$
declare t text;
begin
  foreach t in array array['finds', 'find_sightings', 'find_snapshots'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for select to authenticated using (owner = auth.uid())', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner = auth.uid())', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (owner = auth.uid())', t || '_delete_own', t);
  end loop;
end $$;

-- Child rows may only point at a find the caller owns (FK checks ignore RLS).
do $$
declare t text;
begin
  foreach t in array array['find_sightings', 'find_snapshots'] loop
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner = auth.uid() and exists (select 1 from public.finds f where f.id = find_id and f.owner = auth.uid()))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid() and exists (select 1 from public.finds f where f.id = find_id and f.owner = auth.uid()))', t || '_update_own', t);
  end loop;
end $$;

-- Next find number for the signed-in user (N-01, N-02, ...).
-- Created only when missing: 20261212 replaces it with a counter that never reuses a
-- number, and re-running this file must not put the older version back.
do $$
begin
  if to_regprocedure('public.next_find_seq()') is null then
    execute $fn$
      create function public.next_find_seq() returns integer
      language sql stable security invoker set search_path = '' as $body$
        select coalesce(max(seq), 0) + 1 from public.finds where owner = auth.uid()
      $body$
    $fn$;
  end if;
end $$;

drop trigger if exists finds_touch on public.finds;
create or replace function public.finds_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end $$;
create trigger finds_touch before update on public.finds for each row execute function public.finds_touch();

-- Private bucket for snapshots; each user reads and writes only their own folder.
insert into storage.buckets (id, name, public) values ('find-snapshots', 'find-snapshots', false)
on conflict (id) do update set public = false;

drop policy if exists "find_snapshots_read_own" on storage.objects;
drop policy if exists "find_snapshots_write_own" on storage.objects;
drop policy if exists "find_snapshots_delete_own" on storage.objects;
create policy "find_snapshots_read_own" on storage.objects for select to authenticated
  using (bucket_id = 'find-snapshots' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "find_snapshots_write_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'find-snapshots' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "find_snapshots_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'find-snapshots' and (storage.foldername(name))[1] = auth.uid()::text);
