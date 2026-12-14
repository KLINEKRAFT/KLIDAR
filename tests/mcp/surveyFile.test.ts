// @vitest-environment node
import { parseSurvey, MAX_AREAS, DEFAULT_RADIUS_M } from '../../mcp/surveyFile';

const ok = (text: string) => { const r = parseSurvey(text); if ('error' in r) throw new Error(r.error); return r.data; };
const box = { west: -94.6, south: 35.3, east: -94.58, north: 35.32 };

describe('parseSurvey', () => {
  it('reads the object layout with a name, a lowest score and the three kinds of area', () => {
    const d = ok(JSON.stringify({ name: 'Le Flore', min_score: 60, areas: [
      { name: 'Bend', lat: 35.31, lng: -94.57, radius_m: 800 },
      { name: 'Field', ...box },
      { name: 'Terrace', outline: [[-94.6, 35.3], [-94.58, 35.3], [-94.59, 35.32]] },
    ] }));
    expect(d.name).toBe('Le Flore');
    expect(d.minScore).toBe(60);
    expect(d.areas.map((a) => a.name)).toEqual(['Bend', 'Field', 'Terrace']);
    expect(d.rejected).toEqual([]);
    expect(d.tiles).toBe(d.areas.reduce((s, a) => s + a.tiles, 0));
    expect(d.areas.every((a) => a.tiles >= 1)).toBe(true);
  });

  it('turns a point and radius into a 24-point ring about twice the radius across', () => {
    const [a] = ok(JSON.stringify([{ lat: 35.31, lng: -94.57, radius_m: 1000 }])).areas;
    expect(a.ring).toHaveLength(24);
    expect((a.box.north - a.box.south) * 111000).toBeGreaterThan(1900);
    expect((a.box.north - a.box.south) * 111000).toBeLessThan(2100);
    const [b] = ok(JSON.stringify([{ lat: 35.31, lng: -94.57 }])).areas;
    expect((b.box.north - b.box.south) * 111000).toBeCloseTo(2 * DEFAULT_RADIUS_M, -2);
  });

  it('reads a bare array, names unnamed areas by position and numbers repeated names', () => {
    const d = ok(JSON.stringify([{ ...box }, { name: 'Field', ...box }, { name: 'Field', ...box }, { name: 'field', ...box }]));
    expect(d.areas.map((a) => a.name)).toEqual(['Area 1', 'Field', 'Field 2', 'field 3']);
  });

  it('reads GeoJSON polygons and points', () => {
    const d = ok(JSON.stringify({ type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { name: 'Poly' }, geometry: { type: 'Polygon', coordinates: [[[-94.6, 35.3], [-94.58, 35.3], [-94.59, 35.32], [-94.6, 35.3]]] } },
      { type: 'Feature', properties: { name: 'Pt', radius_m: 300 }, geometry: { type: 'Point', coordinates: [-94.57, 35.31] } },
      { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-94.6, 35.3], [-94.5, 35.3]] } },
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
      { name: 'Swapped', lat: -94.57, lng: 35.31 },
      { name: 'Huge', west: -96, south: 34, east: -94, north: 36 },
      { name: 'Line', outline: [[-94.6, 35.3], [-94.58, 35.3]] },
      { name: 'Tiny', lat: 35, lng: -94, radius_m: 5 },
      { name: 'Backwards', west: -94.5, south: 35.3, east: -94.6, north: 35.32 },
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
