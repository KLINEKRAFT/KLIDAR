// @vitest-environment node
import { createRequire } from 'node:module';
import { reportPage } from '../../mcp/report/page';
import { STRONG_SCORE } from '../../mcp/live/snapshot';
import type { PickDetail, PickSummary, ReportData } from '../../mcp/report/data';

// jsdom ships without type declarations here, so it is loaded through require with the small surface used.
interface Dom { window: Window & typeof globalThis }
type JsdomCtor = new (html: string, o: { runScripts: 'dangerously'; url: string; beforeParse?(w: Window & typeof globalThis): void }) => Dom;
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: JsdomCtor };

const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";
const GREY = 'data:image/png;base64,iVBORw0KGgo=';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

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
  // jsdom has no canvas; a stub that answers null (as a browser with no 2D or WebGL would) keeps its log quiet.
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://127.0.0.1/report.html', beforeParse(w) { w.HTMLCanvasElement.prototype.getContext = (() => null) as never; } });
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
    // A fetch that has not answered yet.
    const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://127.0.0.1:4000/report/demo-1?t=tok', beforeParse(w) { w.fetch = (() => new Promise(() => {})) as never; } });
    const doc = dom.window.document;
    expect(doc.getElementById('name')?.textContent).toBe('</script><b>');
    expect(doc.getElementById('status')?.textContent).toContain('Loading');
  });
});

const detail = (p: PickSummary, over: Partial<PickDetail> = {}): PickDetail => ({
  id: p.id, evidence: ['Round rise on a flat', 'Sharp break of slope'],
  parts: { persistence: 1, match: 0.82, roundness: 0.7, height: 0.9, penalties: [{ label: 'Near a mapped pond', weight: 0.12 }] },
  ringFrac: 0.25, panels: { hillshade: GREY, open: GREY, contours: GREY }, ...over,
});

const choose = (doc: Document, id: string) => doc.querySelector<HTMLElement>(`#rows .row[data-id="${id}"]`)!.click();
const pickText = (doc: Document) => doc.getElementById('pick')?.textContent ?? '';

