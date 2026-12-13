import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { listItem } from '../../src/ui/dom';
import { scramble } from '../../src/ui/scramble';
import { mountSearchBar } from '../../src/ui/searchBar';
import { addRecent } from '../../src/ui/recent';
import { mountRail } from '../../src/ui/rail';
import { createStore, initialState } from '../../src/state/store';

// KL-049
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });

test('no button is given the listitem role, which would take away its button role', () => {
  const bad = walk('src').filter((f) => /el\('button'[^\n]*role: 'listitem'/.test(readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});

test('listItem wraps a control in a list item and leaves the control as it is', () => {
  const b = document.createElement('button');
  const li = listItem(b);
  expect(li.getAttribute('role')).toBe('listitem');
  expect(li.firstElementChild).toBe(b);
  expect(b.hasAttribute('role')).toBe(false);
});

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const searchWithRecent = () => {
  const s = mem();
  addRecent({ label: 'Spiro Mounds', lat: 35.31, lng: -94.57 }, s);
  const root = document.createElement('div');
  const go: unknown[] = [];
  mountSearchBar(root, createStore(initialState()), (p) => go.push(p), { storage: s });
  root.querySelector('input')!.dispatchEvent(new Event('focus'));
  const row = root.querySelector<HTMLButtonElement>('.recent button')!;
  return { go, row };
};

test('a search result can be chosen from the keyboard', () => {
  const { go, row } = searchWithRecent();
  expect(row).not.toBeNull();
  // Enter or Space on a focused button arrives as a click with detail 0 and no mousedown.
  row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
  expect(go).toHaveLength(1);
});

test('a tap on a search result still goes there once, not twice', () => {
  const { go, row } = searchWithRecent();
  row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(go).toHaveLength(1);
});

test('while text is decoding, a screen reader gets the final words and none of the noise', async () => {
  vi.useFakeTimers();
  try {
    const el = document.createElement('span');
    const done = scramble(el, 'FETCHING ELEVATION', { duration: 600, rng: () => 0.5 });
    vi.advanceTimersByTime(200);
    const heard = [...el.childNodes].filter((n) => !(n instanceof HTMLElement && n.getAttribute('aria-hidden') === 'true')).map((n) => n.textContent).join('');
    expect(heard).toBe('FETCHING ELEVATION');
    expect(el.querySelector('[aria-hidden="true"]')!.textContent).not.toBe('FETCHING ELEVATION');
    vi.advanceTimersByTime(1000);
    await done;
    expect(el.textContent).toBe('FETCHING ELEVATION');
    expect(el.children).toHaveLength(0);
  } finally { vi.useRealTimers(); }
});

test('pages keep clear of the notch when the phone is sideways', () => {
  const css = readFileSync('src/styles/base.css', 'utf8');
  for (const sel of ['.page-head', '.page-body']) {
    const r = new RegExp(`\\n\\${sel} \\{([^}]*)\\}`).exec(css)![1];
    expect(r).toContain('var(--safe-left)');
    expect(r).toContain('var(--safe-right)');
  }
});

test('a chip is named by the words on it, so voice control can find it', () => {
  const root = document.createElement('div');
  const store = createStore(initialState());
  mountRail(root, store);
  for (const b of root.querySelectorAll<HTMLElement>('.chips button')) {
    const shown = b.textContent!.trim().toLowerCase();
    expect(b.getAttribute('aria-label')!.toLowerCase().startsWith(shown), b.getAttribute('aria-label')!).toBe(true);
  }
});

test('page landmarks are not nested inside another landmark', () => {
  for (const f of ['src/hunt/huntsPage.ts', 'src/sites/pages.ts', 'src/notebook/notebookPage.ts', 'src/pointcloud/page.ts'])
    expect(readFileSync(f, 'utf8'), f).not.toMatch(/role: 'region'/);
});
