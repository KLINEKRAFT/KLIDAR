import { loadPrefs, savePrefs, PREFS_KEY, SENSITIVITY } from '../../src/state/prefs';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };

it('defaults: decimal, normal sensitivity, legal screen not yet acknowledged', () => {
  expect(loadPrefs(mem())).toEqual({ coordFormat: 'dec', sensitivity: 'normal', ack: false });
});
it('saves and loads, ignoring junk', () => {
  const s = mem();
  savePrefs({ coordFormat: 'utm', sensitivity: 'high', ack: true }, s);
  expect(loadPrefs(s)).toEqual({ coordFormat: 'utm', sensitivity: 'high', ack: true });
  s.setItem(PREFS_KEY, JSON.stringify({ coordFormat: 'bogus', sensitivity: 3, ack: 'yes' }));
  expect(loadPrefs(s)).toEqual({ coordFormat: 'dec', sensitivity: 'normal', ack: false });
});
it('blocked storage never throws', () => {
  const bad = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => {} };
  expect(loadPrefs(bad).ack).toBe(false);
  expect(() => savePrefs({ coordFormat: 'dec', sensitivity: 'normal', ack: true }, bad)).not.toThrow();
});
it('sensitivity maps to the score cutoff', () => {
  expect(SENSITIVITY).toEqual({ low: 45, normal: 30, high: 20 });
});
