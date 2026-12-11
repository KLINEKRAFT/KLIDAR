import { parsePlss, plssIds, findPlss, ringCentre } from '../../src/geo/plss';

describe('parsePlss', () => {
  it.each([
    ['S12 T19N R12E', { sec: 12, twp: 19, twpDir: 'N', rng: 12, rngDir: 'E', meridian: 'indian' }],
    ['sec 12 t19n r12e', { sec: 12, twp: 19, twpDir: 'N', rng: 12, rngDir: 'E', meridian: 'indian' }],
    ['12-19N-12E', { sec: 12, twp: 19, twpDir: 'N', rng: 12, rngDir: 'E', meridian: 'indian' }],
    ['T19N R12E', { twp: 19, twpDir: 'N', rng: 12, rngDir: 'E', meridian: 'indian' }],
    ['19N 12E', { twp: 19, twpDir: 'N', rng: 12, rngDir: 'E', meridian: 'indian' }],
    ['S3 T5N R18ECM', { sec: 3, twp: 5, twpDir: 'N', rng: 18, rngDir: 'E', meridian: 'cimarron' }],
    ['S3 T5N R18E Cimarron', { sec: 3, twp: 5, twpDir: 'N', rng: 18, rngDir: 'E', meridian: 'cimarron' }],
  ])('%s', (text, want) => expect(parsePlss(text)).toEqual(want));

  it.each(['36.1, -95.9', 'Tulsa', 'S40 T19N R12E', 'T0N R12E', '', 'S12 T19N'])('rejects %s', (text) => expect(parsePlss(text)).toBeNull());
});

it('builds BLM identifiers for the Indian and Cimarron meridians', () => {
  expect(plssIds({ sec: 12, twp: 19, twpDir: 'N', rng: 12, rngDir: 'E', meridian: 'indian' })).toEqual({ plssid: 'OK170190N0120E0', frstdivid: 'OK170190N0120E0SN120' });
  expect(plssIds({ twp: 5, twpDir: 'N', rng: 18, rngDir: 'E', meridian: 'cimarron' }).plssid).toBe('OK110050N0180E0');
});

it('ringCentre is the middle of the bounding box', () => {
  expect(ringCentre([[[-96, 36], [-95.98, 36], [-95.98, 36.02], [-96, 36.02]]])).toEqual({ lng: -95.99, lat: 36.01 });
});

describe('findPlss', () => {
  const ok = (rings: number[][][]) => vi.fn(async () => new Response(JSON.stringify({ features: [{ geometry: { rings } }] })));
  it('asks for the section and returns its centre and a label', async () => {
    const f = ok([[[-96, 36], [-95.98, 36], [-95.98, 36.02], [-96, 36.02]]]);
    const r = await findPlss(parsePlss('S12 T19N R12E')!, f as never);
    expect(r).toEqual({ data: { lat: 36.01, lng: -95.99, label: 'S12 T19N R12E' } });
    const url = String((f.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('gis.blm.gov');
    expect(url).toContain('MapServer/2/query');
    expect(decodeURIComponent(url)).toContain("FRSTDIVID='OK170190N0120E0SN120'");
  });
  it('a township without a section uses the township layer', async () => {
    const f = ok([[[-96, 36], [-95.9, 36], [-95.9, 36.1], [-96, 36.1]]]);
    await findPlss(parsePlss('T19N R12E')!, f as never);
    expect(String((f.mock.calls[0] as unknown[])[0])).toContain('MapServer/1/query');
  });
  it('no match and network failure come back as errors, never throws', async () => {
    expect(await findPlss(parsePlss('S12 T19N R12E')!, vi.fn(async () => new Response('{"features":[]}')) as never)).toEqual({ error: 'not-found' });
    expect(await findPlss(parsePlss('S12 T19N R12E')!, vi.fn(async () => { throw new Error('x'); }) as never)).toEqual({ error: 'offline' });
  });
});
