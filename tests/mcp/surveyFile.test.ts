// @vitest-environment node
import { parseSurvey, MAX_AREAS, DEFAULT_RADIUS_M } from '../../mcp/surveyFile';

const ok = (text: string) => { const r = parseSurvey(text); if ('error' in r) throw new Error(r.error); return r.data; };
// Made-up ground.
const box = { west: -100.06, south: 30.0, east: -100.04, north: 30.02 };

describe('parseSurvey', () => {
  it('reads the object layout with a name, a lowest score and the three kinds of area', () => {
    const d = ok(JSON.stringify({ name: 'Test survey', min_score: 60, areas: [
      { name: 'Bend', lat: 30.01, lng: -100.03, radius_m: 800 },
      { name: 'Field', ...box },
      { name: 'Terrace', outline: [[-100.06, 30.0], [-100.04, 30.0], [-100.05, 30.02]] },
    ] }));
    expect(d.name).toBe('Test survey');
    expect(d.minScore).toBe(60);
    expect(d.areas.map((a) => a.name)).toEqual(['Bend', 'Field', 'Terrace']);
    expect(d.rejected).toEqual([]);
    expect(d.tiles).toBe(d.areas.reduce((s, a) => s + a.tiles, 0));
    expect(d.areas.every((a) => a.tiles >= 1)).toBe(true);
  });

  it('turns a point and radius into a 24-point ring about twice the radius across', () => {
    const [a] = ok(JSON.stringify([{ lat: 30.01, lng: -100.03, radius_m: 1000 }])).areas;
    expect(a.ring).toHaveLength(24);
    expect((a.box.north - a.box.south) * 111000).toBeGreaterThan(1900);
    expect((a.box.north - a.box.south) * 111000).toBeLessThan(2100);
    const [b] = ok(JSON.stringify([{ lat: 30.01, lng: -100.03 }])).areas;
    expect((b.box.north - b.box.south) * 111000).toBeCloseTo(2 * DEFAULT_RADIUS_M, -2);
  });

  it('reads a bare array, names unnamed areas by position and numbers repeated names', () => {
    const d = ok(JSON.stringify([{ ...box }, { name: 'Field', ...box }, { name: 'Field', ...box }, { name: 'field', ...box }]));
    expect(d.areas.map((a) => a.name)).toEqual(['Area 1', 'Field', 'Field 2', 'field 3']);
  });

  it('reads GeoJSON polygons and points', () => {
    const d = ok(JSON.stringify({ type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { name: 'Poly' }, geometry: { type: 'Polygon', coordinates: [[[-100.06, 30.0], [-100.04, 30.0], [-100.05, 30.02], [-100.06, 30.0]]] } },
      { type: 'Feature', properties: { name: 'Pt', radius_m: 300 }, geometry: { type: 'Point', coordinates: [-100.03, 30.01] } },
      { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-100.06, 30.0], [-99.96, 30.0]] } },
    ] }));
    expect(d.areas.map((a) => a.name)).toEqual(['Poly', 'Pt']);
    // A closed outline (first point repeated) is fine.
    expect(d.areas[0].ring).toHaveLength(3);
    expect(d.rejected).toEqual([{ index: 3, name: 'Area 3', reason: expect.stringMatching(/Polygon or a Point/) }]);
  });

  it('rejects bad areas one by one, with their place in the file and a reason, and keeps the rest', () => {
    const d = ok(JSON.stringify([
      { name: 'Good', ...box },
      { name: 'Nothing' },
      { name: 'Both', ...box, lat: 35, lng: -94 },
      { name: 'Text', lat: 'x', lng: -94 },
      { name: 'Swapped', lat: -100.03, lng: 30.01 },
      { name: 'Huge', west: -96, south: 34, east: -94, north: 36 },
      { name: 'Line', outline: [[-100.06, 30.0], [-100.04, 30.0]] },
      { name: 'Tiny', lat: 35, lng: -94, radius_m: 5 },
      { name: 'Backwards', west: -99.96, south: 30.0, east: -100.06, north: 30.02 },
    ]));
    expect(d.areas.map((a) => a.name)).toEqual(['Good']);
    expect(d.rejected.map((r) => [r.index, r.name])).toEqual([[2, 'Nothing'], [3, 'Both'], [4, 'Text'], [5, 'Swapped'], [6, 'Huge'], [7, 'Line'], [8, 'Tiny'], [9, 'Backwards']]);
    expect(d.rejected[0].reason).toMatch(/needs/);
    expect(d.rejected[1].reason).toMatch(/only one/);
    expect(d.rejected[3].reason).toMatch(/outside the world/);
    expect(d.rejected[4].reason).toMatch(/3000 km2/);
    expect(d.rejected[5].reason).toMatch(/three points/);
    expect(d.rejected[6].reason).toMatch(/50 to 20000/);
    for (const r of d.rejected) expect(r.reason.length).toBeGreaterThan(10);
  });

  it('gives one clear error for a file that cannot be used at all', () => {
    expect(parseSurvey('not json')).toEqual({ error: expect.stringMatching(/not valid JSON/) });
    expect(parseSurvey('42')).toEqual({ error: expect.stringMatching(/list of areas/) });
    expect(parseSurvey('{"areas": 3}')).toEqual({ error: expect.stringMatching(/list of areas/) });
    expect(parseSurvey('[]')).toEqual({ error: expect.stringMatching(/no areas/) });
    expect(parseSurvey(JSON.stringify(Array.from({ length: MAX_AREAS + 1 }, () => box)))).toEqual({ error: expect.stringMatching(/1000 areas/) });
    // 30 areas of about 2,900 km2 each is far over 5,000 tiles.
    const big = { west: -95.5, south: 35, east: -95, north: 35.55 };
    expect(parseSurvey(JSON.stringify(Array.from({ length: 30 }, () => big)))).toEqual({ error: expect.stringMatching(/5000 tiles/) });
    expect(parseSurvey(JSON.stringify([{ name: 'x' }]))).toEqual({ error: expect.stringMatching(/None of the 1 area/) });
  });
});
