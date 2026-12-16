// @vitest-environment node
import { createRequire } from 'node:module';
import { alternativesFor, criteriaFor } from '../../mcp/klss';
import { reportPage } from '../../mcp/report/page';
import { POINT_VIEW_CSS, POINT_VIEW_JS, RISE_HEX } from '../../mcp/report/view3d';
import { hexToRgb } from '../../src/pointcloud/colors';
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
  id: (i + 1).toString(16).padStart(12, '0'), rank: i + 1, score: 90 - i, d: 20 + i, h: 1 + i / 10, alt: 'Natural knoll', kind: 'mound',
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

/** A WebGL context that accepts every call and draws nothing, so the views can be built and labelled in jsdom. */
function fakeGl(): unknown {
  const answers: Record<string, unknown> = { getShaderParameter: true, getProgramParameter: true, getAttribLocation: 0 };
  return new Proxy({}, { get: (_t, k) => (k in answers ? () => answers[k as string] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? 1 : () => ({})) });
}

function load(d: ReportData, o: { webgl?: boolean } = {}) {
  const html = reportPage({ mode: 'file', data: d });
  // jsdom has no canvas; a stub that answers null (as a browser with no 2D or WebGL would) keeps its log quiet.
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://127.0.0.1/report.html', beforeParse(w) {
    w.HTMLCanvasElement.prototype.getContext = ((kind: string) => (o.webgl && kind === 'webgl' ? fakeGl() : null)) as never;
  } });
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
    expect(text).toContain('Every item here is an anomaly picked out of 1 m lidar by shape and measured against the KLSS diagnostic criteria. None is a known or recorded site, and most turn out to be natural rises or modern earthwork.');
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

  it('the kind filter lists only the kinds present and hides the other picks', () => {
    const { dom, doc } = load(data([
      pick(0, { kind: 'mound' }), pick(1, { kind: 'platform', title: 'Possible platform mound', alt: 'Unknown' }),
      pick(2, { kind: 'ring', title: 'Possible ring or enclosure', alt: 'Possible ring or enclosure' }), pick(3),
    ]));
    const sel = doc.getElementById('kind') as HTMLSelectElement;
    expect(sel.closest('.controls')!.textContent).toMatch(/LOOK-ALIKE[\s\S]*KIND/);
    expect([...sel.options].map((o) => o.value)).toEqual(['', 'mound', 'platform', 'ring']);
    expect([...sel.options].map((o) => o.textContent)).toEqual(['All', 'Mound (2)', 'Platform (1)', 'Ring (1)']);
    expect(rows(doc).find((r) => r.getAttribute('data-id') === '000000000002')!.textContent).toContain('Possible platform mound');
    expect(rows(doc).find((r) => r.getAttribute('data-id') === '000000000002')!.textContent).not.toContain('Unknown');
    sel.value = 'platform';
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    expect(rows(doc).map((r) => r.getAttribute('data-id'))).toEqual(['000000000002']);
  });

  it('the look-alike filter leaves out labels that are a pick\'s own name', () => {
    const { doc } = load(data([pick(0, { alt: 'Pond dam' }), pick(1, { kind: 'ring', title: 'Possible ring or enclosure', alt: 'Possible ring or enclosure' })]));
    expect([...(doc.getElementById('alt') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['', 'Pond dam']);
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

  it('the big figure is labelled for what it holds before any data arrives: tiles scanned on a survey', () => {
    const cap = (html: string) => /<span id="big-cap" class="cap">([^<]*)<\/span>/.exec(html)?.[1];
    expect(cap(reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo survey', kind: 'survey' }))).toBe('TILES SCANNED');
    expect(cap(reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo ground' }))).toBe('POSSIBILITIES');
    expect(cap(reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo ground', kind: 'scan' }))).toBe('POSSIBILITIES');
    expect(cap(reportPage({ mode: 'file', data: data([pick(0)]) }))).toBe('POSSIBILITIES');
    expect(cap(reportPage({ mode: 'file', data: data([pick(0)], { kind: 'survey' }) }))).toBe('TILES SCANNED');
    // The small figures too: a survey's three, not a scan's, before the data comes.
    const caps = (html: string) => [...html.slice(html.indexOf('id="figs"'), html.indexOf('</section>')).matchAll(/<span class="cap">([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(caps(reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo survey', kind: 'survey' }))).toEqual(['POSSIBILITIES', `SCORE ${STRONG_SCORE}+`, 'REVIEWED']);
    expect(caps(reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo ground' }))).toEqual([`SCORE ${STRONG_SCORE}+`, 'TOP SCORE', 'TOO LARGE TO JUDGE']);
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
  criteria: criteriaFor({ persistence: 1, match: 0.82, roundness: 0.7, height: 0.9, penalties: [{ label: 'Near a mapped pond', weight: 0.12 }] }, 0.9),
  alts: alternativesFor({ persistence: 1, match: 0.82, roundness: 0.7, height: 0.9, penalties: [{ label: 'Near a mapped pond', weight: 0.12 }] }, 'Pond dam'),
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

  it('the selected pick shows its three panels with a ring of its width, its KLSS criteria, alternatives and evidence', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p) } }));
    expect(doc.getElementById('pick')?.hidden).toBe(true);
    choose(doc, p.id);
    expect(doc.getElementById('pick')?.hidden).toBe(false);
    expect(doc.querySelectorAll('#pick .panel img')).toHaveLength(3);
    const ring = doc.querySelector<HTMLElement>('#pick .pring')!;
    expect(ring.style.width).toBe('25%');
    const t = pickText(doc);
    for (const s of ['DIAGNOSTIC CRITERIA', 'Seen at three scales', 'Dome match', 'Roundness of outline', 'Relief in the full-marks band', 'ALTERNATIVE INTERPRETATIONS', 'Near a mapped pond', 'FLAGGED · -12', 'Round rise on a flat', 'Sharp break of slope']) expect(t).toContain(s);
    expect(t.indexOf('Seen at three scales')).toBeLessThan(t.indexOf('Dome match'));
    expect(t.indexOf('Roundness of outline')).toBeLessThan(t.indexOf('Near a mapped pond'));
    // R1 fails at 0.9 m and X1 fails on the pond flag; the others pass.
    expect([...doc.querySelectorAll('#pick .crit .fail')].map((e) => e.textContent)).toEqual(['FAIL', 'FAIL']);
    expect(doc.querySelectorAll('#pick .crit .pass')).toHaveLength(3);
  });

  it('a pick with no panels still shows its evidence', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: { id: p.id, evidence: ['Round rise on a flat'] } } }));
    choose(doc, p.id);
    expect(pickText(doc)).toContain('Round rise on a flat');
    expect(doc.querySelectorAll('#pick .panel img')).toHaveLength(0);
    expect(pickText(doc)).not.toContain('Open through Claude to see this pick.');
  });

  const SURFACE = { w: 4, h: 4, cellM: 10, riseM: 0.7, z: 'AAAAAAAAAAAAADIAPAAAAAAANwBGAAAAAAAAAAAAAAA=' };
  const POINTS = { n: 2, halfM: 75, riseM: 4, year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' };

  it('a pick opens one large 3D view on the surface, with the Surface, Points and Both switch shown on every screen', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p, { surface: SURFACE, points: POINTS }) } }), { webgl: true });
    choose(doc, p.id);
    const box = doc.querySelector<HTMLElement>('#pick .pv3')!;
    expect(box.getAttribute('data-show')).toBe('surface');
    const buttons = [...box.querySelectorAll<HTMLButtonElement>('.seg button')];
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    // No screen width hides the switch or forces both views side by side.
    expect(POINT_VIEW_CSS).not.toMatch(/\.seg\{display:none\}/);
    expect(POINT_VIEW_CSS).not.toMatch(/\[data-show\] \.pane\{display:block\}/);
    buttons[2].click();
    expect(box.getAttribute('data-show')).toBe('both');
  });

  it('raised ground is drawn in the orange data colour, never the accent', () => {
    expect(RISE_HEX).toBe('#FF8C3C');
    expect(POINT_VIEW_JS).toContain(JSON.stringify(hexToRgb(RISE_HEX)).slice(1, -1));
  });

  it('a pick with a surface gets a local relief panel: orange higher, blue lower, full colour at 0.5 m', () => {
    const p = pick(0);
    const { doc, dom } = load(data([p], { details: { [p.id]: detail(p, { surface: SURFACE }) } }));
    choose(doc, p.id);
    const figs = [...doc.querySelectorAll<HTMLElement>('#pick .panel')];
    const relief = figs.find((f) => f.querySelector('figcaption')?.textContent === 'LOCAL RELIEF · 15 M')!;
    expect(relief).toBeTruthy();
    expect(relief.querySelector('canvas')!.getAttribute('aria-label')).toMatch(/local relief of the ground around rank 1/i);
    expect(relief.querySelector('.rkey')!.textContent).toBe('-0.5 m+0.5 m');
    const PV = (dom.window as unknown as { PV: { relief: (s: typeof SURFACE) => { w: number; h: number; rgba: Uint8ClampedArray } } }).PV;
    const r = PV.relief(SURFACE);
    expect([r.w, r.h]).toEqual([4, 4]);
    // The highest cell stands well over 0.5 m above its 15 m mean: full orange.
    expect([...r.rgba.slice(10 * 4, 10 * 4 + 4)]).toEqual([255, 140, 60, 255]);
    // A bare corner sits below that mean: blue more than red.
    const c = r.rgba.slice(15 * 4, 15 * 4 + 3);
    expect(c[2]).toBeGreaterThan(c[0]);
  });

  it('the relief panel reads a bare slope as level ground, edges included', () => {
    const w = 20, z = new Uint16Array(w * w);
    for (let r = 0; r < w; r++) for (let q = 0; q < w; q++) z[r * w + q] = 1000 + r * 8;
    const slope = { w, h: w, cellM: 1, riseM: 1.5, z: Buffer.from(z.buffer).toString('base64') };
    const p = pick(0);
    const { dom } = load(data([p]));
    const PV = (dom.window as unknown as { PV: { relief: (s: typeof slope) => { rgba: Uint8ClampedArray } } }).PV;
    const { rgba } = PV.relief(slope);
    const level = [0x1a, 0x22, 0x2d];
    for (let i = 0; i < w * w; i++) expect([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]).toEqual(level);
  });

  it('a pick without a surface gets no relief panel', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p) } }));
    choose(doc, p.id);
    expect(doc.querySelectorAll('#pick .panel')).toHaveLength(3);
  });

  it('a pick shows both 3D views, the ground surface and the points, with a Surface, Points and Both switch', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p, { surface: SURFACE, points: POINTS }) } }), { webgl: true });
    choose(doc, p.id);
    const box = doc.querySelector<HTMLElement>('#pick .pv3')!;
    expect(box.getAttribute('data-show')).toBe('surface');
    expect(box.querySelector('.pane.surf canvas')!.getAttribute('aria-label')).toMatch(/3D surface of the 1 m lidar ground/);
    expect(box.querySelector('.pane.pts canvas')!.getAttribute('aria-label')).toMatch(/lidar points/);
    const buttons = [...box.querySelectorAll<HTMLButtonElement>('.seg button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Surface', 'Points', 'Both']);
    buttons[1].click();
    expect(box.getAttribute('data-show')).toBe('points');
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    expect(pickText(doc)).not.toContain('Relief in 3D');
  });

  it('points with the ground worked out get a Trees choice (Show, Ghost, Off) and a Relief colour; older points do not', () => {
    const p = pick(0);
    const withGround = { ...POINTS, gnd: 'AQA=', rel: 'AAA=', gLoM: 0, gHiM: 1, seen: 0.97 };
    const { doc } = load(data([p], { details: { [p.id]: detail(p, { surface: SURFACE, points: withGround }) } }), { webgl: true });
    choose(doc, p.id);
    const pane = doc.querySelector<HTMLElement>('#pick .pane.pts')!;
    const selects = [...pane.querySelectorAll('select')];
    const opts = (s: Element) => [...s.querySelectorAll('option')].map((o) => o.textContent);
    expect(opts(selects[0])).toEqual(['Height', 'Relief', 'Class', 'Brightness']);
    const trees = selects.find((s) => opts(s).join() === 'Show,Ghost,Off');
    expect(trees).toBeTruthy();
    expect(pane.textContent).toContain('ground seen in 97% of cells');

    const old = load(data([p], { details: { [p.id]: detail(p, { surface: SURFACE, points: POINTS }) } }), { webgl: true });
    choose(old.doc, p.id);
    const oldPane = old.doc.querySelector<HTMLElement>('#pick .pane.pts')!;
    const oldSelects = [...oldPane.querySelectorAll('select')];
    expect(oldSelects).toHaveLength(1);
    expect(opts(oldSelects[0])).toEqual(['Height', 'Class', 'Brightness']);
  });

  it('the surface always states its height exaggeration on the view, and follows the slider', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p, { surface: SURFACE }) } }), { webgl: true });
    choose(doc, p.id);
    const surf = doc.querySelector<HTMLElement>('#pick .pane.surf')!;
    // A low rise starts at x7.
    expect(surf.querySelector('.tag')!.textContent).toBe('HEIGHT x7');
    const ex = surf.querySelector<HTMLInputElement>('input[type=range]')!;
    ex.value = '4';
    ex.dispatchEvent(new doc.defaultView!.Event('input'));
    expect(surf.querySelector('.tag')!.textContent).toBe('HEIGHT x4');
    expect(surf.textContent).toContain('3D from 1 m lidar · 40 m block · 10 m cells');
  });

  it('a pick whose points could not be read still shows the surface and says the points are missing', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p, { surface: SURFACE }) } }), { webgl: true });
    choose(doc, p.id);
    expect(doc.querySelector('#pick .pane.surf canvas')).not.toBeNull();
    expect(doc.querySelector('#pick .pane.pts')!.textContent).toBe('The lidar points could not be read for this pick.');
  });

  it('points still on their way are said to be loading, not missing', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: { ...detail(p, { surface: SURFACE }), pending: ['points'] } } }), { webgl: true });
    choose(doc, p.id);
    expect(doc.querySelector('#pick .pane.pts')!.textContent).toBe('Still loading the lidar points.');
  });

  it('a browser without WebGL says so in each view instead of drawing the old canvas relief', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p, { surface: SURFACE, points: POINTS }) } }));
    choose(doc, p.id);
    expect(doc.querySelector('#pick .pane.surf')!.textContent).toContain('This browser cannot draw the ground in 3D.');
    expect(doc.querySelector('#pick .pane.pts')!.textContent).toContain('This browser cannot draw the points in 3D.');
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
    // The one accent fill on the page is KEEP's; nothing else takes it.
    const fills = html.match(/[^{}]*\{[^}]*background:var\(--accent\)[^}]*\}/g) ?? [];
    expect(fills.every((f) => /^\s*\.review \.keep\{/.test(f))).toBe(true);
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
    // No broken picture while the data is on its way: the map's image is hidden until it has an address.
    expect(doc.getElementById('ov')?.hidden).toBe(true);
    await settle();
    expect(asked).toEqual(['/report/demo-1/data?t=tok']);
    expect(doc.getElementById('ov')?.hidden).toBe(false);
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

describe('reportPage: review', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const settle = async (n = 5) => { for (let i = 0; i < n; i++) await tick(); };
  const REASONS = [
    { key: 'pond', label: 'Pond dam or spoil' }, { key: 'pad', label: 'Pad or building' }, { key: 'road', label: 'Road cut or fill' },
    { key: 'natural', label: 'Natural knoll or terrace' }, { key: 'tree', label: 'Tree throw or brush pile' }, { key: 'pit', label: 'Pit or quarry' },
    { key: 'fence', label: 'Fence or field edge' }, { key: 'artifact', label: 'Lidar artifact' }, { key: 'other', label: 'Other' },
  ];
  type Post = { pick: string; decision: string | null; reason?: string; note?: string };
  /**
   * The served page over picks a, b, c, d with their details in place. Decide POSTs are logged and answered with
   * counts from `answer`, or tallied from what was posted.
   */
  function review(picks: PickSummary[], o: { answer?: (b: Post) => unknown; counts?: ReportData['counts'] } = {}) {
    const posts: Post[] = [];
    const saved: Record<string, string | null> = {};
    for (const p of picks) saved[p.id] = p.decision ?? null;
    const routes: Record<string, unknown> = {
      '/report/demo-1/data': data(picks, { reasons: REASONS, ...(o.counts ? { counts: o.counts } : {}) }),
    };
    for (const p of picks) routes[`/report/demo-1/pick/${p.id}`] = detail(p);
    const html = reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo ground' });
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', url: 'http://127.0.0.1:4000/report/demo-1?t=tok',
      beforeParse(w) {
        w.HTMLCanvasElement.prototype.getContext = (() => null) as never;
        w.fetch = (async (u: string, init?: { method?: string; body?: string }) => {
          const path = u.slice(0, u.indexOf('?'));
          if (init?.method === 'POST' && path === '/report/demo-1/decide') {
            const b = JSON.parse(init.body ?? '{}') as Post;
            posts.push(b);
            saved[b.pick] = b.decision;
            const c = { reviewed: 0, keep: 0, unsure: 0, reject: 0 };
            for (const v of Object.values(saved)) if (v) { c.reviewed++; c[v as 'keep']++; }
            const body = o.answer ? o.answer(b) : { ok: true, counts: c };
            return { ok: true, status: 200, json: async () => body };
          }
          const body = routes[path];
          return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => JSON.parse(JSON.stringify(body)) };
        }) as never;
      },
    });
    return { dom, doc: dom.window.document, posts };
  }
  const four = () => [pick(0), pick(1), pick(2), pick(3)];
  const key = (dom: Dom, k: string, target?: Element, mods: Record<string, boolean> = {}) =>
    (target ?? dom.window.document.body).dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods }));
  const selected = (doc: Document) => doc.querySelector('#rows .row[aria-pressed="true"]')?.getAttribute('data-id');
  const btn = (doc: Document, label: string) => [...doc.querySelectorAll<HTMLButtonElement>('#pick .review button')].find((b) => b.textContent === label)!;

  it('K keeps the selected pick and moves to the next undecided one', async () => {
    const picks = four();
    picks[1].decision = 'unsure';
    const { dom, doc, posts } = review(picks);
    await settle();
    choose(doc, picks[0].id);
    await settle();
    key(dom, 'k');
    await settle();
    expect(posts).toEqual([{ pick: picks[0].id, decision: 'keep' }]);
    // The second pick already has a decision, so the third is next.
    expect(selected(doc)).toBe(picks[2].id);
    const row = doc.querySelector('#rows .row[data-id="' + picks[0].id + '"]')!;
    expect(row.classList.contains('kept')).toBe(true);
    expect(doc.querySelector('#rings .ring[data-id="' + picks[0].id + '"]')!.classList.contains('kept')).toBe(true);
    // From the last undecided pick it wraps round to the first one with no decision.
    choose(doc, picks[3].id);
    await settle();
    key(dom, 'K');
    await settle();
    expect(selected(doc)).toBe(picks[2].id);
    // N and R save the other two.
    key(dom, 'n');
    await settle();
    expect(posts[posts.length - 1]).toEqual({ pick: picks[2].id, decision: 'unsure' });
    // Nothing left undecided: the selection stays.
    expect(selected(doc)).toBe(picks[2].id);
    // The arrows move through the list.
    key(dom, 'ArrowUp');
    expect(selected(doc)).toBe(picks[1].id);
    key(dom, 'ArrowDown');
    key(dom, 'ArrowDown');
    expect(selected(doc)).toBe(picks[3].id);
    key(dom, 'r');
    await settle();
    expect(posts[posts.length - 1]).toEqual({ pick: picks[3].id, decision: 'reject' });
    expect(doc.querySelector('#rows .row[data-id="' + picks[3].id + '"]')!.classList.contains('rejected')).toBe(true);
    // A key with Cmd, Ctrl or Alt held is left to the browser.
    const before = posts.length;
    key(dom, 'k', undefined, { metaKey: true });
    key(dom, 'k', undefined, { ctrlKey: true });
    key(dom, 'k', undefined, { altKey: true });
    await settle();
    expect(posts).toHaveLength(before);
  });

  it('REJECT then a reason posts both', async () => {
    const picks = four();
    const { doc, posts } = review(picks);
    await settle();
    choose(doc, picks[0].id);
    await settle();
    expect(doc.querySelectorAll('#pick .reasons .chip')).toHaveLength(0);
    btn(doc, 'REJECT').click();
    await settle();
    expect(posts).toEqual([{ pick: picks[0].id, decision: 'reject' }]);
    // REJECT alone saves with no reason and stays on the pick so a reason can be chosen.
    expect(selected(doc)).toBe(picks[0].id);
    const chips = [...doc.querySelectorAll<HTMLButtonElement>('#pick .reasons .chip')];
    expect(chips.map((c) => c.textContent)).toEqual(REASONS.map((r) => r.label));
    chips.find((c) => c.textContent === 'Road cut or fill')!.click();
    await settle();
    expect(posts[1]).toEqual({ pick: picks[0].id, decision: 'reject', reason: 'road' });
    expect(selected(doc)).toBe(picks[1].id);
  });

  it('pressing KEEP on a kept pick clears it', async () => {
    const picks = four();
    picks[0].decision = 'keep';
    const { doc, posts } = review(picks, { counts: { reviewed: 1, keep: 1, unsure: 0, reject: 0 } });
    await settle();
    choose(doc, picks[0].id);
    await settle();
    const keep = btn(doc, 'KEEP');
    expect(keep.getAttribute('aria-pressed')).toBe('true');
    keep.click();
    await settle();
    expect(posts).toEqual([{ pick: picks[0].id, decision: null }]);
    // Clearing does not move on.
    expect(selected(doc)).toBe(picks[0].id);
    expect(btn(doc, 'KEEP').getAttribute('aria-pressed')).toBe('false');
    expect(doc.querySelector('#rows .row[data-id="' + picks[0].id + '"]')!.classList.contains('kept')).toBe(false);
  });

  it('keys do nothing while the note field has focus', async () => {
    const picks = four();
    const { dom, doc, posts } = review(picks);
    await settle();
    choose(doc, picks[0].id);
    await settle();
    const note = doc.querySelector<HTMLInputElement>('#pick .review input.notefield')!;
    // No decision yet: nothing to hang a note on.
    expect(note.disabled).toBe(true);
    btn(doc, 'NOT SURE').click();
    await settle();
    choose(doc, picks[0].id);
    await settle();
    const field = doc.querySelector<HTMLInputElement>('#pick .review input.notefield')!;
    expect(field.disabled).toBe(false);
    field.focus();
    for (const k of ['k', 'n', 'r', 'ArrowDown']) key(dom, k, field);
    await settle();
    expect(posts).toHaveLength(1);
    expect(selected(doc)).toBe(picks[0].id);
    // The note is saved on blur, with the decision it belongs to.
    field.value = 'Bank on the north side';
    field.dispatchEvent(new dom.window.Event('blur'));
    await settle();
    expect(posts[1]).toEqual({ pick: picks[0].id, decision: 'unsure', note: 'Bank on the north side' });
    expect(selected(doc)).toBe(picks[0].id);
  });

  it('the header counts follow the answer\'s counts', async () => {
    const picks = four();
    picks[2].decision = 'keep';
    const { dom, doc } = review(picks, { counts: { reviewed: 1, keep: 1, unsure: 0, reject: 0 }, answer: () => ({ ok: true, counts: { reviewed: 3, keep: 2, unsure: 1, reject: 0 } }) });
    await settle();
    const tally = () => doc.getElementById('tally')?.textContent;
    expect(tally()).toBe('REVIEWED 1 OF 4 · KEPT 1 · NOT SURE 0');
    choose(doc, picks[0].id);
    await settle();
    key(dom, 'k');
    await settle();
    // The answer knows of a decision made in another tab: its counts win.
    expect(tally()).toBe('REVIEWED 3 OF 4 · KEPT 2 · NOT SURE 1');
  });

  it('the decision filter shows only kept picks', async () => {
    const picks = four();
    picks[1].decision = 'keep';
    picks[2].decision = 'reject';
    picks[3].decision = 'keep';
    const { dom, doc } = review(picks);
    await settle();
    const sel = doc.getElementById('dec') as HTMLSelectElement;
    expect([...sel.options].map((x) => x.textContent)).toEqual(['All', 'To review', 'Kept', 'Not sure', 'Rejected']);
    sel.value = 'keep';
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    expect(rows(doc).map((r) => r.getAttribute('data-id'))).toEqual([picks[1].id, picks[3].id]);
    expect(visibleRings(doc).map((r) => r.getAttribute('data-id'))).toEqual([picks[1].id, picks[3].id]);
    sel.value = 'review';
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    expect(rows(doc).map((r) => r.getAttribute('data-id'))).toEqual([picks[0].id]);
    const rej = doc.querySelector('#rings .ring[data-id="' + picks[2].id + '"]')!;
    expect(rej.classList.contains('rejected')).toBe(true);
  });

  it('file mode shows the notice and no buttons', () => {
    const p = pick(0, { decision: 'reject', reason: 'pond' }), q = pick(1);
    const d = data([p, q], { reasons: REASONS, details: { [p.id]: detail(p, { note: 'Spoil heap' }), [q.id]: detail(q) } });
    const { doc } = load(d);
    expect(doc.getElementById('tally')?.textContent).toBe('REVIEWED 1 OF 2 · KEPT 0 · NOT SURE 0');
    choose(doc, p.id);
    expect(doc.querySelectorAll('#pick .review button')).toHaveLength(0);
    expect(doc.querySelector('#pick input.notefield')).toBeNull();
    const t = pickText(doc);
    expect(t).toContain('Open through Claude to review');
    expect(t).toContain('REJECTED');
    expect(t).toContain('Pond dam or spoil');
    expect(t).toContain('Spoil heap');
    expect(doc.querySelector('#rows .row[data-id="' + p.id + '"]')!.classList.contains('rejected')).toBe(true);
  });

  it('the accent fill is used once, on KEEP', () => {
    const html = reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo ground' });
    const fills = html.match(/[^{}]*\{[^}]*background:var\(--accent\)[^}]*\}/g) ?? [];
    expect(fills).toHaveLength(1);
    expect(fills[0]).toMatch(/^\s*\.review \.keep\{/);
    expect(html).not.toMatch(/background:#D9E8FF/i);
  });
});

