import { describe, expect, it } from 'vitest';
import { alternativesFor, classFor, criteriaFor, klssIndex } from '../../mcp/klss.js';
import type { ScoreComponents } from '../../src/scan/score.js';

const parts = (o: Partial<ScoreComponents> = {}): ScoreComponents => ({ persistence: 1, match: 0.8, roundness: 0.8, height: 1, penalties: [], ...o });

describe('klssIndex', () => {
  const k = klssIndex(
    [{ id: 'c', created: '2026-03-02T00:00:00Z' }, { id: 'a', created: '2025-12-31T23:00:00Z' }, { id: 'b', created: '2026-01-05T00:00:00Z' }],
    [{ id: 's1', created: '2026-02-01T00:00:00Z' }],
  );

  it('numbers scans by the order they were made within their year', () => {
    expect(k.scan('a')).toBe('KLS-2025-0001');
    expect(k.scan('b')).toBe('KLS-2026-0001');
    expect(k.scan('c')).toBe('KLS-2026-0002');
  });

  it('numbers surveys on their own, three digits', () => {
    expect(k.survey('s1')).toBe('KLS-2026-001');
  });

  it('gives a pick its year, scan number and rank', () => {
    expect(k.pick('c', 7)).toBe('KLA-26-0002-07');
    expect(k.pick('c', 123)).toBe('KLA-26-0002-123');
  });

  it('gives nothing for an unknown scan', () => {
    expect(k.scan('zz')).toBe('');
    expect(k.pick('zz', 1)).toBe('');
  });

  it('keeps a number when a later scan is added', () => {
    const later = klssIndex([{ id: 'b', created: '2026-01-05T00:00:00Z' }, { id: 'd', created: '2026-06-01T00:00:00Z' }]);
    expect(later.scan('b')).toBe('KLS-2026-0001');
    expect(later.scan('d')).toBe('KLS-2026-0002');
  });
});

describe('criteria and class', () => {
  it('passes every criterion for a clean full-height rise', () => {
    const c = criteriaFor(parts(), 1.4);
    expect(c.map((x) => x.code)).toEqual(['R1', 'S3', 'M1', 'C1', 'X1']);
    expect(c.every((x) => x.pass)).toBe(true);
    expect(c[0].measured).toBe('1.4 m');
    expect(classFor(85, c)).toBe('A');
    expect(classFor(75, c)).toBe('B');
  });

  it('fails a criterion and drops a class', () => {
    const c = criteriaFor(parts({ persistence: 2 / 3, penalties: [{ label: 'Pond dam', weight: 0.1 }] }), 1.2);
    expect(c.find((x) => x.code === 'S3')?.measured).toBe('2 of 3');
    expect(c.filter((x) => !x.pass).map((x) => x.code)).toEqual(['S3', 'X1']);
    expect(classFor(85, c)).toBe('C');
    expect(classFor(30, c)).toBe('D');
  });

  it('classes a large rise by its score alone', () => {
    expect(criteriaFor(undefined, 3)).toEqual([]);
    expect(classFor(70, [])).toBe('B');
    expect(classFor(20, [])).toBe('D');
  });
});

describe('alternativesFor', () => {
  it('lists flags heaviest first, once each', () => {
    const a = alternativesFor(parts({ penalties: [{ label: 'Pond dam', weight: 0.05 }, { label: 'Tree throw', weight: 0.2 }, { label: 'Pond dam', weight: 0.05 }] }), 'Tree throw');
    expect(a).toEqual([{ code: 'A1', label: 'Tree throw', weight: 'FLAGGED · -20' }, { code: 'A2', label: 'Pond dam', weight: 'FLAGGED · -5' }]);
  });

  it('falls back to the engine look-alike, and to nothing when it is unknown', () => {
    expect(alternativesFor(parts(), 'Terrace or berm')).toEqual([{ code: 'A1', label: 'Terrace or berm', weight: 'NAMED BY THE ENGINE' }]);
    expect(alternativesFor(parts(), 'Unknown')).toEqual([]);
  });
});

describe('kinds', () => {
  it('a platform is form PL and is measured on its flat top and solid footprint', async () => {
    const { formFor } = await import('../../mcp/klss.js');
    expect(formFor()).toBe('MD');
    expect(formFor('mound')).toBe('MD');
    expect(formFor('large')).toBe('MD');
    expect(formFor('platform')).toBe('PL');
    expect(formFor('ring')).toBe('RG');
    expect(formFor('ridge')).toBe('LN');
    const c = criteriaFor(parts(), 1.8, 'platform');
    expect(c.map((x) => x.code)).toEqual(['R1', 'S3', 'M1', 'C1', 'X1']);
    expect(c.find((x) => x.code === 'M1')?.label).toBe('Flat-top match');
    expect(c.find((x) => x.code === 'C1')?.label).toBe('Solid footprint');
    expect(criteriaFor(parts(), 1.8).find((x) => x.code === 'M1')?.label).toBe('Dome match');
  });
});
