import type { AppState, Store } from '../state/store';
import { THEMES, type ThemeId } from '../theme/themes';
import { applyTheme } from '../theme/apply';
import { el } from './dom';
import { mountSheet, segment } from './sheet';

export function mountSettings(root: HTMLElement, store: Store<AppState>): void {
  mountSheet(root, store, 'settings', body => {
    const tiles = (Object.keys(THEMES) as ThemeId[]).map(id => {
      const t = THEMES[id];
      const b = el('button', { className: 'theme-tile outline', attrs: { 'aria-pressed': 'false' } },
        el('span', { className: 'swatch', style: { background: `linear-gradient(90deg, ${t.bg} 60%, ${t.accent} 0)` } }),
        t.name);
      b.addEventListener('click', () => {
        applyTheme(id);
        store.set({ theme: id });
      });
      return { id, b };
    });
    const units = segment<'ft' | 'm'>([{ label: 'Feet', value: 'ft' }, { label: 'Meters', value: 'm' }], v => store.set({ units: v }));

    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Settings' })),
      el('div', { className: 'cap sec', text: 'Color scheme' }),
      el('div', { className: 'theme-grid' }, ...tiles.map(t => t.b)),
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Units' }), units.node),
      el('div', { className: 'ctx-row' }, el('span', { text: 'About' }), el('span', { className: 'mono hint', text: 'KLIDAR v0.1' })),
    );

    return s => {
      tiles.forEach(t => {
        t.b.setAttribute('aria-pressed', String(t.id === s.theme));
        t.b.classList.toggle('accent', t.id === s.theme);
        t.b.classList.toggle('outline', t.id !== s.theme);
      });
      units.set(s.units);
    };
  });
}
