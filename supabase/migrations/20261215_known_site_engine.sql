-- What the engine made of a known site: its best score, and the engine version that gave it.
-- A version with no score means the engine missed the site. Safe to re-run.
alter table public.known_sites add column if not exists engine_score real;
alter table public.known_sites add column if not exists engine_version text;
