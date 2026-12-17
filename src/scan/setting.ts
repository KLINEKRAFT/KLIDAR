import { distanceToRing } from './ponds.js';
import type { WellUtm } from './wells.js';
import type { MineUtm } from './mines.js';

/**
 * Where a rise sits, as plain counts and gaps, kept with each pick for training and review.
 * It changes no score. On 2026-12-16 the oil-field bumps at Glenn Pool and Drumright sat 44 to
 * 400 m from the nearest state well record, past the 30 m well reach, so the well-pad check needs
 * these facts next to reviewed rejects before any rule is set.
 */
export interface Setting {
  /** State well records whose location is within SETTING_WELL_RADIUS_M of the rise's centre. */
  wells_300m: number;
  /** Gap from the rise's edge to the nearest well record, metres; null with none in the lookup. */
  well_m: number | null;
  /** Gap from the rise's edge to the nearest mapped mine ground, metres (0 on it); null with none. */
  mine_m: number | null;
}

export const SETTING_WELL_RADIUS_M = 300;

export function settingOf(b: { cx: number; cy: number; diameterM: number }, wells: WellUtm[], mines: MineUtm[]): Setting {
  const half = b.diameterM / 2;
  let near = 0, well = Infinity;
  for (const w of wells) {
    const d = Math.hypot(w.x - b.cx, w.y - b.cy);
    if (d <= SETTING_WELL_RADIUS_M) near++;
    if (d < well) well = d;
  }
  let mine = Infinity;
  for (const m of mines) {
    const d = distanceToRing(b.cx, b.cy, m.ring);
    mine = Math.min(mine, d === 0 ? 0 : Math.max(0, d - half));
  }
  return {
    wells_300m: near,
    well_m: Number.isFinite(well) ? Math.round(Math.max(0, well - half)) : null,
    mine_m: Number.isFinite(mine) ? Math.round(mine) : null,
  };
}
