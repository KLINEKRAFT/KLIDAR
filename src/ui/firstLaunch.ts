import type { AppState, Store } from '../state/store';
import { loadPrefs, savePrefs } from '../state/prefs';
import { el, keepTabInside, tapTarget } from './dom';
import { legalRules } from './legal';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** Screen 11: what KLIDAR does and the legal ground rules, acknowledged once before the map can be used. */
export function mountFirstLaunch(root: HTMLElement, _store: Store<AppState>, storage?: Storage | null): void {
  const prefs = loadPrefs(storage);
  if (prefs.ack) return;
  const ok = tapTarget(el('button', { className: 'accent cap first-ok', text: 'I understand' }));
  const scr = el('div', { className: 'first-launch', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'fl-title', tabindex: '-1' } },
    el('div', { className: 'first-inner' },
      el('div', { className: 'cap', text: 'Before you start' }),
      el('h1', { attrs: { id: 'fl-title' }, text: 'KLIDAR' }),
      el('p', { text: 'KLIDAR reads public 1 m bare-earth lidar and flags rises shaped like mounds and earthworks, so you can study the terrain from home and keep private notes.' }),
      el('p', { className: 'hint', text: 'Every candidate is a possibility, not a confirmed site. Most turn out to be natural or modern: pond dams, tree throws, house pads. Only a professional survey can say what a feature is.' }),
      el('div', { className: 'cap sec', text: 'The law' }),
      legalRules(),
      el('div', { className: 'first-foot' }, ok)));
  ok.addEventListener('click', () => {
    savePrefs({ ...loadPrefs(storage), ack: true }, storage);
    release();
    scr.remove();
  });
  root.append(scr);
  // The notice has to be acknowledged: Tab may not walk past it into the app behind.
  const release = keepTabInside(scr);
  queueMicrotask(() => scr.focus?.());
}
