import { el } from './dom';

export function showToast(text: string): void {
  window.dispatchEvent(new CustomEvent('klidar:toast', { detail: text }));
}

export function mountToast(root: HTMLElement): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('klidar:toast', e => {
    const text = String((e as CustomEvent).detail ?? '');
    root.replaceChildren(el('div', { className: 'panel toast', text, attrs: { role: 'status' } }));
    clearTimeout(timer);
    timer = setTimeout(() => root.replaceChildren(), 2600);
  });
}
