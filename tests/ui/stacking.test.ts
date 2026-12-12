import { readFileSync } from 'node:fs';

// Sheets and toasts must draw above full-screen pages (KL-001): a find opened from the
// Notebook page was being drawn underneath it.
const css = readFileSync('src/styles/base.css', 'utf8');
const z = (selector: string): number => {
  const rule = new RegExp(`(^|\\n)${selector.replace('.', '\\.')} \\{([^}]*)\\}`).exec(css);
  if (!rule) throw new Error(`no rule for ${selector}`);
  const m = /z-index:\s*(\d+)/.exec(rule[2]);
  return m ? Number(m[1]) : 0;
};

test('a sheet and its backdrop sit above a page', () => {
  expect(z('.backdrop')).toBeGreaterThan(z('.page'));
  expect(z('.sheet')).toBeGreaterThan(z('.backdrop'));
});

test('a toast sits above a sheet', () => {
  expect(z('.toast')).toBeGreaterThan(z('.sheet'));
});

test('first launch, the start screen and the lightbox still sit above sheets', () => {
  expect(z('.first-launch')).toBeGreaterThan(z('.sheet'));
  expect(z('.boot')).toBeGreaterThan(z('.toast'));
  expect(z('.lightbox')).toBeGreaterThan(z('.toast'));
});
