import { isWide, onWideChange } from '../../src/ui/wide';

const QUERY = '(min-width: 1100px) and (pointer: fine)';
const stub = (matches: boolean) => {
  const listeners = new Set<() => void>();
  const mq = { matches, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) };
  const win = { matchMedia: vi.fn((q: string) => (q === QUERY ? mq : { matches: false, addEventListener() {}, removeEventListener() {} })) } as unknown as Window;
  return { win, mq, listeners };
};

test('isWide is true only when the wide, mouse-driven query matches', () => {
  expect(isWide(stub(true).win)).toBe(true);
  expect(isWide(stub(false).win)).toBe(false);
});

test('a browser with no matchMedia counts as not wide', () => {
  expect(isWide({} as Window)).toBe(false);
});

test('onWideChange reports changes and can be stopped', () => {
  const s = stub(false);
  const seen: boolean[] = [];
  const off = onWideChange((w) => seen.push(w), s.win);
  s.mq.matches = true;
  s.listeners.forEach((f) => f());
  expect(seen).toEqual([true]);
  off();
  expect(s.listeners.size).toBe(0);
});

test('onWideChange is harmless with no matchMedia', () => {
  expect(() => onWideChange(() => {}, {} as Window)()).not.toThrow();
});
