import type { AppState, Store } from '../state/store';
import { el } from './dom';
import { isWide, onWideChange } from './wide';
import { attachSwipeDismiss } from './swipeDismiss';

/** The control that had focus before the first sheet opened; focus goes back to it when the last sheet closes. */
let opener: HTMLElement | null = null;

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** The controls Tab can reach inside a sheet, in order. */
const focusables = (sheet: HTMLElement) => [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => !e.hidden);

// Mounts a bottom sheet that is built when `name` opens and updated in place after that,
// so sliders keep working while they are dragged.
export function mountSheet(
  root: HTMLElement,
  store: Store<AppState>,
  name: AppState['sheet'],
  build: (body: HTMLElement, onClose: (fn: () => void) => void) => (s: AppState) => void,
): void {
  const host = el('div');
  root.append(host);
  let update: ((s: AppState) => void) | null = null;
  let closers: (() => void)[] = [];
  let sheet: HTMLElement | null = null;
  // A sheet is a dialog: Escape closes it and Tab stays inside it.
  const onKey = (e: KeyboardEvent) => {
    if (!sheet) return;
    if (e.key === 'Escape') {
      // A full-screen image over the sheet handles its own Escape.
      if (document.querySelector('.lightbox')) return;
      e.preventDefault();
      store.set({ sheet: 'none' });
      return;
    }
    // A docked side panel (wide screen) is not modal: Tab may leave it for the map and the rail.
    if (e.key !== 'Tab' || isWide()) return;
    const items = focusables(sheet);
    const first = items[0] ?? sheet, last = items[items.length - 1] ?? sheet;
    const at = document.activeElement;
    if (!sheet.contains(at)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && (at === first || at === sheet)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  };
  const render = (s: AppState) => {
    if (s.sheet !== name) {
      if (update) {
        document.removeEventListener('keydown', onKey);
        host.replaceChildren();
        update = null;
        sheet = null;
        const run = closers; closers = [];
        run.forEach((fn) => fn());
        // Back to the control that opened the sheet, unless another sheet is taking over.
        if (s.sheet === 'none') {
          if (opener?.isConnected) opener.focus({ preventScroll: true });
          opener = null;
        }
      }
      return;
    }
    if (!update) {
      const backdrop = el('div', { className: 'backdrop' });
      backdrop.addEventListener('click', () => store.set({ sheet: 'none' }));
      const handle = el('button', { className: 'sheet-handle', attrs: { 'aria-label': 'Close' } }, el('i'));
      handle.addEventListener('click', () => store.set({ sheet: 'none' }));
      const body = el('div', { className: 'sheet', attrs: { role: 'dialog', 'aria-modal': isWide() ? 'false' : 'true', 'data-sheet': name, tabindex: '-1' } }, handle);
      handle.style.minHeight = '44px';
      handle.style.minWidth = '44px';
      // Pull down to close, as on every phone sheet; a docked side panel has no handle to pull.
      closers.push(attachSwipeDismiss(body, handle, () => store.set({ sheet: 'none' }), () => !isWide()));
      update = build(body, (fn) => closers.push(fn));
      // A docked panel is not modal: follow the window if it crosses the breakpoint while open.
      closers.push(onWideChange((w) => body.setAttribute('aria-modal', w ? 'false' : 'true')));
      // Named by its own heading, for screen readers.
      const title = body.querySelector('h2');
      if (title) { title.id ||= `sheet-title-${name}`; body.setAttribute('aria-labelledby', title.id); }
      else body.setAttribute('aria-label', name);
      const active = document.activeElement;
      // Remember what to return to. Coming from another sheet, the first opener is kept.
      if (!opener?.isConnected && active instanceof HTMLElement && active !== document.body && !active.closest('.sheet')) opener = active;
      host.replaceChildren(backdrop, body);
      sheet = body;
      document.addEventListener('keydown', onKey);
      body.focus({ preventScroll: true });
    }
    update(s);
  };
  store.subscribe(render);
  render(store.get());
}

export function segment<T extends string | number>(
  options: { label: string; value: T; disabled?: boolean }[],
  onPick: (v: T) => void,
): { node: HTMLElement; set: (v: T) => void } {
  const buttons = options.map(o => {
    const b = el('button', { text: o.label, attrs: { 'aria-pressed': 'false' } });
    b.disabled = !!o.disabled;
    b.addEventListener('click', () => onPick(o.value));
    return b;
  });
  return {
    node: el('div', { className: 'seg' }, ...buttons),
    set: v => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i].value === v))),
  };
}
