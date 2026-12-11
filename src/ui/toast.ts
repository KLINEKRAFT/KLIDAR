import { el } from './dom';
import { frame } from './aug';

export function showToast(text: string): void {
  window.dispatchEvent(new CustomEvent('klidar:toast', { detail: text }));
}

export function mountToast(root: HTMLElement): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('klidar:toast', e => {
    const text = String((e as CustomEvent).detail ?? '');
    root.replaceChildren(frame(el('div', { className: 'panel toast', text, attrs: { role: 'status' } })));
    clearTimeout(timer);
    timer = setTimeout(() => root.replaceChildren(), 2600);
  });
}
