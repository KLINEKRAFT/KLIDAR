import { mountMapControls } from '../../src/map/controls';

const fake = (zoom = 14) => ({ getZoom: () => zoom, zoomTo: vi.fn(), panBy: vi.fn() });

test('klidar:zoom steps the map zoom by the event detail', () => {
  const map = fake(14);
  const off = mountMapControls(map as never);
  window.dispatchEvent(new CustomEvent('klidar:zoom', { detail: 1 }));
  expect(map.zoomTo).toHaveBeenLastCalledWith(15, expect.objectContaining({ duration: expect.any(Number) }));
  window.dispatchEvent(new CustomEvent('klidar:zoom', { detail: -1 }));
  expect(map.zoomTo).toHaveBeenLastCalledWith(13, expect.anything());
  off();
});

test('klidar:pan moves the map by dx and dy pixels', () => {
  const map = fake();
  const off = mountMapControls(map as never);
  window.dispatchEvent(new CustomEvent('klidar:pan', { detail: { dx: 100, dy: 0 } }));
  expect(map.panBy).toHaveBeenCalledWith([100, 0], expect.anything());
  off();
});

test('the returned function stops both handlers', () => {
  const map = fake();
  const off = mountMapControls(map as never);
  off();
  window.dispatchEvent(new CustomEvent('klidar:zoom', { detail: 1 }));
  window.dispatchEvent(new CustomEvent('klidar:pan', { detail: { dx: 1, dy: 1 } }));
  expect(map.zoomTo).not.toHaveBeenCalled();
  expect(map.panBy).not.toHaveBeenCalled();
});

test('a malformed event does nothing', () => {
  const map = fake();
  const off = mountMapControls(map as never);
  window.dispatchEvent(new CustomEvent('klidar:zoom', { detail: 'x' }));
  window.dispatchEvent(new CustomEvent('klidar:pan', { detail: null }));
  expect(map.zoomTo).not.toHaveBeenCalled();
  expect(map.panBy).not.toHaveBeenCalled();
  off();
});

test('a pan with a non-finite distance does nothing', () => {
  const map = fake();
  const off = mountMapControls(map as never);
  window.dispatchEvent(new CustomEvent('klidar:pan', { detail: { dx: Number.NaN, dy: 0 } }));
  window.dispatchEvent(new CustomEvent('klidar:pan', { detail: { dx: 0, dy: Number.POSITIVE_INFINITY } }));
  off();
  expect(map.panBy).not.toHaveBeenCalled();
});
