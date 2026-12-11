import type { AppState, Store } from '../state/store';
import { el } from './dom';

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
  const render = (s: AppState) => {
    if (s.sheet !== name) {
      if (update) {
        host.replaceChildren();
        update = null;
        const run = closers; closers = [];
        run.forEach((fn) => fn());
      }
      return;
    }
    if (!update) {
      const backdrop = el('div', { className: 'backdrop' });
      backdrop.addEventListener('click', () => store.set({ sheet: 'none' }));
      const handle = el('button', { className: 'sheet-handle', attrs: { 'aria-label': 'Close' } }, el('i'));
      handle.addEventListener('click', () => store.set({ sheet: 'none' }));
      const body = el('div', { className: 'sheet', attrs: { role: 'dialog', 'aria-modal': 'true', 'data-sheet': name } }, handle);
      handle.style.minHeight = '44px';
      handle.style.minWidth = '44px';
      update = build(body, (fn) => closers.push(fn));
      host.replaceChildren(backdrop, body);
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
