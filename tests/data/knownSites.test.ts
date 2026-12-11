import { listSites, addSites, toKnownPoints, toKnownLatLng, type KnownSite } from '../../src/data/knownSites';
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
