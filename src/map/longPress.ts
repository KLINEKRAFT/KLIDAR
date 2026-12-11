export interface LngLat { lat: number; lng: number }

export const LONG_PRESS_MS = 600;
/** Finger movement, in pixels, that cancels a long-press. */
export const MOVE_TOLERANCE_PX = 10;

/** Long-press detector driven by map touch events. */
export function createLongPress(onPress: (at: LngLat) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let origin = { x: 0, y: 0 };
  const end = () => { clearTimeout(timer); timer = undefined; };
  return {
    start(p: { x: number; y: number }, at: LngLat) {
      end();
      origin = p;
      timer = setTimeout(() => { timer = undefined; onPress(at); }, LONG_PRESS_MS);
    },
    move(p: { x: number; y: number }) {
      if (timer && Math.hypot(p.x - origin.x, p.y - origin.y) > MOVE_TOLERANCE_PX) end();
    },
    end,
  };
}
