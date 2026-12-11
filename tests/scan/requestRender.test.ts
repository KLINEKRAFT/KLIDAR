import { releaseScanGrid, requestProfile, requestRender } from '../../src/scan/client';

function fakeWorker(answer: (m: { reqId: number }) => unknown) {
  const w = {
    onmessage: null as null | ((e: { data: unknown }) => void),
    onerror: null as null | (() => void),
    terminate: vi.fn(),
    postMessage: (m: { reqId: number }) => queueMicrotask(() => w.onmessage?.({ data: answer(m) })),
  };
  return w;
}
const P = { view: 'sky' as const, reliefScale: 15 as const, sunAzimuth: 315, exaggeration: 3 };

afterEach(() => releaseScanGrid());

test('a computed view comes back from a view worker when no scan has run', async () => {
  const rgba = new Uint8ClampedArray(4);
  const create = vi.fn(() => fakeWorker((m) => ({ type: 'render', reqId: m.reqId, data: { rgba, w: 1, h: 1, corners: [] } })) as unknown as Worker);
  const r = await requestRender([-95, 36, -94.99, 36.01], P, create);
  expect(r).toEqual({ data: { rgba, w: 1, h: 1, corners: [] } });
  await requestRender([-95, 36, -94.99, 36.01], P, create);
  expect(create).toHaveBeenCalledTimes(1);
});

test('a worker error resolves with an error code instead of throwing', async () => {
  const create = () => fakeWorker((m) => ({ type: 'render', reqId: m.reqId, error: 'no-tiles' })) as unknown as Worker;
  expect(await requestRender([-95, 36, -94.99, 36.01], P, create)).toEqual({ error: 'no-tiles' });
});

test('a profile comes back from the same worker; failures are error codes', async () => {
  const sent: unknown[] = [];
  const create = vi.fn(() => fakeWorker((m) => {
    sent.push(m);
    return (m as unknown as { a: number[] }).a[0] < -100
      ? { type: 'profile', reqId: m.reqId, error: 'no-tiles' }
      : { type: 'profile', reqId: m.reqId, section: { d: [0, 1], z: [100, 101] } };
  }) as unknown as Worker);
  expect(await requestProfile([-95, 36], [-94.999, 36], create)).toEqual({ data: { d: [0, 1], z: [100, 101] } });
  expect(sent[0]).toMatchObject({ type: 'profile', a: [-95, 36], b: [-94.999, 36] });
  expect(await requestProfile([-110, 36], [-110, 36.001], create)).toEqual({ error: 'no-tiles' });
  expect(create).toHaveBeenCalledTimes(1);
});