describe('reportPage: review saves that fail', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const settle = async (n = 5) => { for (let i = 0; i < n; i++) await tick(); };
  type Post = { pick: string; decision: string | null; reason?: string; note?: string };
  /** The served page whose decide POSTs wait until the test answers each one, ok or not. */
  function held(picks: PickSummary[]) {
    const posts: { body: Post; answer: (ok: boolean) => void }[] = [];
    const routes: Record<string, unknown> = { '/report/demo-1/data': data(picks) };
    for (const p of picks) routes[`/report/demo-1/pick/${p.id}`] = detail(p);
    const html = reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo ground' });
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', url: 'http://127.0.0.1:4000/report/demo-1?t=tok',
      beforeParse(w) {
        w.HTMLCanvasElement.prototype.getContext = (() => null) as never;
        w.fetch = (async (u: string, init?: { method?: string; body?: string }) => {
          const path = u.slice(0, u.indexOf('?'));
          if (init?.method === 'POST') {
            const body = JSON.parse(init.body ?? '{}') as Post;
            return new Promise((resolve) => {
              posts.push({ body, answer: (ok) => resolve({ ok, status: ok ? 200 : 500, json: async () => (ok ? { ok: true, counts: { reviewed: 1, keep: 0, unsure: 0, reject: 0 } } : { error: 'disk full' }) }) });
            });
          }
          const body = routes[path];
          return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => JSON.parse(JSON.stringify(body)) };
        }) as never;
      },
    });
    return { dom, doc: dom.window.document, posts };
  }
  const key = (dom: Dom, k: string) => dom.window.document.body.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const rowOf = (doc: Document, id: string) => doc.querySelector('#rows .row[data-id="' + id + '"]')!;

  it('two quick decisions on different picks: the first fails, the second is saved; the first pick reverts and the error shows', async () => {
    const picks = [pick(0), pick(1), pick(2)];
    const { dom, doc, posts } = held(picks);
    await settle();
    choose(doc, picks[0].id);
    await settle();
    key(dom, 'k');
    key(dom, 'n');
    expect(posts.map((x) => x.body)).toEqual([{ pick: picks[0].id, decision: 'keep' }, { pick: picks[1].id, decision: 'unsure' }]);
    posts[1].answer(true);
    await settle();
    posts[0].answer(false);
    await settle();
    expect(rowOf(doc, picks[0].id).classList.contains('kept')).toBe(false);
    expect(rowOf(doc, picks[1].id).classList.contains('unsure')).toBe(true);
    expect(doc.querySelector('#rings .ring[data-id="' + picks[0].id + '"]')!.classList.contains('kept')).toBe(false);
    expect(doc.getElementById('pick')?.textContent).toContain('That decision could not be saved. Try again.');
    expect(doc.getElementById('tally')?.textContent).toBe('REVIEWED 1 OF 3 · KEPT 0 · NOT SURE 1');
  });

  it('two quick decisions on one pick: the first fails after the second is saved; the pick keeps the second', async () => {
    const picks = [pick(0), pick(1)];
    const { doc, posts } = held(picks);
    await settle();
    choose(doc, picks[0].id);
    await settle();
    const btn = (label: string) => [...doc.querySelectorAll<HTMLButtonElement>('#pick .review button')].find((b) => b.textContent === label)!;
    btn('REJECT').click();
    btn('NOT SURE').click();
    expect(posts.map((x) => x.body.decision)).toEqual(['reject', 'unsure']);
    posts[1].answer(true);
    await settle();
    posts[0].answer(false);
    await settle();
    expect(rowOf(doc, picks[0].id).classList.contains('unsure')).toBe(true);
    expect(rowOf(doc, picks[0].id).classList.contains('rejected')).toBe(false);
  });

  it('a failed save goes back to what the server last confirmed', async () => {
    const picks = [pick(0, { decision: 'keep' }), pick(1)];
    const { doc, posts } = held(picks);
    await settle();
    choose(doc, picks[0].id);
    await settle();
    const btn = (label: string) => [...doc.querySelectorAll<HTMLButtonElement>('#pick .review button')].find((b) => b.textContent === label)!;
    btn('REJECT').click();
    btn('NOT SURE').click();
    // Both fail, the later one last: the pick is shown kept again, as saved.
    posts[0].answer(false);
    await settle();
    expect(rowOf(doc, picks[0].id).classList.contains('unsure')).toBe(true);
    posts[1].answer(false);
    await settle();
    expect(rowOf(doc, picks[0].id).classList.contains('kept')).toBe(true);
    expect(doc.getElementById('pick')?.textContent).toContain('That decision could not be saved. Try again.');
  });
});

