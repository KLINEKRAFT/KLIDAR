import type { SiteMedia } from './types';
import { el, keepTabInside, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';

const BASE = '/';
export const mediaSrc = (m: SiteMedia) => `${BASE}${m.path}`;

/** "Author · Licence" with links to the source page and licence. */
export function credit(m: SiteMedia): HTMLElement {
  const lic = m.license_url
    ? el('a', { text: m.license, attrs: { href: m.license_url, target: '_blank', rel: 'noopener noreferrer' } })
    : el('span', { text: m.license });
  return el('span', { className: 'mono credit' },
    `${m.author} · `, lic, ' · ',
    el('a', { text: 'Source', attrs: { href: m.source_url, target: '_blank', rel: 'noopener noreferrer' } }));
}

/** Full-screen image viewer: arrows or swipe-free buttons, Escape closes, focus returns. */
export function openLightbox(items: SiteMedia[], start: number, returnTo?: HTMLElement): void {
  let i = start;
  const img = el('img', { attrs: { decoding: 'async' } });
  const cap = el('p', { className: 'lb-cap' });
  const count = el('span', { className: 'mono cap lb-count' });
  const kind = el('span', { className: 'cap lb-kind' });
  const who = el('div', { className: 'lb-credit' });
  const prev = tapTarget(el('button', { className: 'outline cap', text: 'Previous', attrs: { 'aria-label': 'Previous image' } }));
  const next = tapTarget(el('button', { className: 'outline cap', text: 'Next', attrs: { 'aria-label': 'Next image' } }));
  const close = tapTarget(el('button', { className: 'lb-close', attrs: { 'aria-label': 'Close image viewer' } }, icon('x')));
  const box = el('div', { className: 'lightbox', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Image viewer', tabindex: '-1' } },
    el('div', { className: 'lb-top' }, count, close),
    el('figure', { className: 'lb-fig' }, img, el('figcaption', {}, kind, cap, who)),
    el('div', { className: 'lb-nav' }, prev, next));
  const show = () => {
    const m = items[i];
    img.src = mediaSrc(m); img.alt = m.alt;
    if (m.width && m.height) { img.width = m.width; img.height = m.height; }
    cap.textContent = m.caption;
    kind.textContent = m.displayKind;
    count.textContent = `${i + 1} of ${items.length}`;
    who.replaceChildren(credit(m));
    prev.toggleAttribute('disabled', items.length < 2);
    next.toggleAttribute('disabled', items.length < 2);
  };
  const go = (d: number) => { i = (i + d + items.length) % items.length; show(); };
  const shut = () => { release(); document.removeEventListener('keydown', onKey, true); box.remove(); returnTo?.focus(); };
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  close.addEventListener('click', shut);
  // On the document, so the keys work wherever focus is while the viewer is open.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Escape') { e.stopPropagation(); shut(); }
  };
  document.addEventListener('keydown', onKey, true);
  show();
  document.body.append(box);
  const release = keepTabInside(box);
  box.focus();
}
