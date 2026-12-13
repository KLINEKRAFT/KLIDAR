-- M8 Hunt mode: a drawn area is split into 2 km tiles, a worker scans each tile with the
-- same scan module as the phone, and the candidates form a ranked review queue.
-- Everything is owner-only. Safe to re-run. Run after 20261212_find_counter_and_search_path.sql
-- in project tbmanlryzjvxzybzzhxr.
--
-- Two kinds of caller claim and submit tiles, both through the functions at the bottom:
--  - the signed-in phone, which only ever sees its own tiles (auth.uid());
--  - the daily server job, which has no user and proves itself with a worker secret whose
--    SHA-256 hash lives in public.hunt_worker (no policies: unreadable through the API).

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.hunts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  area jsonb not null,
  area_km2 real not null check (area_km2 > 0 and area_km2 <= 3000),
  status text not null default 'queued' check (status in ('queued', 'running', 'paused', 'done')),
  tiles_total integer not null default 0,
  tiles_done integer not null default 0,
  tiles_failed integer not null default 0,
  tiles_no_lidar integer not null default 0,
  min_score integer not null default 30 check (min_score between 0 and 100),
  engine_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hunt_tiles (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  hunt_id uuid not null references public.hunts (id) on delete cascade,
  idx integer not null,
  bbox jsonb not null,
  core jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts smallint not null default 0,
  locked_at timestamptz,
  finished_at timestamptz,
  error text,
  unique (hunt_id, idx)
);

create table if not exists public.hunt_candidates (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  hunt_id uuid not null references public.hunts (id) on delete cascade,
  tile_id uuid not null references public.hunt_tiles (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  outline jsonb,
  score integer not null check (score between 0 and 100),
  height_m real,
  diameter_m real,
  evidence jsonb,
  alt text,
  components jsonb,
  engine_version text,
  seen boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists hunts_owner_idx on public.hunts (owner, created_at desc);
create index if not exists hunt_tiles_queue_idx on public.hunt_tiles (status, hunt_id, idx);
create index if not exists hunt_tiles_owner_idx on public.hunt_tiles (owner);
create index if not exists hunt_candidates_hunt_idx on public.hunt_candidates (hunt_id, score desc);
create index if not exists hunt_candidates_tile_idx on public.hunt_candidates (tile_id);
create index if not exists hunt_candidates_owner_idx on public.hunt_candidates (owner);

alter table public.hunts enable row level security;
alter table public.hunt_tiles enable row level security;
alter table public.hunt_candidates enable row level security;

drop policy if exists "hunts_select_own" on public.hunts;
drop policy if exists "hunts_insert_own" on public.hunts;
drop policy if exists "hunts_update_own" on public.hunts;
drop policy if exists "hunts_delete_own" on public.hunts;
create policy "hunts_select_own" on public.hunts for select to authenticated using (owner = (select auth.uid()));
create policy "hunts_insert_own" on public.hunts for insert to authenticated with check (owner = (select auth.uid()));
create policy "hunts_update_own" on public.hunts for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "hunts_delete_own" on public.hunts for delete to authenticated using (owner = (select auth.uid()));

-- Child rows may only point at a hunt (and tile) the caller owns: FK checks ignore RLS.
drop policy if exists "hunt_tiles_select_own" on public.hunt_tiles;
drop policy if exists "hunt_tiles_insert_own" on public.hunt_tiles;
drop policy if exists "hunt_tiles_update_own" on public.hunt_tiles;
drop policy if exists "hunt_tiles_delete_own" on public.hunt_tiles;
create policy "hunt_tiles_select_own" on public.hunt_tiles for select to authenticated using (owner = (select auth.uid()));
create policy "hunt_tiles_insert_own" on public.hunt_tiles for insert to authenticated
  with check (owner = (select auth.uid()) and exists (select 1 from public.hunts h where h.id = hunt_id and h.owner = (select auth.uid())));
create policy "hunt_tiles_update_own" on public.hunt_tiles for update to authenticated using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()) and exists (select 1 from public.hunts h where h.id = hunt_id and h.owner = (select auth.uid())));
create policy "hunt_tiles_delete_own" on public.hunt_tiles for delete to authenticated using (owner = (select auth.uid()));

drop policy if exists "hunt_candidates_select_own" on public.hunt_candidates;
drop policy if exists "hunt_candidates_insert_own" on public.hunt_candidates;
drop policy if exists "hunt_candidates_update_own" on public.hunt_candidates;
drop policy if exists "hunt_candidates_delete_own" on public.hunt_candidates;
create policy "hunt_candidates_select_own" on public.hunt_candidates for select to authenticated using (owner = (select auth.uid()));
create policy "hunt_candidates_insert_own" on public.hunt_candidates for insert to authenticated
  with check (owner = (select auth.uid())
    and exists (select 1 from public.hunts h where h.id = hunt_id and h.owner = (select auth.uid()))
    and exists (select 1 from public.hunt_tiles t where t.id = tile_id and t.hunt_id = hunt_candidates.hunt_id and t.owner = (select auth.uid())));
