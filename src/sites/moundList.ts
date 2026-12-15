// The Mounds section's list on a park page: one row per mound pin, each opening its 3D view.
import { EXACT_M, engineShort, type KnownSite } from '../data/knownSites';
import { el, tapTarget } from '../ui/dom';

/** Rows shown before the list folds behind "Show all". */
export const FOLD_AT = 12;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function meta(m: KnownSite): string {
  const parts = [cap(m.kind)];
  if (m.size_m != null && m.size_m > 0) parts.push(`${Math.round(m.size_m)} m`);
  const e = engineShort(m);
  if (e) parts.push(e);
  return parts.join(' · ');
}

function row(m: KnownSite, onOpen: (m: KnownSite) => void): HTMLLIElement {
  const name = m.name || 'Known site';
  const text = el('span', { className: 'mound-text' }, el('span', { className: 'mound-name', text: name }), el('span', { className: 'mono hint mound-meta', text: meta(m) }));
  if (m.precision_m > EXACT_M) return el('li', {}, el('div', { className: 'mound-row coarse' }, text));
  const b = tapTarget(el('button', { className: 'mound-row', attrs: { type: 'button', 'aria-label': `${name}, open in 3D` } }, text, el('span', { className: 'cap mound-go', text: '3D' })));
  b.addEventListener('click', () => onOpen(m));
  return el('li', {}, b);
}

/** The mounds in the order given; past FOLD_AT the rest wait behind a "Show all" button. */
export function moundList(mounds: KnownSite[], onOpen: (m: KnownSite) => void): HTMLElement {
  const ol = el('ol', { className: 'mound-rows' }, ...mounds.slice(0, FOLD_AT).map((m) => row(m, onOpen)));
  const box = el('div', { className: 'mound-list' }, ol);
  if (mounds.length > FOLD_AT) {
    const more = tapTarget(el('button', { className: 'outline cap', text: `Show all ${mounds.length}`, attrs: { type: 'button' } }));
    more.addEventListener('click', () => {
      const rest = mounds.slice(FOLD_AT).map((m) => row(m, onOpen));
      ol.append(...rest);
      more.remove();
      rest[0].querySelector<HTMLElement>('button.mound-row')?.focus();
    });
    box.append(more);
  }
  return box;
}
