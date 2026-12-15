import { existsSync } from 'node:fs';
import { buildRegistry, validateRegistry, RAW } from '../../src/sites/registry';

const reg = buildRegistry(RAW);

test('20 unique profiles, 20 map features and 20 CSV rows, all joined', () => {
  expect(reg.sites).toHaveLength(20);
  expect(new Set(reg.sites.map((s) => s.id)).size).toBe(20);
  expect(new Set(reg.sites.map((s) => s.slug)).size).toBe(20);
  expect(RAW.geojson.features).toHaveLength(20);
  expect(RAW.csvRows).toHaveLength(20);
  expect(reg.sites.every((s) => s.marker !== null)).toBe(true);
  expect(validateRegistry(RAW)).toEqual([]);
});

test('Spiro Mounds is US-001 and appears once', () => {
  const spiro = reg.byId.get('US-001')!;
  expect(spiro.name).toBe('Spiro Mounds');
  expect(spiro.slug).toBe('spiro-mounds');
  expect(reg.sites.filter((s) => /spiro/i.test(s.name))).toHaveLength(1);
});

test('every source id resolves within its own profile', () => {
  for (const s of reg.sites) {
    const ids = new Set(s.sources.map((x) => x.source_id));
    const refs = [
      ...s.overviewSourceIds,
      ...s.timeline.flatMap((t) => t.source_ids),
      ...s.lidar.map((l) => l.source_id),
      ...s.relatedResearch.flatMap((r) => r.source_ids),
    ];
    for (const r of refs) expect(ids.has(r), `${s.id} ${r}`).toBe(true);
  }
});

test('35 media candidates; every published image exists locally with approval, credit and licence', () => {
  expect(reg.sites.flatMap((s) => [...s.media, ...s.heldMedia, ...s.rejectedMedia])).toHaveLength(35);
  for (const m of reg.sites.flatMap((s) => s.media)) {
    expect(m.review.decision).toBe('approved');
    expect(existsSync(`public/${m.path}`), m.media_id).toBe(true);
    expect(m.author.length).toBeGreaterThan(0);
    expect(m.license).toMatch(/^(CC BY(-SA)? [0-9.]+|CC0|Public [Dd]omain)$/);
    if (m.license.startsWith('CC BY')) expect(m.license_url).toMatch(/^https:\/\/creativecommons\.org\//);
    expect(m.source_url).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
  }
  for (const m of reg.sites.flatMap((s) => s.heldMedia)) expect(existsSync(`public/site-media/${m.site_id}/${m.media_id}.webp`)).toBe(false);
});

test('five inherited LiDAR records join their sites; Spiro adds only the labelled preprint', () => {
  expect(RAW.lidarRows).toHaveLength(5);
  expect(reg.byId.get('US-004')!.lidar.map((l) => l.year)).toEqual([2025, 2026]);
  const spiro = reg.byId.get('US-001')!;
  expect(spiro.lidar).toHaveLength(1);
  expect(spiro.lidar[0]).toMatchObject({ year: 2024, source_id: 'US-001-S10' });
  expect(spiro.lidar[0].summary).toMatch(/preprint, not peer reviewed/i);
  expect(spiro.lidarStatus).toMatch(/No peer-reviewed/);
  expect(reg.sites.flatMap((s) => s.lidar)).toHaveLength(6);
});

test('the Woolaroc museum-model photos are removed, not held', () => {
  const spiro = reg.byId.get('US-001')!;
  expect(spiro.media.map((m) => m.media_id)).toEqual(['US-001-M01']);
  expect(spiro.heldMedia).toEqual([]);
  expect(spiro.rejectedMedia.map((m) => m.media_id)).toEqual(['US-001-M02', 'US-001-M03']);
});

test('supplementary Spiro sources resolve', () => {
  const ids = reg.byId.get('US-001')!.sources.map((s) => s.source_id);
  expect(ids).toEqual(expect.arrayContaining(['US-001-S09', 'US-001-S10']));
});

test('Spiro has the expanded timeline and its geophysics sits in related research, not LiDAR', () => {
  const spiro = reg.byId.get('US-001')!;
  expect(spiro.timeline.length).toBeGreaterThanOrEqual(10);
  const labels = spiro.timeline.map((t) => t.date_label);
  for (const d of ['c. 800 CE', '1913–1914', '1969', 'May 9, 1978', '2011']) expect(labels).toContain(d);
  expect(spiro.relatedResearch).toHaveLength(1);
  expect(spiro.relatedResearch[0]).toMatchObject({ research_id: 'US-001-R01', is_lidar: false });
});

test('coordinates stay generalized (one decimal) and no profile carries coordinates of its own', () => {
  for (const s of reg.sites) {
    const [lng, lat] = s.marker!;
    expect(Math.round(lng * 10) / 10).toBe(lng);
    expect(Math.round(lat * 10) / 10).toBe(lat);
    expect(JSON.stringify(RAW.profiles.sites.find((p) => p.site_id === s.id))).not.toMatch(/"(lat|lng|latitude|longitude|coordinates)"/);
  }
});

test('the CSV registry agrees with the GeoJSON markers', () => {
  for (const row of RAW.csvRows) {
    const s = reg.byId.get(row.site_id)!;
    expect([Number(row.longitude), Number(row.latitude)]).toEqual(s.marker);
  }
});

test('timeline events are sorted into occupation, documentation, research and preservation', () => {
  const groups = reg.byId.get('US-001')!.timelineGroups.map((g) => [g.key, g.events.length]);
  expect(groups).toEqual([['occupation', 3], ['documentation', 1], ['research', 1], ['history', 5]]);
  // Mixed-case event types in inherited records still group.
  const cahokia = reg.byId.get('US-004')!.timelineGroups.map((g) => g.key);
  expect(cahokia).toEqual(['documentation', 'history']);
});

test('a minimal profile builds with no new data shape', async () => {
  const { withMinimal } = await import('./minimalProfile');
  const raw = withMinimal();
  expect(validateRegistry(raw)).toEqual(validateRegistry(RAW));
  expect(buildRegistry(raw).byId.get('US-900')!.marker).toEqual([-98.8, 12.3]);
});