create policy "hunt_candidates_update_own" on public.hunt_candidates for update to authenticated using (owner = (select auth.uid()))
  with check (owner = (select auth.uid())
    and exists (select 1 from public.hunts h where h.id = hunt_id and h.owner = (select auth.uid()))
    and exists (select 1 from public.hunt_tiles t where t.id = tile_id and t.hunt_id = hunt_candidates.hunt_id and t.owner = (select auth.uid())));
create policy "hunt_candidates_delete_own" on public.hunt_candidates for delete to authenticated using (owner = (select auth.uid()));

drop trigger if exists hunts_touch on public.hunts;
create or replace function public.hunts_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger hunts_touch before update on public.hunts for each row execute function public.hunts_touch();

-- The server job's secret, stored only as a SHA-256 hash. RLS on and no policies:
-- nobody reaches this table through the API.
create table if not exists public.hunt_worker (
  id smallint primary key default 1 check (id = 1),
  secret_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.hunt_worker enable row level security;
revoke all on table public.hunt_worker from anon, authenticated;

-- Make a new worker secret and return it once. Run in the SQL editor only; put the value in
-- Vercel as HUNT_WORKER_SECRET. Running it again replaces the old secret.
create or replace function public.hunt_worker_rotate() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare s text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into public.hunt_worker (id, secret_hash) values (1, encode(extensions.digest(s, 'sha256'), 'hex'))
  on conflict (id) do update set secret_hash = excluded.secret_hash, updated_at = now();
  return s;
end $$;
revoke all on function public.hunt_worker_rotate() from public, anon, authenticated;

create or replace function public.hunt_worker_ok(p_secret text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_secret) >= 32, false) and exists (
    select 1 from public.hunt_worker w where w.secret_hash = encode(extensions.digest(p_secret, 'sha256'), 'hex'))
$$;
revoke all on function public.hunt_worker_ok(text) from public, anon, authenticated;

-- Make a hunt and queue its tiles in one step. Runs as the caller, so RLS applies.
create or replace function public.hunt_create(p_name text, p_area jsonb, p_area_km2 real, p_tiles jsonb, p_min_score integer default 30)
returns public.hunts
language plpgsql volatile security invoker set search_path = '' as $$
declare h public.hunts;
begin
  if jsonb_typeof(p_tiles) is distinct from 'array' or jsonb_array_length(p_tiles) = 0 then
    raise exception 'a hunt needs at least one tile' using errcode = '22023';
  end if;
  -- The app caps a hunt at 3000 km2, about 930 tiles of 1.8 km; the limit is enforced here as
  -- well, because the app's own check can be bypassed by calling this function directly.
  if jsonb_array_length(p_tiles) > 2000 then
    raise exception 'a hunt can have at most 2000 tiles' using errcode = '22023';
  end if;
  -- Every tile's scan window and core must be a real, small lng/lat box: [west, south, east, north].
  if exists (
    select 1 from jsonb_array_elements(p_tiles) t, lateral (values (t -> 'bbox'), (t -> 'core')) b (box)
    where case
      when jsonb_typeof(t -> 'idx') is distinct from 'number' then true
      when jsonb_typeof(b.box) is distinct from 'array' then true
      when jsonb_array_length(b.box) <> 4 then true
      when exists (select 1 from jsonb_array_elements(b.box) v where jsonb_typeof(v) <> 'number') then true
      else not (
        (b.box ->> 0)::double precision between -180 and 180 and (b.box ->> 2)::double precision between -180 and 180
        and (b.box ->> 1)::double precision between -90 and 90 and (b.box ->> 3)::double precision between -90 and 90
        and (b.box ->> 2)::double precision > (b.box ->> 0)::double precision
        and (b.box ->> 3)::double precision > (b.box ->> 1)::double precision
        and (b.box ->> 2)::double precision - (b.box ->> 0)::double precision <= 0.1
        and (b.box ->> 3)::double precision - (b.box ->> 1)::double precision <= 0.1)
    end
  ) then
    raise exception 'a hunt tile is not a valid map box' using errcode = '22023';
  end if;
  insert into public.hunts (name, area, area_km2, min_score, tiles_total)
  values (p_name, p_area, p_area_km2, p_min_score, jsonb_array_length(p_tiles)) returning * into h;
  insert into public.hunt_tiles (hunt_id, idx, bbox, core)
  select h.id, (t ->> 'idx')::integer, t -> 'bbox', t -> 'core' from jsonb_array_elements(p_tiles) t;
  return h;
end $$;
revoke all on function public.hunt_create(text, jsonb, real, jsonb, integer) from public, anon;
grant execute on function public.hunt_create(text, jsonb, real, jsonb, integer) to authenticated;

