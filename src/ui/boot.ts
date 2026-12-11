import type { AppState, Store } from '../state/store';
import { el } from './dom';
import { frame } from './aug';
import { scramble } from './scramble';

export interface BootOptions { fontsReady: Promise<unknown>; minMs?: number; maxMs?: number }

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

// Start screen: the wordmark decodes and the frame draws itself while fonts and the
// first terrain load. Each step appears only when that work actually starts.
export function mountBoot(root: HTMLElement, store: Store<AppState>, opts: BootOptions): void {
  const { fontsReady, minMs = 1200, maxMs = 8000 } = opts;
  const word = el('div', { className: 'boot-word' });
  const sub = el('div', { className: 'cap boot-sub' });
  const fill = el('i');
  const step = el('div', { className: 'cap boot-step' });
  const box = frame(el('div', { className: 'panel boot-frame draw' }, word, sub, el('div', { className: 'boot-bar' }, fill), step));
  const overlay = el('div', { className: 'boot', attrs: { role: 'status', 'aria-label': 'Loading KLIDAR' } }, box);
  root.append(overlay);

  let gone = false;
  const leave = () => {
    if (gone) return;
    gone = true;
    overlay.classList.add('leaving');
    setTimeout(() => overlay.remove(), 450);
  };
  setTimeout(leave, maxMs);

  const progress = (pct: number, label: string) => {
    fill.style.width = `${pct}%`;
    return scramble(step, label, { duration: 380 });
  };

  const terrainAnswered = new Promise<void>(resolve => {
    const check = (s: AppState) => { if (s.terrainStatus !== 'loading') resolve(); };
    store.subscribe(check);
    check(store.get());
  });

  void (async () => {
    void scramble(word, 'KLIDAR', { duration: 900 });
    void scramble(sub, 'BARE-EARTH LIDAR · NORTH AMERICA', { duration: 900 });
    await progress(20, 'LOADING FONTS');
    await Promise.all([fontsReady, wait(minMs / 2)]);
    await progress(60, 'FETCHING TERRAIN');
    await Promise.all([terrainAnswered, wait(minMs / 2)]);
    await progress(100, 'READY');
    await wait(250);
    leave();
  })();
}
