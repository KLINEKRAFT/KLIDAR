import { loadPrefs, savePrefs, PREFS_KEY, SENSITIVITY } from '../../src/state/prefs';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };

it('defaults: decimal, normal sensitivity, the retired ack flag stays false', () => {
  expect(loadPrefs(mem())).toEqual({ coordFormat: 'dec', sensitivity: 'normal', aerialOpacity: 85 });
});
it('saves and loads, ignoring junk', () => {
  const s = mem();
  savePrefs({ coordFormat: 'utm', sensitivity: 'high', aerialOpacity: 40 }, s);
  expect(loadPrefs(s)).toEqual({ coordFormat: 'utm', sensitivity: 'high', aerialOpacity: 40 });
  s.setItem(PREFS_KEY, JSON.stringify({ coordFormat: 'bogus', sensitivity: 3, aerialOpacity: 250 }));
  expect(loadPrefs(s)).toEqual({ coordFormat: 'dec', sensitivity: 'normal', aerialOpacity: 85 });
  s.setItem(PREFS_KEY, JSON.stringify({ aerialOpacity: 'x' }));
  expect(loadPrefs(s).aerialOpacity).toBe(85);
});
it('blocked storage never throws', () => {
  const bad = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => {} };
  expect(() => savePrefs({ coordFormat: 'dec', sensitivity: 'normal', aerialOpacity: 85 }, bad)).not.toThrow();
  expect(loadPrefs(bad).coordFormat).toBe('dec');
});
it('sensitivity maps to the score cutoff', () => {
  expect(SENSITIVITY).toEqual({ low: 45, normal: 30, high: 20 });
});