describe('reportPage: the selected pick', () => {
  it('moving the slider sets the aerial\'s opacity on the map and the selected panel', () => {
    const p = pick(0);
    const { dom, doc } = load(data([p], { overviewAerial: JPEG, details: { [p.id]: detail(p, { aerial: JPEG }) } }));
    const fade = doc.getElementById('fade') as HTMLInputElement;
    expect(fade.closest('[hidden]')).toBeNull();
    expect(fade.min).toBe('0');
    expect(fade.max).toBe('100');
    expect(fade.value).toBe('0');
    const bar = doc.getElementById('fadebar')!.textContent ?? '';
    expect(bar.indexOf('LIDAR')).toBeLessThan(bar.indexOf('AERIAL'));
    choose(doc, p.id);
    fade.value = '40';
    fade.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect((doc.getElementById('ov-aerial') as HTMLElement).style.opacity).toBe('0.4');
    expect(doc.querySelector<HTMLElement>('#pick .aerial')!.style.opacity).toBe('0.4');
  });

  it('a pick chosen after the slider moved takes the same opacity', () => {
    const a = pick(0), b = pick(1);
    const { dom, doc } = load(data([a, b], { overviewAerial: JPEG, details: { [a.id]: detail(a, { aerial: JPEG }), [b.id]: detail(b, { aerial: JPEG }) } }));
    const fade = doc.getElementById('fade') as HTMLInputElement;
    fade.value = '70';
    fade.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    choose(doc, b.id);
    expect(doc.querySelector<HTMLElement>('#pick .aerial')!.style.opacity).toBe('0.7');
  });

  it('no aerial, no slider', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p) } }));
    expect(doc.getElementById('fadebar')?.hidden).toBe(true);
    expect((doc.getElementById('ov-aerial') as HTMLElement).hidden).toBe(true);
    choose(doc, p.id);
    expect(doc.querySelector('#pick .aerial')).toBeNull();
  });

  it('the selected pick shows its three panels with a ring of its width, its score parts and its evidence', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p) } }));
    expect(doc.getElementById('pick')?.hidden).toBe(true);
    choose(doc, p.id);
    expect(doc.getElementById('pick')?.hidden).toBe(false);
    expect(doc.querySelectorAll('#pick .panel img')).toHaveLength(3);
    const ring = doc.querySelector<HTMLElement>('#pick .pring')!;
    expect(ring.style.width).toBe('25%');
    const t = pickText(doc);
    for (const s of ['Scales', 'Dome', 'Roundness', 'Height', 'Near a mapped pond', 'Round rise on a flat', 'Sharp break of slope']) expect(t).toContain(s);
    expect(t.indexOf('Scales')).toBeLessThan(t.indexOf('Dome'));
    expect(t.indexOf('Roundness')).toBeLessThan(t.indexOf('Near a mapped pond'));
  });

  it('a pick with no panels still shows its evidence', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: { id: p.id, evidence: ['Round rise on a flat'] } } }));
    choose(doc, p.id);
    expect(pickText(doc)).toContain('Round rise on a flat');
    expect(doc.querySelectorAll('#pick .panel img')).toHaveLength(0);
    expect(pickText(doc)).not.toContain('Open through Claude to see this pick.');
  });

  it('a pick with a relief and no points shows the relief view', () => {
    const p = pick(0);
    const relief = { n: 4, cellM: 10, z: [0, 0, 0, 0, 0, 50, 60, 0, 0, 55, 70, 0, 0, 0, 0, 0] };
    const { doc } = load(data([p], { details: { [p.id]: detail(p, { relief }) } }));
    choose(doc, p.id);
    const cv = doc.querySelector('#pick canvas');
    expect(cv).not.toBeNull();
    expect(cv!.getAttribute('aria-label')).toMatch(/3D relief/);
    expect(pickText(doc)).toContain('Relief in 3D');
  });

  it('a pick outside the detailed set shows the open-through-Claude line', () => {
    const a = pick(0), b = pick(1);
    const { doc } = load(data([a, b], { details: { [a.id]: detail(a) } }));
    choose(doc, b.id);
    expect(pickText(doc)).toContain('Open through Claude to see this pick.');
    expect(doc.querySelectorAll('#pick .panel img')).toHaveLength(0);
  });

  it('with coordinates on, the pick shows them with Copy and a Hide coordinates switch', () => {
    const p = pick(0);
    const { doc } = load(data([p], { coordinates: true, details: { [p.id]: detail(p, { coords: [12.345671, -45.678912] }) } }));
    choose(doc, p.id);
    const ll = doc.querySelector<HTMLElement>('#pick .ll')!;
    expect(ll.textContent).toBe('12.34567, -45.67891');
    const buttons = [...doc.querySelectorAll<HTMLButtonElement>('#pick button')].map((b) => b.textContent);
    expect(buttons).toContain('Copy');
    const hide = doc.getElementById('hide-coords') as HTMLButtonElement;
    expect(hide.textContent).toBe('Hide coordinates');
    hide.click();
    expect(hide.getAttribute('aria-pressed')).toBe('true');
    expect(doc.querySelector<HTMLElement>('#pick .ll')!.hidden).toBe(true);
  });

  it('with coordinates off the page holds no latitude or longitude', () => {
    const picks = [pick(0), pick(1)];
    const coords: [number, number][] = [[12.345671, -45.678912], [13.987654, -44.123456]];
    const details = Object.fromEntries(picks.map((p, i) => [p.id, detail(p, { coords: coords[i] })]));
    const { html, doc } = load(data(picks, { coordinates: false, details }));
    for (const [lat, lng] of coords) {
      expect(html).not.toContain(lat.toFixed(3));
      expect(html).not.toContain(lng.toFixed(3));
    }
    choose(doc, picks[0].id);
    expect(doc.querySelector('#pick .ll')).toBeNull();
    expect(doc.getElementById('hide-coords')).toBeNull();
  });

  it('score bars and selection marks never use the accent as a fill', () => {
    const html = reportPage({ mode: 'file', data: data([pick(0)]) });
    expect(html).not.toMatch(/background:var\(--accent\)/);
    expect(html).not.toMatch(/background:#D9E8FF/i);
  });
});

describe('reportPage: list details', () => {
  it('rows are buttons inside list items and keep focus when chosen', () => {
    const { doc } = load(data([pick(0), pick(1)]));
    const row = doc.querySelector<HTMLButtonElement>('#rows .row[data-id="000000000002"]')!;
    expect(row.getAttribute('role')).toBeNull();
    expect(row.parentElement?.getAttribute('role')).toBe('listitem');
    row.focus();
    row.click();
    const now = doc.activeElement as HTMLElement;
    expect(now.getAttribute('data-id')).toBe('000000000002');
    expect(now.getAttribute('aria-pressed')).toBe('true');
  });

  it('the strong label follows the strong score', () => {
    const html = reportPage({ mode: 'file', data: data([pick(0)]) });
    expect(html).toContain(`SCORE ${STRONG_SCORE}+`);
  });

  it('the map clips rings that sit on its edge', () => {
    const html = reportPage({ mode: 'file', data: data([pick(0)]) });
    expect(html).toMatch(/\.map\{[^}]*overflow:hidden/);
  });
});

