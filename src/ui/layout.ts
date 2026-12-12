// Shared layout constants (px) and a box model the tests check at small and large phones.
export const TOP_OFFSET = 8;
export const TOP_BAR = 44;
export const CHIPS_TOP = 98;
export const CHIPS_W = 280;
export const RAIL_TOP = 150;
export const RAIL_BTN = 44;
export const RAIL_GAP = 8;
export const RAIL_COUNT = 6;
// At or below these heights the rail takes two, then three columns (matches the media queries in base.css).
export const RAIL_SHORT_H = 700;
export const RAIL_LANDSCAPE_H = 480;
export const EDGE = 12;
export const COORDS_TOP = 136;
export const COORDS_H = 46;
export const COORDS_W = 200;
export const STATUS_TOP = 190;
export const STATUS_H = 64;
export const DOCK_BOTTOM = 26;
export const DOCK_BAR_H = 52;
export const CARD_H = 230; // 186 card + 44 pager row
export const SCAN_H = 44;
export const SCAN_W = 150;
export const SCAN_GAP = 16;

export interface Box { top: number; bottom: number; left: number; right: number }
const box = (top: number, height: number, left: number, width: number): Box => ({ top, bottom: top + height, left, right: left + width });

export function layoutBoxes(w: number, h: number, o: { safeTop: number; safeBottom: number; expanded: boolean }) {
  const dockH = o.expanded ? CARD_H : DOCK_BAR_H;
  const dockTop = h - o.safeBottom - DOCK_BOTTOM - dockH;
  const scanTop = dockTop - SCAN_GAP - SCAN_H;
  const cols = h <= RAIL_LANDSCAPE_H ? 3 : h <= RAIL_SHORT_H ? 2 : 1;
  const rows = Math.ceil(RAIL_COUNT / cols);
  const railH = rows * RAIL_BTN + (rows - 1) * RAIL_GAP;
  const railW = cols * RAIL_BTN + (cols - 1) * RAIL_GAP;
  // With more than one column the status moves to the left edge and stops short of the wider rail.
  const statusLeft = cols > 1 ? EDGE : EDGE + RAIL_BTN + 8;
  return {
    search: box(o.safeTop + TOP_OFFSET, TOP_BAR, EDGE, w - EDGE - (EDGE + RAIL_BTN + 8)),
    menu: box(o.safeTop + TOP_OFFSET, RAIL_BTN, w - EDGE - RAIL_BTN, RAIL_BTN),
    chips: box(o.safeTop + CHIPS_TOP - 6, 44, EDGE, CHIPS_W),
    coords: box(o.safeTop + COORDS_TOP, COORDS_H, EDGE, COORDS_W),
    // Status sits between the coords readout and the rail, narrow enough to clear the rail.
    status: box(o.safeTop + STATUS_TOP, STATUS_H, statusLeft, w - statusLeft - (EDGE + railW + 8)),
    rail: box(o.safeTop + RAIL_TOP, railH, w - EDGE - railW, railW),
    scan: box(scanTop, SCAN_H, (w - SCAN_W) / 2, SCAN_W),
    dock: box(dockTop, dockH, EDGE, w - 2 * EDGE),
  };
}
