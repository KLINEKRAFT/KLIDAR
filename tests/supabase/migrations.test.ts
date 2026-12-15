import { readFileSync, readdirSync } from 'node:fs';

// Hard rule 6: every migration is safe to re-run. Re-running an older file must not put
// back an older version of a function that a later file fixed (KL-011).
const dir = 'supabase/migrations';
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const sql = (f: string) => readFileSync(`${dir}/${f}`, 'utf8');

test.each(files)('%s: every function it defines pins search_path', (f) => {
  const defs = sql(f).match(/create or replace function[\s\S]*?(?:\$\$|\$fn\$)/g) ?? [];
  for (const d of defs) expect(d, d.slice(0, 80)).toMatch(/set search_path = ''/);
});

test('the notebook file no longer redefines next_find_seq with the number-reusing version', () => {
  const s = sql('20261211_notebook.sql');
  const unguarded = /^create or replace function public\.next_find_seq/m.test(s);
  expect(unguarded).toBe(false);
});

test('the touch functions are the same in every file that defines them', () => {
  const body = (s: string, name: string) => new RegExp(`create or replace function public\\.${name}\\(\\)[\\s\\S]*?end \\$\\$;`).exec(s)?.[0].replace(/\s+/g, ' ');
  expect(body(sql('20261211_notebook.sql'), 'finds_touch')).toBe(body(sql('20261212_find_counter_and_search_path.sql'), 'finds_touch'));
  expect(body(sql('20261211_known_sites.sql'), 'known_sites_touch')).toBe(body(sql('20261212_find_counter_and_search_path.sql'), 'known_sites_touch'));
});

// KL-034. The behaviour itself was run against a local PostgreSQL (see audit/FIX-LOG.md);
// these keep the guards from being dropped from the file.
test('a hunt tile whose worker keeps dying is failed after 3 tries instead of re-queued for ever', () => {
  const claim = /create or replace function public\.hunt_claim[\s\S]*?end \$\$;/.exec(sql('20261213_hunts.sql'))![0];
  expect(claim).toMatch(/set status = 'failed'[\s\S]*t\.attempts >= 3/);
  expect(claim).toMatch(/set status = 'queued'[\s\S]*t\.attempts < 3/);
  expect(claim).toMatch(/tiles_failed = h\.tiles_failed \+ lost\.n/);
});

test('hunt_create limits the number of tiles and checks every tile box on the server', () => {
  const create = /create or replace function public\.hunt_create[\s\S]*?end \$\$;/.exec(sql('20261213_hunts.sql'))![0];
  expect(create).toMatch(/jsonb_array_length\(p_tiles\) > 2000/);
  expect(create).toMatch(/not a valid map box/);
});

// KL-048
test('the snapshot bucket takes JPEG only, up to 8 MB, and stays private', () => {
  const s = sql('20261214_snapshot_bucket_limits.sql');
  expect(s).toMatch(/update storage\.buckets[\s\S]*file_size_limit = 8388608[\s\S]*allowed_mime_types = array\['image\/jpeg'\][\s\S]*where id = 'find-snapshots'/);
  expect(s).not.toMatch(/public\s*=\s*true/);
});

test('known_sites gets the two engine columns, added only if missing and nothing dropped', () => {
  const s = sql('20261215_known_site_engine.sql');
  expect(s).toMatch(/add column if not exists engine_score/);
  expect(s).toMatch(/add column if not exists engine_version/);
  expect(s).not.toMatch(/\bdrop\b/i);
});
