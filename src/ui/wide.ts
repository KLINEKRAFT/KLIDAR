/** A laptop or desktop: a wide window driven by a mouse, where sheets dock at the side instead of covering the map. */
const WIDE = '(min-width: 1100px) and (pointer: fine)';

/** False where matchMedia is missing (jsdom, very old browsers): those get the phone behaviour. */
export function isWide(win: Window = window): boolean {
  return typeof win.matchMedia === 'function' ? win.matchMedia(WIDE).matches : false;
}

/** Calls `fn` when the window crosses the wide breakpoint. Returns a function that stops listening. */
export function onWideChange(fn: (wide: boolean) => void, win: Window = window): () => void {
  if (typeof win.matchMedia !== 'function') return () => {};
  const mq = win.matchMedia(WIDE);
  const on = () => fn(mq.matches);
  mq.addEventListener('change', on);
  return () => mq.removeEventListener('change', on);
}
