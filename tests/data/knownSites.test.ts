import { listSites, addSites, toKnownPoints, toKnownLatLng, engineLine, parkId, boundsOf, naturalCompare, hasParkRow, parkMounds, engineShort, type KnownSite } from '../../src/data/knownSites';
import { toUtm } from '../../src/geo/utm';

const signedOut = () => {
  const from = vi.fn();
  return { client: { auth: { getSession: async () => ({ data: { session: null } }) }, from } as never, from };
};

test('signed out returns signed-out without touching the database', async () => {
  const { client, from } = signedOut();
  expect(await listSites(client)).toEqual({ error: 'signed-out' });
  expect(await addSites(client, [])).toEqual({ error: 'signed-out' });
  expect(from).not.toHaveBeenCalled();
});

test('no Supabase configured reads as offline', async () => {
  expect(await listSites(null)).toEqual({ error: 'offline' });
});

test('a network failure reads as offline', async () => {
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }) },
    from: () => ({ select: () => ({ order: async () => { throw new TypeError('Failed to fetch'); } }) }),
  } as never;
  expect(await listSites(client)).toEqual({ error: 'offline' });
});

const site = (p: Partial<KnownSite>): KnownSite => ({ id: 'a', name: 'A', kind: 'house', lat: 35.31402, lng: -94.5646, is_test: true, precision_m: 15, ...p }) as KnownSite;

test('toKnownPoints converts to the same UTM as the scan', () => {
  const [p] = toKnownPoints([site({ size_m: 30 })], 15);
  const [x, y] = toUtm(-94.5646, 35.31402, 15);
  expect(p.x).toBeCloseTo(x, 3);
  expect(p.y).toBeCloseTo(y, 3);
  expect(p.radiusM).toBe(15);
});

test('coarse sites are not used to mark candidates as recorded', () => {
  const k = toKnownLatLng([site({ id: 'fine' }), site({ id: 'coarse', precision_m: 5550 })]);
  expect(k.map((s) => s.id)).toEqual(['fine']);
});

test('engineLine reports found with a rounded score', () => {
  expect(engineLine({ engine_version: '0.8.1', engine_score: 67 })).toBe('Engine 0.8.1 · found · score 67');
  expect(engineLine({ engine_version: '0.8.1', engine_score: 66.6 })).toMatch(/score 67$/);
});

test('engineLine reads a version with no score as missed', () => {
  expect(engineLine({ engine_version: '0.8.1', engine_score: null })).toBe('Engine 0.8.1 · missed');
});

test('engineLine is null without a version', () => {
  expect(engineLine({ engine_version: null, engine_score: 67 })).toBeNull();
  expect(engineLine({})).toBeNull();
});

test('parkId finds the park part of an ext_id', () => {
  expect(parkId('US-001')).toBe('US-001');
  expect(parkId('us-001:craig')).toBe('US-001');
  expect(parkId(' US-001:mound-12 ')).toBe('US-001');
});

test('parkId rejects anything that is not a park id with an optional suffix', () => {
  for (const bad of ['US-01', 'US-001:', 'US-001:Craig Mound', 'K-7', '', null, undefined]) expect(parkId(bad as never), String(bad)).toBeNull();
});

test('boundsOf gives west, south, east, north', () => {
  expect(boundsOf([{ lat: 1, lng: 5 }, { lat: 3, lng: 2 }])).toEqual([2, 1, 5, 3]);
  expect(boundsOf([])).toBeNull();
});

test('names sort the way a person reads them', () => {
  expect(['Mound C', 'Mound B1', 'Mound 10', 'Mound B', 'Mound 2', 'mound a'].sort(naturalCompare))
    .toEqual(['Mound 2', 'Mound 10', 'mound a', 'Mound B', 'Mound B1', 'Mound C']);
});

test('hasParkRow matches the bare park row and suffixed rows, in any case', () => {
  expect(hasParkRow([{ ext_id: 'US-001' }], 'US-001')).toBe(true);
  expect(hasParkRow([{ ext_id: 'us-001:x' }], 'us-001')).toBe(true);
  expect(hasParkRow([{ ext_id: 'US-002:a' }, { ext_id: null }, { ext_id: 'K-7' }], 'US-001')).toBe(false);
});

test('parkMounds keeps only the suffixed rows of one park, sorted by name', () => {
  const row = (ext_id: string | null, name: string): KnownSite => ({ id: name, ext_id, name, kind: 'other', lat: 1, lng: 2, precision_m: 15, is_test: true });
  const out = parkMounds([row('US-001:b', 'Mound B'), row('US-001', 'Park'), row('US-002:a', 'Other'), row(null, 'Loose'), row('US-001:a', 'Mound A')], 'us-001');
  expect(out.map((s) => s.name)).toEqual(['Mound A', 'Mound B']);
});

test('engineShort', () => {
  expect(engineShort({ engine_version: '0.10.1', engine_score: 66.6 })).toBe('found 67');
  expect(engineShort({ engine_version: '0.10.1', engine_score: null })).toBe('missed');
  expect(engineShort({ engine_version: null, engine_score: 67 })).toBeNull();
  expect(engineShort({})).toBeNull();
});
