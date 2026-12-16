/**
 * Pull a bottom sheet down to close it, the way every phone sheet works.
 *
 * The drag starts on the handle at any time, or anywhere on the sheet while it is scrolled to
 * the top. Sliders, text fields, canvases and anything marked `data-no-swipe` keep their own
 * drags. Touch events (not pointer events) are used because iOS cancels a pointer as soon as
 * the page starts to rubber-band, and a non-passive touchmove is the one way to stop that.
 */

/** Pulled at least this far, the sheet closes when let go. */
export const DISMISS_PX = 90;
/** A quick flick closes it from a shorter pull. */
export const FLICK_PX_PER_MS = 0.5;
const FLICK_MIN_PX = 30;
/** Movement before a touch is read as a drag at all, so taps still land. */
const SLOP_PX = 8;

const OWN_DRAG = 'input, textarea, select, canvas, [contenteditable="true"], [data-no-swipe], [role="slider"]';

interface Pt { x: number; y: number; t: number }

const point = (e: TouchEvent): Pt | null => {
  const t = e.touches[0] ?? e.changedTouches[0];
  return t ? { x: t.clientX, y: t.clientY, t: e.timeStamp || Date.now() } : null;
};

/** Should a pull this far, this fast, close the sheet? */
export function shouldDismiss(dy: number, ms: number): boolean {
  if (dy >= DISMISS_PX) return true;
  return dy >= FLICK_MIN_PX && ms > 0 && dy / ms >= FLICK_PX_PER_MS;
}

/**
 * Wire the gesture to a sheet. `enabled` is asked at the start of each touch, so a docked
 * side panel on a wide screen can opt out. Returns a function that removes the listeners.
 */
export function attachSwipeDismiss(sheet: HTMLElement, handle: HTMLElement, onDismiss: () => void, enabled: () => boolean = () => true): () => void {
  let start: Pt | null = null;
  let last: Pt | null = null;
  let dragging = false;
  let fromHandle = false;

  const reset = (animate: boolean) => {
    sheet.style.transition = animate ? 'transform 0.2s cubic-bezier(.2,.8,.2,1)' : '';
    sheet.style.transform = '';
    sheet.classList.remove('dragging');
  };

  const onStart = (e: TouchEvent) => {
    start = null; dragging = false;
    if (e.touches.length !== 1 || !enabled()) return;
    const target = e.target as Element | null;
    fromHandle = !!target && handle.contains(target);
    if (!fromHandle) {
      if (sheet.scrollTop > 0) return;
      if (target?.closest(OWN_DRAG)) return;
    }
    start = last = point(e);
  };

  const onMove = (e: TouchEvent) => {
    if (!start) return;
    const p = point(e);
    if (!p) return;
    const dx = p.x - start.x, dy = p.y - start.y;
    if (!dragging) {
      if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return;
      // Sideways, or pushing the content up: not ours.
      if (Math.abs(dx) > Math.abs(dy) || dy < 0 || (!fromHandle && sheet.scrollTop > 0)) { start = null; return; }
      dragging = true;
      sheet.classList.add('dragging');
      sheet.style.transition = 'none';
    }
    e.preventDefault();
    last = p;
    sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
  };

  const onEnd = () => {
    if (!start) return;
    const s = start, l = last;
    start = null;
    if (!dragging || !l) return;
    dragging = false;
    if (shouldDismiss(l.y - s.y, l.t - s.t)) { sheet.classList.remove('dragging'); onDismiss(); }
    else reset(true);
  };

  sheet.addEventListener('touchstart', onStart, { passive: true });
  sheet.addEventListener('touchmove', onMove, { passive: false });
  sheet.addEventListener('touchend', onEnd);
  sheet.addEventListener('touchcancel', () => { if (dragging) reset(true); start = null; dragging = false; });
  return () => {
    sheet.removeEventListener('touchstart', onStart);
    sheet.removeEventListener('touchmove', onMove);
    sheet.removeEventListener('touchend', onEnd);
  };
}
