// The laws and the reporting contact for an area, by a rough state box.
// No address lookup service is asked: the area never leaves the Mac for this.

export type StateCode = 'OK' | 'FL';
type Box = [number, number, number, number];

// Rough boxes. Near a border the note says to check which state the area is in.
const STATES: Record<StateCode, Box[]> = {
  OK: [[-100.0, 33.62, -94.43, 37.0], [-103.0, 36.5, -100.0, 37.0]],
  FL: [[-87.63, 24.4, -79.9, 30.71], [-87.63, 30.71, -85.0, 31.0]],
};

/** The state an area's centre falls in, or null when it is not one KLIDAR has notes for. */
export function stateFor(b: Box): StateCode | null {
  const lng = (b[0] + b[2]) / 2, lat = (b[1] + b[3]) / 2;
  for (const [code, boxes] of Object.entries(STATES) as [StateCode, Box[]][]) {
    if (boxes.some((x) => lng >= x[0] && lng <= x[2] && lat >= x[1] && lat <= x[3])) return code;
  }
  return null;
}

const ALWAYS = [
  'Never dig, probe or collect at a candidate, and do not go to one to look. Many sit on private land.',
  'Keep locations private. Do not post or share coordinates.',
  'ARPA (Archaeological Resources Protection Act) covers federal and tribal land: removing or damaging archaeological resources there is a federal crime.',
];

/** Plain-language notes for a report, one per line. */
export function lawsFor(state: StateCode | null): string[] {
  if (state === 'OK') return [
    'Oklahoma Burial Desecration Law (21 O.S. 1168): unmarked human burials are protected on private and state land. Disturbing one is a felony.',
    'Oklahoma Antiquities Law (53 O.S. 361): archaeological work on state land needs a permit from the State Archaeologist.',
    ...ALWAYS,
    'In Osage County, contact the Osage Nation Historic Preservation Office as well.',
    'To report a possible site, call the Oklahoma Archeological Survey at (405) 325-7211.',
  ];
  if (state === 'FL') return [
    'Florida Statute 872.05: unmarked human burials are protected. Disturbing one is a felony, and a find must be reported to law enforcement.',
    'Florida Statutes chapter 267: archaeological sites on state land are protected, and the Florida Division of Historical Resources keeps the state site file.',
    ...ALWAYS,
    'On national forest land, the forest heritage staff manage sites. To report a possible site elsewhere, contact the Florida Division of Historical Resources.',
  ];
  return [
    ...ALWAYS,
    'Most states protect unmarked burials by law. Check the state burial law for this area.',
    'To report a possible site, contact the State Historic Preservation Office (SHPO) for the state the area is in.',
  ];
}

export const STATE_NAME: Record<StateCode, string> = { OK: 'Oklahoma', FL: 'Florida' };
