import { readFileSync, existsSync } from 'node:fs';

// Security headers for every response (KL-012), and no general-purpose proxy (KL-002).
const cfg = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers?: { source: string; headers: { key: string; value: string }[] }[] };
const all = cfg.headers?.find((h) => h.source === '/(.*)')?.headers ?? [];
const get = (k: string) => all.find((h) => h.key.toLowerCase() === k.toLowerCase())?.value ?? '';
const csp = () => Object.fromEntries(get('Content-Security-Policy').split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v]; }));

test('every response carries the basic security headers', () => {
  expect(get('X-Content-Type-Options')).toBe('nosniff');
  expect(get('Referrer-Policy')).toBe('no-referrer');
  expect(get('X-Frame-Options')).toBe('DENY');
});

test('the content security policy only runs our own scripts', () => {
  const p = csp();
  expect(p['default-src']).toEqual(["'self'"]);
  expect(p['script-src']).toContain("'self'");
  expect(p['script-src']).not.toContain("'unsafe-inline'");
  expect(p['script-src']).not.toContain("'unsafe-eval'");
  expect(p['script-src']?.some((v) => v === 'https:' || v === '*')).toBe(false);
  expect(p['object-src']).toEqual(["'none'"]);
  expect(p['base-uri']).toEqual(["'self'"]);
  expect(p['frame-ancestors']).toEqual(["'none'"]);
  expect(p['form-action']).toEqual(["'self'"]);
});

test('the policy never allows plain http or any-origin connections', () => {
  const p = csp();
  for (const v of Object.values(p).flat()) { expect(v).not.toBe('*'); expect(v).not.toBe('http:'); }
});

test('the unused open proxy is gone', () => {
  expect(existsSync('api/proxy.ts')).toBe(false);
});
