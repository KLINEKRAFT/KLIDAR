// @vitest-environment node
import { createRequire } from 'node:module';
import { reportPage } from '../../mcp/report/page';
import type { PickSummary, ReportData } from '../../mcp/report/data';

// jsdom ships without type declarations here, so it is loaded through require with the small surface used.
interface Dom { window: Window & typeof globalThis }
type JsdomCtor = new (html: string, o: { runScripts: 'dangerously'; url: string }) => Dom;
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: JsdomCtor };

const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";
const GREY = 'data:image/png;base64,iVBORw0KGgo=';

const pick = (i: number, over: Partial<PickSummary> = {}): PickSummary => ({
  id: (i + 1).toString(16).padStart(12, '0'), rank: i + 1, score: 90 - i, d: 20 + i, h: 1 + i / 10, alt: 'Natural knoll',
  fx: 0.1, fy: 0.1, ...over,
});

const data = (picks: PickSummary[], over: Partial<ReportData> = {}): ReportData => ({
  kind: 'scan', id: 'demo-1',
  facts: {
    name: 'Demo ground', date: '2026-12-01', tiles: 4, read: 4, failed: 0, engine: 'shape', minScore: 30, km2: '4.0 km2',
    possibilities: picks.length, strong: picks.filter((p) => p.score >= 60).length, top: picks.reduce((m, p) => Math.max(m, p.score), 0), tooLarge: 2,
  },
  overview: GREY, aspect: 0.75, picks, details: {}, reasons: [], coordinates: false, written: '2026-12-01T00:00:00Z', ...over,
});

function load(d: ReportData) {
  const html = reportPage({ mode: 'file', data: d });
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://127.0.0.1/report.html' });
  return { html, dom, doc: dom.window.document };
}

const rows = (doc: Document) => [...doc.querySelectorAll<HTMLElement>('#rows .row')];
const rings = (doc: Document) => [...doc.querySelectorAll<HTMLElement>('#rings .ring')];
const visibleRings = (doc: Document) => rings(doc).filter((r) => !r.hidden);

