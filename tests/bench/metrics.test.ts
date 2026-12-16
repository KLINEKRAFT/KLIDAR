// @vitest-environment node
import { backgroundByKind, matchLabels, summarize, type AreaResult } from '../../bench/metrics';

const label = (name: string, x: number, y: number, radiusM = 10) => ({ name, x, y, radiusM });
const cand = (x: number, y: number, score: number) => ({ x, y, score });

describe('matchLabels', () => {
  it('gives each label its best candidate within reach, and lists the rest as unlabelled', () => {
    const r = matchLabels([label('A', 100, 100), label('B', 500, 500)], [cand(104, 100, 70), cand(108, 100, 90), cand(300, 300, 80)]);
    expect(r.labels).toEqual([{ name: 'A', caught: true, score: 90, rank: 1 }, { name: 'B', caught: false, score: 0, rank: null }]);
    expect(r.unlabelled.map((c) => c.score)).toEqual([80]);
  });

  it('reaches at least 15 m, and as far as the label radius when that is larger', () => {
    expect(matchLabels([label('small', 0, 0, 5)], [cand(14, 0, 60)]).labels[0].caught).toBe(true);
    expect(matchLabels([label('small', 0, 0, 5)], [cand(16, 0, 60)]).labels[0].caught).toBe(false);
    expect(matchLabels([label('big', 0, 0, 40)], [cand(39, 0, 60)]).labels[0].caught).toBe(true);
  });

  it('ranks by score among all candidates in the area', () => {
    const r = matchLabels([label('A', 0, 0)], [cand(200, 0, 95), cand(300, 0, 85), cand(1, 0, 80)]);
    expect(r.labels[0].rank).toBe(3);
  });
});

describe('summarize', () => {
  const areas: AreaResult[] = [
    { id: 'park', kind: 'sites', km2: 1, labels: [{ name: 'A', caught: true, score: 90, rank: 1 }, { name: 'B', caught: true, score: 62, rank: 4 }, { name: 'C', caught: false, score: 0, rank: null }], unlabelled: [70, 55] },
    { id: 'field', kind: 'background', km2: 2, labels: [], unlabelled: [95, 85, 65, 55] },
  ];

  it('counts labelled mounds kept at each score, and background possibilities per km2', () => {
    const s = summarize(areas, [50, 60, 80]);
    expect(s.labels).toBe(3);
    expect(s.rows).toEqual([
      { score: 50, kept: 2, recall: 2 / 3, backgroundPerKm2: 2 },
      { score: 60, kept: 2, recall: 2 / 3, backgroundPerKm2: 1.5 },
      { score: 80, kept: 1, recall: 1 / 3, backgroundPerKm2: 1 },
    ]);
  });

  it('gives the chance a labelled mound outscores a background possibility, a miss counting as zero', () => {
    // A (90) beats 3 of 4, B (62) beats 1 of 4, C (missed) beats none: 4 of 12.
    expect(summarize(areas, [50]).separation).toBeCloseTo(4 / 12);
  });

  it('has no separation figure without both sides', () => {
    expect(summarize([areas[0]], [50]).separation).toBeNull();
  });
});

describe('backgroundByKind', () => {
  it('counts background possibilities per km2 by kind at the cut', () => {
    const areas = [
      { kind: 'background', km2: 1, candidates: [{ score: 60, kind: 'ring' }, { score: 40, kind: 'group' }] },
      { kind: 'background', km2: 3, candidates: [{ score: 60, kind: 'ring' }] },
      { kind: 'sites', km2: 2, candidates: [{ score: 90, kind: 'ring' }] },
    ];
    expect(backgroundByKind(areas)).toEqual({ ring: 0.5 });
  });
  it('counts a saved candidate with no kind as a mound', () => {
    expect(backgroundByKind([{ kind: 'background', km2: 2, candidates: [{ score: 70 }] }])).toEqual({ mound: 0.5 });
  });
});
