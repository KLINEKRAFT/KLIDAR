import { moundList, FOLD_AT } from '../../src/sites/moundList';
import type { KnownSite } from '../../src/data/knownSites';

const m = (over: Partial<KnownSite> = {}): KnownSite => ({ id: 'a', ext_id: 'US-001:a', name: 'Mound A', kind: 'platform', lat: 1.5, lng: 2.5, precision_m: 15, is_test: true, ...over });

test('a row shows name, kind, size and engine result, and opens the mound', () => {
  const opened: KnownSite[] = [];
  const site = m({ size_m: 33.6, engine_version: '0.10.1', engine_score: 67 });
  const root = moundList([site], (x) => opened.push(x));
  const row = root.querySelector<HTMLButtonElement>('button.mound-row')!;
  expect(row.getAttribute('aria-label')).toBe('Mound A, open in 3D');
  expect(row.querySelector('.mound-meta')!.textContent).toBe('Platform · 34 m · found 67');
  expect(row.querySelector('.mound-go')!.textContent).toBe('3D');
  row.click();
  expect(opened).toEqual([site]);
});

test('a bare row still lists', () => {
  const root = moundList([m({ name: '', kind: 'other' })], () => {});
  expect(root.querySelector('.mound-name')!.textContent).toBe('Known site');
  expect(root.querySelector('.mound-meta')!.textContent).toBe('Other');
});

test('a missed mound says so', () => {
  const root = moundList([m({ engine_version: '0.10.1', engine_score: null })], () => {});
  expect(root.querySelector('.mound-meta')!.textContent).toBe('Platform · missed');
});

test('a town-level row has no 3D', () => {
  const root = moundList([m({ precision_m: 5000 })], () => {});
  expect(root.querySelector('button.mound-row')).toBeNull();
  expect(root.querySelector('.mound-row.coarse')).not.toBeNull();
  expect(root.querySelector('.mound-go')).toBeNull();
});

test('a long list folds at 12 and opens in place', () => {
  expect(FOLD_AT).toBe(12);
  const many = Array.from({ length: 30 }, (_, i) => m({ id: `m${i}`, name: `Mound ${i + 1}` }));
  const root = moundList(many, () => {});
  document.body.append(root);
  expect(root.querySelectorAll('li')).toHaveLength(12);
  const more = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Show all 30')!;
  more.click();
  expect(root.querySelectorAll('li')).toHaveLength(30);
  expect([...root.querySelectorAll('button')].some((b) => b.textContent === 'Show all 30')).toBe(false);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Mound 13, open in 3D');
  root.remove();
});

test('exactly 12 rows show no fold button', () => {
  const root = moundList(Array.from({ length: 12 }, (_, i) => m({ id: `m${i}` })), () => {});
  expect(root.querySelectorAll('li')).toHaveLength(12);
  expect([...root.querySelectorAll('button')].some((b) => b.textContent?.startsWith('Show all'))).toBe(false);
});