describe('reportPage', () => {
  it('shows the scan name, the opening line and the four numbers', () => {
    const picks = [pick(0, { score: 72 }), pick(1, { score: 64 }), pick(2, { score: 41 })];
    const { doc } = load(data(picks));
    const text = doc.body.textContent ?? '';
    expect(doc.getElementById('name')?.textContent).toBe('Demo ground');
    expect(text).toContain('Every item here is a possibility picked out of 1 m lidar by shape. None is a known or recorded site, and most turn out to be natural rises or modern earthwork.');
    expect(doc.getElementById('f-poss')?.textContent).toBe('3');
    expect(doc.getElementById('f-strong')?.textContent).toBe('2');
    expect(doc.getElementById('f-top')?.textContent).toBe('72');
    expect(doc.getElementById('f-large')?.textContent).toBe('2');
    for (const cap of ['POSSIBILITIES', 'SCORE 60+', 'TOP SCORE', 'TOO LARGE TO JUDGE']) expect(text).toContain(cap);
  });

  it('draws one ring per pick at its fraction', () => {
    const { doc } = load(data([pick(0, { fx: 0.25, fy: 0.5 }), pick(1)]));
    expect(rings(doc)).toHaveLength(2);
    const r = doc.querySelector<HTMLElement>('#rings .ring[data-id="000000000001"]')!;
    expect(r.getAttribute('style')).toContain('left: 25%; top: 50%');
    expect(r.tagName).toBe('BUTTON');
    expect(r.getAttribute('aria-label')).toContain('Rank 1');
    expect(r.getAttribute('aria-label')).toContain('score 90');
  });

  it('makes rings larger from score 60 and largest when selected', () => {
    const { doc } = load(data([pick(0, { score: 70 }), pick(1, { score: 40 })]));
    const [a, b] = rings(doc);
    expect(a.classList.contains('strong')).toBe(true);
    expect(b.classList.contains('strong')).toBe(false);
    b.click();
    expect(b.classList.contains('on')).toBe(true);
  });

  it('selecting a ring selects its row and the other way round', () => {
    const { doc } = load(data([pick(0), pick(1), pick(2)]));
    doc.querySelector<HTMLElement>('#rings .ring[data-id="000000000002"]')!.click();
    expect(doc.querySelector('#rows .row[data-id="000000000002"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(doc.querySelector('#rings .ring[data-id="000000000002"]')?.getAttribute('aria-pressed')).toBe('true');
    doc.querySelector<HTMLElement>('#rows .row[data-id="000000000003"]')!.click();
    expect(doc.querySelector('#rings .ring[data-id="000000000003"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(doc.querySelector('#rows .row[data-id="000000000003"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(doc.querySelector('#rings .ring[data-id="000000000002"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(doc.querySelector('#rows .row[data-id="000000000002"]')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('sorting by size reorders the rows', () => {
    const { doc } = load(data([pick(0, { d: 12 }), pick(1, { d: 40 }), pick(2, { d: 25 })]));
    expect(rows(doc).map((r) => r.getAttribute('data-id'))).toEqual(['000000000001', '000000000002', '000000000003']);
    const size = [...doc.querySelectorAll<HTMLButtonElement>('#sort button')].find((b) => b.textContent === 'SIZE')!;
    size.click();
    expect(size.getAttribute('aria-pressed')).toBe('true');
    expect(rows(doc).map((r) => r.getAttribute('data-id'))).toEqual(['000000000002', '000000000003', '000000000001']);
  });

  it('the lowest-score filter hides rows and rings below it', () => {
    const { dom, doc } = load(data([pick(0, { score: 80 }), pick(1, { score: 55 }), pick(2, { score: 30 })]));
    const min = doc.getElementById('min') as HTMLInputElement;
    min.value = '50';
    min.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(rows(doc)).toHaveLength(2);
    expect(visibleRings(doc).map((r) => r.getAttribute('data-id'))).toEqual(['000000000001', '000000000002']);
  });

  it('the look-alike filter is built from the picks', () => {
    const { dom, doc } = load(data([pick(0, { alt: 'Pond dam' }), pick(1, { alt: 'Natural knoll' }), pick(2, { alt: 'Pond dam' })]));
    const sel = doc.getElementById('alt') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(['', 'Pond dam', 'Natural knoll']);
    expect(sel.options[1].textContent).toBe('Pond dam (2)');
    sel.value = 'Natural knoll';
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    expect(rows(doc).map((r) => r.getAttribute('data-id'))).toEqual(['000000000002']);
    expect(visibleRings(doc)).toHaveLength(1);
  });

  it('a list of 5,000 picks renders fewer than 80 rows', () => {
    const picks = Array.from({ length: 5000 }, (_, i) => pick(i, { score: 90 - (i % 60) }));
    const { doc } = load(data(picks));
    const n = rows(doc).length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(80);
    const top = doc.getElementById('pad-top') as HTMLElement, bot = doc.getElementById('pad-bot') as HTMLElement;
    expect(parseInt(top.style.height, 10) + parseInt(bot.style.height, 10) + n * 48).toBe(5000 * 48);
  });

  it('scrolling the list draws the rows in view', () => {
    const picks = Array.from({ length: 1000 }, (_, i) => pick(i, { score: 50 }));
    const { dom, doc } = load(data(picks));
    const box = doc.getElementById('rows') as HTMLElement;
    box.scrollTop = 48 * 500;
    box.dispatchEvent(new dom.window.Event('scroll'));
    const ranks = rows(doc).map((r) => Number(r.getAttribute('data-rank')));
    expect(ranks).toContain(501);
    expect(ranks).not.toContain(1);
  });

  it('a scan with no possibilities says "Nothing scored high enough to list." and draws no rings', () => {
    const { doc } = load(data([]));
    expect(doc.getElementById('rows')?.textContent).toContain('Nothing scored high enough to list.');
    expect(rings(doc)).toHaveLength(0);
  });

  it('the page text holds no script-closing sequence from a hostile name', () => {
    const d = data([pick(0, { alt: '</script><i>' })]);
    d.facts.name = '</script><b>';
    const html = reportPage({ mode: 'file', data: d });
    expect(html).not.toContain('</script><b>');
    expect(html).not.toContain('</script><i>');
    expect(html.match(/<\/script>/gi)).toHaveLength(2);
    const { doc } = load(d);
    expect(doc.getElementById('name')?.textContent).toBe('</script><b>');
    expect(doc.querySelectorAll('#name *')).toHaveLength(0);
    expect(doc.querySelectorAll('#rows .al *')).toHaveLength(0);
    expect(doc.querySelector('#rows .al')?.textContent).toBe('</script><i>');
  });

  it('the file has the strict policy and no http address', () => {
    const html = reportPage({ mode: 'file', data: data([pick(0)]) });
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${POLICY}">`);
    expect(html).not.toMatch(/https?:\/\//);
  });

  it('served mode escapes its id, token and name and shows a loading line', () => {
    const html = reportPage({ mode: 'served', id: 'demo-1', token: 't"ok<', name: '</script><b>' });
    expect(html).not.toContain('</script><b>');
    expect(html).not.toContain('t"ok<');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toContain('id="data"');
    const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://127.0.0.1:4000/report/demo-1?t=tok' });
    const doc = dom.window.document;
    expect(doc.getElementById('name')?.textContent).toBe('</script><b>');
    expect(doc.getElementById('status')?.textContent).toContain('Loading');
  });
});
