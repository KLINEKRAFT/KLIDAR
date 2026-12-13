// Decode text into a new value: each character flickers through random glyphs,
// then settles. Screen readers get the final value at once via aria-label.

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/<>_-=+*';
const FRAME = 16;
const active = new WeakMap<Element, number>();
let counter = 0;

export interface ScrambleOptions {
  duration?: number;
  rng?: () => number;
  reducedMotion?: boolean;
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function scramble(el: HTMLElement, target: string, opts: ScrambleOptions = {}): Promise<void> {
  const { duration = 700, rng = Math.random, reducedMotion = prefersReducedMotion() } = opts;
  el.setAttribute('aria-label', target);
  const id = ++counter;
  active.set(el, id);
  if (reducedMotion || duration <= 0) {
    el.textContent = target;
    return Promise.resolve();
  }
  // What is on screen now: the visible half of an unfinished decode, or the plain text.
  const from = el.querySelector(':scope > [aria-hidden="true"]')?.textContent ?? el.textContent ?? '';
  // The flicker is for the eye only. A screen reader (and any live region around this) gets the
  // final words once, from a visually hidden copy, and never the random glyphs.
  const vis = document.createElement('span');
  vis.setAttribute('aria-hidden', 'true');
  vis.textContent = from;
  const said = document.createElement('span');
  said.className = 'sr-only';
  said.textContent = target;
  el.replaceChildren(vis, said);
  const len = Math.max(from.length, target.length);
  const plan = Array.from({ length: len }, (_, i) => {
    const start = rng() * duration * 0.4;
    return { from: from[i] ?? '', to: target[i] ?? '', start, end: start + duration * 0.3 + rng() * duration * 0.3 };
  });
  return new Promise(resolve => {
    let t = 0;
    const tick = () => {
      if (active.get(el) !== id) return resolve();
      t += FRAME;
      let out = '';
      let settled = 0;
      for (const c of plan) {
        if (t >= c.end) { out += c.to; settled++; }
        else if (t >= c.start) out += c.to === ' ' ? ' ' : GLYPHS[Math.floor(rng() * GLYPHS.length)];
        else out += c.from === '' ? ' ' : c.from;
      }
      vis.textContent = out;
      if (settled < plan.length) setTimeout(tick, FRAME);
      else { el.textContent = target; resolve(); }
    };
    setTimeout(tick, FRAME);
  });
}