describe('reportPage: Build showcase', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const settle = async (n = 5) => { for (let i = 0; i < n; i++) await tick(); };
  /** The served page whose showcase POST waits until the test answers it. */
  function served() {
    const posts: { url: string; init?: { method?: string; body?: unknown; headers?: unknown } }[] = [];
    const answers: ((ok: boolean, body?: unknown, status?: number) => void)[] = [];
    const html = reportPage({ mode: 'served', id: 'demo-1', token: 'tok', name: 'Demo ground' });
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', url: 'http://127.0.0.1:4000/report/demo-1?t=tok',
      beforeParse(w) {
        w.HTMLCanvasElement.prototype.getContext = (() => null) as never;
        w.fetch = (async (u: string, init?: { method?: string; body?: unknown }) => {
          const path = u.slice(0, u.indexOf('?'));
          if (path === '/report/demo-1/data') return { ok: true, status: 200, json: async () => data([pick(0), pick(1)]) };
          posts.push({ url: u, init });
          return new Promise((resolve) => {
            answers.push((ok, body, status) => resolve({ ok, status: status ?? (ok ? 200 : 500), json: async () => body }));
          });
        }) as never;
      },
    });
    return { doc: dom.window.document, posts, answers };
  }

  it('the button posts and shows the count', async () => {
    const { doc, posts, answers } = served();
    await settle();
    const b = doc.getElementById('build') as HTMLButtonElement;
    expect(b.textContent).toBe('BUILD SHOWCASE');
    // An outline button in the top line, not the accent fill.
    expect(b.closest('header.bar')).not.toBeNull();
    expect(b.className).not.toMatch(/keep/);
    b.click();
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('/report/demo-1/showcase?t=tok');
    expect(posts[0].init?.method).toBe('POST');
    expect(posts[0].init?.body).toBeUndefined();
    expect(b.disabled).toBe(true);
    // A second press while it builds asks for nothing more.
    b.click();
    expect(posts).toHaveLength(1);
    answers[0](true, { ok: true, chapters: 3, reviewed: true });
    await settle();
    expect(b.disabled).toBe(false);
    const said = doc.getElementById('built')!;
    expect(said.textContent).toMatch(/3 chapters/);
    expect(said.textContent).not.toMatch(/not reviewed/i);
    // Nothing kept: the top five, said so.
    b.click();
    answers[1](true, { ok: true, chapters: 5, reviewed: false });
    await settle();
    expect(said.textContent).toMatch(/5 chapters/);
    expect(said.textContent).toMatch(/not reviewed/i);
    // A failure says so in words.
    b.click();
    answers[2](false, {}, 500);
    await settle();
    expect(said.textContent).toMatch(/could not be built/);
    expect(b.disabled).toBe(false);
  });

  it('an empty scan answers in words', async () => {
    const { doc, answers } = served();
    await settle();
    (doc.getElementById('build') as HTMLButtonElement).click();
    answers[0](false, { error: 'This scan has no possibilities, so there is nothing to show.' }, 409);
    await settle();
    expect(doc.getElementById('built')!.textContent).toBe('This scan has no possibilities, so there is nothing to show.');
  });

  it('the file has no Build showcase button', () => {
    const html = reportPage({ mode: 'file', data: data([pick(0)]) });
    // The script still carries the label; the markup has no button.
    expect(html).not.toContain('id="build"');
    expect(html).not.toContain('id="built"');
  });
});

