import handler, { checkTarget } from '../../api/proxy';

const req = (u: string, init?: RequestInit) => new Request('https://k.test/api/proxy?' + u, init);

test('accepts allow-listed https host', () => {
  expect(checkTarget('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?f=image').ok).toBe(true);
});

test.each([
  'http://elevation.nationalmap.gov/x',
  'https://evil.com/x',
  'https://elevation.nationalmap.gov.evil.com/x',
  'https://user:pw@elevation.nationalmap.gov/x',
  'https://elevation.nationalmap.gov:8443/x',
  'file:///etc/passwd',
  'not a url',
  '',
])('rejects %s', raw => {
  expect(checkTarget(raw).ok).toBe(false);
});

test('handler returns 400 for rejected target', async () => {
  const res = await handler(req('u=' + encodeURIComponent('https://evil.com/')));
  expect(res.status).toBe(400);
});

test('handler returns 400 with no target', async () => {
  expect((await handler(req(''))).status).toBe(400);
});

test('handler forwards Range and sets cache header', async () => {
  const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response('x', { status: 206, headers: { 'content-type': 'image/tiff', 'content-range': 'bytes 0-9/100' } }),
  );
  const res = await handler(req('u=' + encodeURIComponent('https://prd-tnm.s3.amazonaws.com/a.tif'), { headers: { range: 'bytes=0-9' } }));
  expect(f.mock.calls[0][0]).toBe('https://prd-tnm.s3.amazonaws.com/a.tif');
  expect((f.mock.calls[0][1]?.headers as Record<string, string>).range).toBe('bytes=0-9');
  expect(res.status).toBe(206);
  expect(res.headers.get('cache-control')).toContain('s-maxage=86400');
  expect(res.headers.get('content-range')).toBe('bytes 0-9/100');
  f.mockRestore();
});

test('upstream error status passes through without caching', async () => {
  const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('busy', { status: 503 }));
  const res = await handler(req('u=' + encodeURIComponent('https://elevation.nationalmap.gov/x')));
  expect(res.status).toBe(503);
  expect(res.headers.get('cache-control')).toBe('no-store');
  f.mockRestore();
});

test('upstream network failure returns 502', async () => {
  const f = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
  const res = await handler(req('u=' + encodeURIComponent('https://elevation.nationalmap.gov/x')));
  expect(res.status).toBe(502);
  f.mockRestore();
});