describe('reportPage: served loading', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  /** The served page with a fetch that answers from routes, and a log of the addresses asked for. */
  function served(routes: Record<string, unknown>, fastTimers = false) {
    const asked: string[] = [];
    const html = reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo ground' });
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', url: 'http://127.0.0.1:4000/report/demo-1?t=tok',
      beforeParse(w) {
        w.HTMLCanvasElement.prototype.getContext = (() => null) as never;
        if (fastTimers) { const later = w.setTimeout.bind(w); w.setTimeout = ((f: () => void) => later(f, 0)) as never; }
        w.fetch = (async (u: string) => {
          asked.push(u);
          const path = u.slice(0, u.indexOf('?'));
          const r = routes[path];
          const body = typeof r === 'function' ? r() : r;
          return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => JSON.parse(JSON.stringify(body)) };
        }) as never;
      },
    });
    return { dom, doc: dom.window.document, asked };
  }
  const settle = async (n = 5) => { for (let i = 0; i < n; i++) await tick(); };
  const p = pick(0, { score: 72 }), q = pick(1);
  const routes = () => ({
    '/report/demo-1/data': data([p, q], { overview: '/report/demo-1/overview.png?t=tok' }),
    [`/report/demo-1/pick/${p.id}`]: detail(p, { panels: { hillshade: '/report/demo-1/pick/' + p.id + '/hillshade.png?t=tok', open: '/o?t=tok', contours: '/c?t=tok' } }),
    '/report/demo-1/coords': { [p.id]: [30.02, -100.03], [q.id]: [30.04, -100.01] },
  });

  it('loads the data with the token, then a pick when it is selected', async () => {
    const { doc, asked } = served(routes());
    await settle();
    expect(asked).toEqual(['/report/demo-1/data?t=tok']);
    expect(doc.getElementById('status')?.hidden).toBe(true);
    expect(doc.getElementById('f-poss')?.textContent).toBe('2');
    expect(doc.querySelectorAll('#rows .row')).toHaveLength(2);
    expect(doc.getElementById('ov')?.getAttribute('src')).toBe('/report/demo-1/overview.png?t=tok');
    choose(doc, p.id);
    expect(pickText(doc)).toContain('Loading this pick.');
    await settle();
    expect(asked).toEqual(['/report/demo-1/data?t=tok', `/report/demo-1/pick/${p.id}?t=tok`]);
    expect(pickText(doc)).toContain('Round rise on a flat');
    expect(doc.querySelector('#pick .panel img')?.getAttribute('src')).toBe(`/report/demo-1/pick/${p.id}/hillshade.png?t=tok`);
    // Chosen again: kept, not asked for twice.
    choose(doc, q.id);
    await settle();
    // q has no route here, so it cannot be loaded.
    expect(pickText(doc)).toContain('This pick could not be loaded.');
    choose(doc, p.id);
    await settle();
    expect(asked.filter((u) => u.includes(`/pick/${p.id}`))).toHaveLength(1);
    expect(pickText(doc)).toContain('Round rise on a flat');
  });

  it('asks for coordinates only when Show coordinates is pressed', async () => {
    const { doc, asked } = served(routes());
    await settle();
    choose(doc, p.id);
    await settle();
    expect(pickText(doc)).not.toContain('30.02');
    expect(asked.some((u) => u.includes('/coords'))).toBe(false);
    doc.querySelector<HTMLButtonElement>('#show-coords')!.click();
    await settle();
    expect(asked).toContain('/report/demo-1/coords?t=tok');
    expect(pickText(doc)).toContain('30.02000, -100.03000');
  });

  it('says so when the data cannot be loaded', async () => {
    const { doc } = served({});
    await settle();
    expect(doc.getElementById('status')?.textContent).toBe('The report could not be loaded. Ask Claude to open it again.');
  });

  it('asks for a pick again while its points and photo are on their way, and shows them when they come', async () => {
    const r: Record<string, unknown> = routes();
    const full = r[`/report/demo-1/pick/${p.id}`] as PickDetail;
    let ready = false;
    r[`/report/demo-1/pick/${p.id}`] = () => (ready ? { ...full, aerial: '/report/demo-1/pick/' + p.id + '/aerial.jpg?t=tok' } : { ...full, pending: ['points', 'aerial'] });
    const { doc, asked } = served(r, true);
    await settle();
    choose(doc, p.id);
    await settle(2);
    expect(pickText(doc)).toContain('Still loading the lidar points and the aerial photo.');
    ready = true;
    await settle(10);
    const n = asked.filter((u) => u.includes(`/pick/${p.id}`)).length;
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThan(16);
    expect(pickText(doc)).not.toContain('Still loading');
    expect(doc.querySelector('#pick .aerial')?.getAttribute('src')).toBe(`/report/demo-1/pick/${p.id}/aerial.jpg?t=tok`);
    expect(doc.getElementById('fadebar')?.hidden).toBe(false);
  });

  it('stops asking after a few tries and no longer says anything is loading', async () => {
    const r: Record<string, unknown> = routes();
    const full = r[`/report/demo-1/pick/${p.id}`] as PickDetail;
    r[`/report/demo-1/pick/${p.id}`] = { ...full, pending: ['aerial'] };
    const { doc, asked } = served(r, true);
    await settle();
    choose(doc, p.id);
    await settle(200);
    const n = asked.filter((u) => u.includes(`/pick/${p.id}`)).length;
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThanOrEqual(20);
    expect(pickText(doc)).not.toContain('Still loading');
    expect(pickText(doc)).toContain('Round rise on a flat');
  });
});
