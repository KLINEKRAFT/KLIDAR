import { el } from './dom';

export const OAS_PHONE = '(405) 325-7211';
export const OAS_TEL = 'tel:+14053257211';

/** The legal ground rules, shared by first launch and the Laws and reporting sheet. */
export function legalRules(): HTMLElement {
  const law = (title: string, text: string) => el('div', { className: 'law' }, el('div', { className: 'law-title', text: title }), el('p', { className: 'hint', text }));
  return el('div', { className: 'laws' },
    law('Oklahoma Burial Desecration Law (21 O.S. 1168)', 'Unmarked human burials are protected on private and state land. Disturbing one is a felony.'),
    law('Oklahoma Antiquities Law (53 O.S. 361)', 'Archaeological work on state land needs a permit from the State Archaeologist.'),
    law('ARPA (Archaeological Resources Protection Act)', 'Covers federal and tribal land. Removing or damaging archaeological resources there is a federal crime.'),
    el('p', { className: 'rule', text: 'Never dig, probe or collect at a candidate, and do not go to one to look. Many sit on private land.' }),
    el('p', { className: 'rule', text: 'Keep locations private. KLIDAR never shares them. Finds you save are kept in your own private account, and a scan only reads public elevation data for the area on screen. Nothing is published or sent to anyone else unless you export it yourself.' }),
    el('p', { className: 'rule' }, 'To report a possible site, call the Oklahoma Archeological Survey at ', el('a', { className: 'mono', attrs: { href: OAS_TEL }, text: OAS_PHONE }), '.'),
  );
}
