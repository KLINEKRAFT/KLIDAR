import { buildRegistry, RAW } from '../../src/sites/registry';
import { filterSites, facets } from '../../src/sites/filters';

const sites = buildRegistry(RAW).sites;
const ids = (q: Parameters<typeof filterSites>[1]) => filterSites(sites, q).map((s) => s.id);

test('search matches names, aliases, localities and classifications', () => {
  expect(ids({ text: 'spiro' })).toEqual(['US-001']);
  expect(ids({ text: 'toltec' })).toEqual(['US-002']);
  expect(ids({ text: 'chillicothe' })).toEqual(['US-010', 'US-011']);
  expect(ids({ text: 'effigy' })).toEqual(expect.arrayContaining(['US-012', 'US-019']));
});

test('state, cultural period and classification filters combine', () => {
  expect(ids({ state: 'OH' })).toEqual(['US-009', 'US-010', 'US-011', 'US-012']);
  expect(ids({ period: 'Hopewell' })).toEqual(['US-009', 'US-010', 'US-011']);
  expect(ids({ state: 'GA', period: 'Mississippian' })).toEqual(['US-007', 'US-008']);
  expect(ids({ classification: 'Effigy earthworks' })).toEqual(['US-012', 'US-019']);
  expect(ids({ state: 'OK', text: 'cahokia' })).toEqual([]);
});

test('facets list only values present in the data', () => {
  const f = facets(sites);
  expect(f.states).toEqual(['AL', 'AR', 'GA', 'IA', 'IL', 'IN', 'KY', 'LA', 'MS', 'OH', 'OK', 'TN', 'WI']);
  expect(f.periods).toEqual(expect.arrayContaining(['Mississippian', 'Hopewell', 'Woodland', 'Late Archaic']));
  expect(f.classifications.length).toBeGreaterThan(2);
});