-- Claim queued tiles. A signed-in caller gets only their own; the worker secret gets anyone's.
-- Tiles left running by a worker that died (10 minutes) go back in the queue first, up to
-- 3 tries: a tile that stops its worker every time never reaches hunt_submit, so its tries
-- are counted here and it is failed for good instead of being queued for ever.
create or replace function public.hunt_claim(p_limit integer default 1, p_worker_secret text default null)
returns table (id uuid, hunt_id uuid, bbox jsonb, core jsonb, min_score integer)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_worker boolean := v_uid is null and public.hunt_worker_ok(p_worker_secret);
begin
  if v_uid is null and not v_worker then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  with dead as (
    update public.hunt_tiles t set status = 'failed', locked_at = null, finished_at = now(),
      error = coalesce(t.error, 'the scan stopped without an answer 3 times')
    where t.status = 'running' and t.locked_at < now() - interval '10 minutes' and t.attempts >= 3 and (v_worker or t.owner = v_uid)
    returning t.hunt_id
  ), lost as (
    select d.hunt_id, count(*)::integer as n from dead d group by d.hunt_id
  )
  update public.hunts h set
    tiles_failed = h.tiles_failed + lost.n,
    status = case when h.tiles_done + h.tiles_failed + lost.n >= h.tiles_total then 'done' else h.status end
  from lost where h.id = lost.hunt_id;
  update public.hunt_tiles t set status = 'queued', locked_at = null
  where t.status = 'running' and t.locked_at < now() - interval '10 minutes' and t.attempts < 3 and (v_worker or t.owner = v_uid);
  return query
  with picked as (
    select t.id from public.hunt_tiles t join public.hunts h on h.id = t.hunt_id
    where t.status = 'queued' and h.status in ('queued', 'running') and (v_worker or t.owner = v_uid)
    order by h.created_at, t.idx
    limit greatest(1, least(coalesce(p_limit, 1), 10))
    for update of t skip locked
  )
  update public.hunt_tiles t set status = 'running', locked_at = now(), attempts = t.attempts + 1
  from picked, public.hunts h
  where t.id = picked.id and h.id = t.hunt_id
  returning t.id, t.hunt_id, t.bbox, t.core, h.min_score;
end $$;
revoke all on function public.hunt_claim(integer, text) from public;
grant execute on function public.hunt_claim(integer, text) to anon, authenticated;

-- Finish a claimed tile: store its candidates, or put it back in the queue after an error
-- (failed for good after 3 tries). 'no-tiles' means no 1 m lidar there: done, nothing found.
create or replace function public.hunt_submit(p_tile uuid, p_candidates jsonb default '[]', p_error text default null,
  p_engine text default null, p_worker_secret text default null)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_tile public.hunt_tiles;
  v_finished text;
begin
  select * into v_tile from public.hunt_tiles where id = p_tile for update;
  if not found then raise exception 'no such tile' using errcode = 'P0002'; end if;
  if not ((v_uid is not null and v_tile.owner = v_uid) or (v_uid is null and public.hunt_worker_ok(p_worker_secret))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Reclaimed and finished by another worker in the meantime: nothing to do.
  if v_tile.status <> 'running' then return; end if;

  if p_error is null or p_error = 'no-tiles' then
    delete from public.hunt_candidates where tile_id = p_tile;
    if p_error is null then
      insert into public.hunt_candidates (owner, hunt_id, tile_id, lat, lng, outline, score, height_m, diameter_m, evidence, alt, components, engine_version)
      select v_tile.owner, v_tile.hunt_id, p_tile, (c ->> 'lat')::double precision, (c ->> 'lng')::double precision, c -> 'outline',
        round((c ->> 'score')::numeric)::integer, (c ->> 'height_m')::real, (c ->> 'diameter_m')::real, c -> 'evidence', left(c ->> 'alt', 80),
        c -> 'components', left(p_engine, 20)
      from (select c from jsonb_array_elements(case when jsonb_typeof(p_candidates) = 'array' then p_candidates else '[]'::jsonb end) c limit 50) x;
    end if;
    update public.hunt_tiles set status = 'done', locked_at = null, finished_at = now(), error = left(p_error, 200) where id = p_tile;
    v_finished := case when p_error is null then 'done' else 'no_lidar' end;
  elsif v_tile.attempts >= 3 then
    update public.hunt_tiles set status = 'failed', locked_at = null, finished_at = now(), error = left(p_error, 200) where id = p_tile;
    v_finished := 'failed';
  else
    update public.hunt_tiles set status = 'queued', locked_at = null, error = left(p_error, 200) where id = p_tile;
  end if;

  update public.hunts h set
    tiles_done = h.tiles_done + coalesce(v_finished in ('done', 'no_lidar'), false)::integer,
    tiles_no_lidar = h.tiles_no_lidar + coalesce(v_finished = 'no_lidar', false)::integer,
    tiles_failed = h.tiles_failed + coalesce(v_finished = 'failed', false)::integer,
    engine_version = coalesce(left(p_engine, 20), h.engine_version),
    status = case
      when h.tiles_done + h.tiles_failed + (v_finished is not null)::integer >= h.tiles_total then 'done'
      when h.status = 'queued' then 'running'
      else h.status end
  where h.id = v_tile.hunt_id;
end $$;
revoke all on function public.hunt_submit(uuid, jsonb, text, text, text) from public;
grant execute on function public.hunt_submit(uuid, jsonb, text, text, text) to anon, authenticated;
