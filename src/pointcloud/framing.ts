// Camera framing for the 3D view: fit the whole box on a tall phone screen, above the controls.

/** Most of the screen the controls may take before the picture stops moving up. */
const MAX_INSET = 0.6;

const clampInset = (h: number, inset: number) => Math.max(0, Math.min(inset, h * MAX_INSET));

/**
 * Distance from the target that keeps a sphere of `radius` metres inside the
 * visible part of the view, for a vertical field of view `fovDeg`, a w x h
 * canvas and `inset` px covered at the bottom.
 */
export function fitDistance(radius: number, fovDeg: number, w: number, h: number, inset: number): number {
  const i = clampInset(h, inset);
  const t = Math.tan((fovDeg * Math.PI) / 360);
  const full = h + i;
  const half = Math.atan(Math.min(t * (h - i) / full, t * w / full));
  return radius / Math.sin(half);
}

/**
 * The view offset that puts the target halfway down the part of the canvas not
 * under the controls (three.js setViewOffset arguments), or null with no inset.
 */
export function viewOffset(w: number, h: number, inset: number): { fullW: number; fullH: number; x: number; y: number; w: number; h: number } | null {
  const i = clampInset(h, inset);
  if (i <= 0) return null;
  return { fullW: w, fullH: h + i, x: 0, y: i, w, h };
}

/** Empty a three.js group, freeing each child's geometry first (clear() alone leaves the GPU buffers allocated). */
export function emptyGroup(group: { children: object[]; clear(): unknown }): void {
  for (const c of group.children) (c as { geometry?: { dispose(): void } }).geometry?.dispose();
  group.clear();
}
