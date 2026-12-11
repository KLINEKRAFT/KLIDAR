import { DISMISSED_KEY, dismiss, filterDismissed, loadDismissed } from '../../src/scan/dismissed';
import { CANDS } from '../ui/fakeCandidates';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

it('dismissing keeps the position so a rescan hides it again', () => {
  const s = mem();
  dismiss(CANDS[0], s);
  expect(loadDismissed(s)).toEqual([{ lat: CANDS[0].lat, lng: CANDS[0].lng, r: 13 }]);
  const near = { ...CANDS[0], id: 'C-09', lat: CANDS[0].lat + 0.00005 };
  expect(filterDismissed([near, CANDS[1]], loadDismissed(s)).map((c) => c.id)).toEqual(['C-02']);
});

it('a broken or missing store never throws and hides nothing', () => {
  const bad = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  expect(loadDismissed(bad)).toEqual([]);
  expect(() => dismiss(CANDS[0], bad)).not.toThrow();
  const junk = mem(); junk.setItem(DISMISSED_KEY, '{not json');
  expect(loadDismissed(junk)).toEqual([]);
});

it('keeps at most the last 500 positions', () => {
  const s = mem();
  for (let i = 0; i < 510; i++) dismiss({ ...CANDS[0], lat: 30 + i * 0.01 }, s);
  expect(loadDismissed(s)).toHaveLength(500);
  expect(loadDismissed(s)[0].lat).toBeCloseTo(30.1, 5);
});