describe('reportPage: survey', () => {
  const survey = (picks: PickSummary[], over: Partial<ReportData> = {}): ReportData => data(picks, {
    kind: 'survey', id: 'survey-1',
    facts: {
      name: 'Test survey', date: '2026-12-01', tiles: 20, read: 18, failed: 2, engine: 'shape', minScore: 30, km2: '1.0 km2',
      possibilities: picks.length, strong: picks.filter((p) => p.score >= 60).length, top: 90, tooLarge: 0, reviewed: 1,
      areas: [
        { name: 'Spot 1', tiles: 12, read: 12, seconds: 180, state: 'done' },
        { name: 'Spot 2', tiles: 6, read: 6, seconds: 60, state: 'done' },
        { name: 'Spot 3', tiles: 2, read: 0, state: 'failed' },
      ],
    },
    ...over,
  });

  it('an area of one tile scanned in under a minute reads "1 tile · under 1 min"', () => {
    const d = survey([pick(0, { area: 0 })]);
    d.facts = { ...d.facts, areas: [{ name: 'Spot 1', tiles: 1, read: 1, seconds: 20, state: 'done' }, { name: 'Spot 2', tiles: 2, read: 2, seconds: 95, state: 'done' }] } as typeof d.facts;
    const { doc } = load(d);
    const areas = [...doc.querySelectorAll<HTMLElement>('#areas .area')].map((a) => a.querySelector('.at')?.textContent);
    expect(areas).toEqual(['1 tile · under 1 min', '2 tiles · 2 min']);
  });

  it('a survey page shows the tile total and one bar per area', () => {
    const picks = [pick(0, { area: 0, score: 72 }), pick(1, { area: 1, score: 50, decision: 'keep' })];
    const { doc } = load(survey(picks));
    const text = doc.body.textContent ?? '';
    expect(doc.getElementById('f-poss')?.textContent).toBe('18');
    for (const cap of ['TILES SCANNED', 'POSSIBILITIES', `SCORE ${STRONG_SCORE}+`, 'REVIEWED']) expect(text).toContain(cap);
    expect(text).not.toContain('TOO LARGE TO JUDGE');
    expect(doc.getElementById('s-poss')?.textContent).toBe('2');
    expect(doc.getElementById('s-strong')?.textContent).toBe('1');
    expect(doc.getElementById('s-rev')?.textContent).toBe('1');
    const areas = [...doc.querySelectorAll<HTMLElement>('#areas .area')];
    expect(doc.getElementById('areas')?.hidden).toBe(false);
    expect(areas).toHaveLength(3);
    expect(areas[0].textContent).toContain('Spot 1');
    expect(areas[0].textContent).toContain('12 tiles · 3 min');
    expect(areas[1].textContent).toContain('6 tiles · 1 min');
    // The bars are scaled to the largest area.
    const bars = areas.map((a) => a.querySelector<HTMLElement>('.abar i')!.style.width);
    expect(bars).toEqual(['100%', '50%', `${Math.round((2 / 12) * 10000) / 100}%`]);
    // The list rows carry the area name.
    expect(doc.querySelector(`#rows .row[data-id="${picks[0].id}"]`)!.textContent).toContain('Spot 1');
    expect(doc.querySelector(`#rows .row[data-id="${picks[1].id}"]`)!.textContent).toContain('Spot 2');
  });

  it('a scan page has no area rows', () => {
    const { doc } = load(data([pick(0)]));
    expect(doc.getElementById('areas')?.hidden).toBe(true);
    expect(doc.getElementById('f-poss')?.textContent).toBe('1');
  });

  it('on a survey the slider shows only with the selected pick and fades only its close-up', () => {
    const a = pick(0, { area: 0 }), b = pick(1, { area: 1 });
    const { dom, doc } = load(survey([a, b], { details: { [a.id]: detail(a, { aerial: JPEG }), [b.id]: detail(b) } }));
    expect(doc.getElementById('fadebar')?.hidden).toBe(true);
    expect((doc.getElementById('ov-aerial') as HTMLElement).hidden).toBe(true);
    choose(doc, a.id);
    const bar = doc.getElementById('fadebar')!;
    expect(bar.hidden).toBe(false);
    expect(bar.closest('#pick')).not.toBeNull();
    const fade = doc.getElementById('fade') as HTMLInputElement;
    fade.value = '30';
    fade.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(doc.querySelector<HTMLElement>('#pick .aerial')!.style.opacity).toBe('0.3');
    choose(doc, b.id);
    expect(doc.getElementById('fadebar')?.hidden).toBe(true);
  });
});

