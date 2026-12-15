import { openLightbox } from '../../src/sites/gallery';

const tab = (shift = false) => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }));
afterEach(() => { document.body.replaceChildren(); });

// KL-057: the image viewer keeps Tab inside, and Escape closes it wherever focus is.
test('Tab stays inside the image viewer and Escape always closes it', () => {
  const behind = document.createElement('button'); document.body.append(behind);
  openLightbox([{ file: 'a.jpg', alt: 'a', caption: 'c', displayKind: 'Photo', credit: 'x', license: 'CC', sourceUrl: 'https://example.org' } as never, { file: 'b.jpg', alt: 'b', caption: 'c', displayKind: 'Photo', credit: 'x', license: 'CC', sourceUrl: 'https://example.org' } as never], 0, behind);
  const box = document.querySelector<HTMLElement>('.lightbox')!;
  const stops = [...box.querySelectorAll<HTMLElement>('button:not([disabled]), [href]')];
  stops[stops.length - 1].focus(); tab();
  expect(document.activeElement).toBe(stops[0]);
  behind.focus(); tab();
  expect(box.contains(document.activeElement)).toBe(true);
  behind.focus();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(document.querySelector('.lightbox')).toBeNull();
});
