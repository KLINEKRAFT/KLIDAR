import type { AppState, Store } from '../state/store';
import { el, tapTarget } from '../ui/dom';
import { OAS_PHONE, OAS_TEL } from '../ui/legal';
import { mountSheet } from '../ui/sheet';
import { FIELD_NOTICE_KEY, startGps } from './gps';
import { safeLocal } from '../state/storage';

/** Shown the first time My location is tapped: the ground rules for using the app outdoors. */
export function mountFieldSheet(root: HTMLElement, store: Store<AppState>): void {
  mountSheet(root, store, 'field', (body) => {
    const on = tapTarget(el('button', { className: 'accent cap', text: 'Turn on location' }));
    on.addEventListener('click', () => {
      safeLocal().setItem(FIELD_NOTICE_KEY, '1');
      void startGps(store);
      store.set({ sheet: 'none' });
    });
    const no = tapTarget(el('button', { className: 'outline cap', text: 'Not now' }));
    no.addEventListener('click', () => store.set({ sheet: 'none' }));
    const rule = (t: string) => el('p', { className: 'rule', text: t });
    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Before you use location' })),
      el('p', { className: 'hint', text: 'My location shows where you are on the map and how far a saved find is in a straight line. Every candidate and find is a possibility, not a confirmed site.' }),
      el('div', { className: 'laws' },
        rule('This is not an invitation to visit. Many candidates sit on private land: go nowhere without the landowner\'s permission.'),
        rule('Never dig, probe or collect. If you see bones or artifacts, leave them exactly where they are.'),
        rule('Oklahoma\'s Burial Desecration Law (21 O.S. 1168), the Antiquities Law (53 O.S. 361) and ARPA apply wherever you are.'),
        el('p', { className: 'rule' }, 'To report a possible site, call the Oklahoma Archeological Survey at ', el('a', { className: 'mono', attrs: { href: OAS_TEL }, text: OAS_PHONE }), '.'),
        rule('Your position stays on this phone. KLIDAR never saves it or sends it anywhere.'),
      ),
      el('div', { className: 'acct-row' }, on, no),
    );
    return () => {};
  });
}
