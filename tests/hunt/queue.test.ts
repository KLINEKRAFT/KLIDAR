import { toQueueCandidates } from '../../src/hunt/queue';
import { mkHc } from './fakeHunts';


test('queue rows become ranked candidates H-01, H-02 for the usual card', () => {
  const out = toQueueCandidates([mkHc(), mkHc({ id: 'hc2', score: 64, lat: 35.4, alt: null, evidence: null, outline: null, height_m: null, diameter_m: null })], []);
  expect(out.map((c) => c.id)).toEqual(['H-01', 'H-02']);
  expect(out[0]).toMatchObject({ score: 81, title: 'Possible mound', riseM: 1.4, diameterM: 22, alt: 'Unknown', recorded: false, lat: 35.31, lng: -94.57 });
  expect(out[1]).toMatchObject({ riseM: 0, diameterM: 0, alt: 'Unknown', evidence: [], outline: [] });
  expect(out[0].components).toBeUndefined();
});

test('a candidate on a known site is marked recorded on the phone', () => {
  const out = toQueueCandidates([mkHc(), mkHc({ id: 'far', lat: 35.5 })], [{ id: 'k', lat: 35.3101, lng: -94.5701, radiusM: 20 }]);
  expect(out[0].recorded).toBe(true);
  expect(out[1].recorded).toBe(false);
});
