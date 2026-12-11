import type { AppState, Store } from '../state/store';
import { el } from './dom';
import { legalRules } from './legal';
import { mountSheet } from './sheet';

/** Laws and reporting, from Settings. */
export function mountLawsSheet(root: HTMLElement, store: Store<AppState>): void {
  mountSheet(root, store, 'laws', (body) => {
    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Laws and reporting' })),
      el('p', { className: 'hint', text: 'Candidates are possibilities, not confirmed sites. These laws apply in Oklahoma whatever a scan shows.' }),
      legalRules());
    return () => {};
  });
}
