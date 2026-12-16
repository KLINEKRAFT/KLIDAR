/**
 * iOS 26 gives a home-screen web app a viewport shorter than the screen, about the status bar's height
 * short, so a fixed full-screen layout stops above the bottom edge and leaves a black band. In a
 * home-screen app only, this sizes the map and the controls to the screen itself.
 */
export interface FillEnv { standalone: boolean; innerW: number; innerH: number; screenW: number; screenH: number }

/** A gap larger than this is the keyboard or a real resize, not the bug. */
export const MAX_GAP_PX = 100;

/** The height to use, px, or null where the viewport is already right. */
export function appHeight(e: FillEnv): number | null {
  if (!e.standalone) return null;
  const landscape = e.innerW > e.innerH;
  const full = landscape ? Math.min(e.screenW, e.screenH) : Math.max(e.screenW, e.screenH);
  const gap = full - e.innerH;
  return gap > 0 && gap <= MAX_GAP_PX ? full : null;
}

export function readEnv(w: Window): FillEnv {
  const nav = w.navigator as Navigator & { standalone?: boolean };
  const standalone = nav.standalone === true || (typeof w.matchMedia === 'function' && w.matchMedia('(display-mode: standalone)').matches);
  return { standalone, innerW: w.innerWidth, innerH: w.innerHeight, screenW: w.screen.width, screenH: w.screen.height };
}

/** Applies the fix now and on every resize. Returns the update function. */
export function mountFill(w: Window = window, env: () => FillEnv = () => readEnv(w)): () => void {
  const root = w.document.documentElement;
  const update = () => {
    const h = appHeight(env());
    root.classList.toggle('fill-screen', h !== null);
    if (h === null) root.style.removeProperty('--app-h');
    else root.style.setProperty('--app-h', `${h}px`);
  };
  update();
  w.addEventListener('resize', update);
  w.addEventListener('orientationchange', update);
  return update;
}
