import { parseRoute, routeHash } from '../../src/sites/router';

test('#/hunts opens the hunts page and back again', () => {
  expect(parseRoute('#/hunts')).toEqual({ name: 'hunts' });
  expect(routeHash({ name: 'hunts' })).toBe('#/hunts');
});

test('Settings opens the hunts page', async () => {
  const { mountSettings } = await import('../../src/ui/settings');
  const { createStore, initialState } = await import('../../src/state/store');
  const store = createStore({ ...initialState(), sheet: 'settings' as const });
  const root = document.createElement('div');
  mountSettings(root, store);
  [...root.querySelectorAll('button')].find((b) => b.textContent === 'Hunts')!.click();
  expect(store.get().page).toEqual({ name: 'hunts' });
  expect(store.get().sheet).toBe('none');
});

describe('hunts migration', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync('supabase/migrations/20261213_hunts.sql', 'utf8');
  it('turns on RLS for every new table', () => {
    for (const t of ['hunts', 'hunt_tiles', 'hunt_candidates', 'hunt_worker']) expect(sql).toContain(`alter table public.${t} enable row level security`);
  });
  it('is safe to re-run: tables if not exists, policies dropped before they are made', () => {
    expect(sql.match(/create table (?!if not exists)/g)).toBeNull();
    for (const m of sql.matchAll(/create policy "([^"]+)" on (public\.\w+)/g)) expect(sql).toContain(`drop policy if exists "${m[1]}" on ${m[2]}`);
  });
  it('checks the parent hunt owner on child inserts and updates', () => {
    expect(sql).toMatch(/"hunt_tiles_insert_own"[\s\S]*?exists \(select 1 from public\.hunts h where h\.id = hunt_id and h\.owner = \(select auth\.uid\(\)\)\)/);
    expect(sql).toMatch(/"hunt_candidates_update_own"[\s\S]*?public\.hunt_tiles t where t\.id = tile_id/);
  });
  it('keeps the worker secret table out of the API and pins search_path on every function', () => {
    expect(sql).not.toMatch(/create policy "[^"]*" on public\.hunt_worker/);
    expect(sql).toContain('revoke all on function public.hunt_worker_rotate() from public, anon, authenticated');
    const fns = [...sql.matchAll(/create or replace function (public\.\w+)\([\s\S]*?as \$\$/g)];
    expect(fns.length).toBe(6);
    for (const f of fns) expect(f[0]).toContain("set search_path = ''");
  });
});
