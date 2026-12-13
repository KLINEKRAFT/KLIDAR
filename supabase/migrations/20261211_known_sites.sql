-- KLIDAR known sites: Colin's private list of recorded mounds and sites.
-- Run once in the Supabase SQL editor (project tbmanlryzjvxzybzzhxr).

create table if not exists public.known_sites (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ext_id text,
  name text not null,
  kind text not null default 'other' check (kind in ('burial', 'platform', 'house', 'effigy', 'earthwork', 'other')),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  -- How far off the coordinates may be, in metres (from the number of decimals given).
  precision_m real not null default 15,
  outline jsonb,
  size_m real,
  town text,
  state text,
  culture text,
  period text,
  first_recorded text,
  source text,
  source_url text,
  source_url2 text,
  is_test boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists known_sites_owner_idx on public.known_sites (owner);

alter table public.known_sites enable row level security;

drop policy if exists "known_sites_select_own" on public.known_sites;
drop policy if exists "known_sites_insert_own" on public.known_sites;
drop policy if exists "known_sites_update_own" on public.known_sites;
drop policy if exists "known_sites_delete_own" on public.known_sites;
create policy "known_sites_select_own" on public.known_sites for select to authenticated using (owner = auth.uid());
create policy "known_sites_insert_own" on public.known_sites for insert to authenticated with check (owner = auth.uid());
create policy "known_sites_update_own" on public.known_sites for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy "known_sites_delete_own" on public.known_sites for delete to authenticated using (owner = auth.uid());

create or replace function public.known_sites_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end $$;
drop trigger if exists known_sites_touch on public.known_sites;
create trigger known_sites_touch before update on public.known_sites for each row execute function public.known_sites_touch();