describe('KLSS on the report page', () => {
  it('heads a pick with its KLSS number, form, class and four figures, and footers the page', () => {
    const p = { ...pick(0), kla: 'KLA-26-0142-07', cls: 'B' as const };
    const d = data([p], { details: { [p.id]: detail(p) } });
    d.facts.klss = 'KLS-2026-0142';
    const { doc } = load(d);
    expect(doc.getElementById('klss')?.textContent).toBe('SCAN REPORT · KLS-2026-0142');
    expect(doc.querySelector('.kfoot')?.textContent).toContain('UNVERIFIED ANOMALY. DETECTED BY SHAPE ONLY.');
    expect(doc.querySelector('#rows .row')?.textContent).toContain('CLASS B');
    choose(doc, p.id);
    expect(doc.querySelector('#pick .kla')?.textContent).toBe('KLA-26-0142-07');
    const chips = [...doc.querySelectorAll('#pick .chips .k')].map((e) => e.textContent);
    expect(chips).toEqual(['FORM MD · MOUND OR DOME', 'CLASS B', `SCORE ${p.score} / 100`]);
    expect([...doc.querySelectorAll('#pick .ptile .cap')].map((e) => e.textContent)).toEqual(['ACROSS', 'HIGH', 'SCORE', 'CLASS']);
    expect(pickText(doc)).toContain('Class B: four of five diagnostic criteria pass');
  });

  it('falls back to the rank when a pick has no KLSS number', () => {
    const p = pick(0);
    const { doc } = load(data([p], { details: { [p.id]: detail(p) } }));
    choose(doc, p.id);
    expect(doc.querySelector('#pick .kla')?.textContent).toBe(`#${p.rank}`);
  });
});
