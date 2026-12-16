// @vitest-environment node
import { createRequire } from 'node:module';
import { alternativesFor, criteriaFor } from '../../mcp/klss';
import { showcasePage } from '../../mcp/report/showcasePage';
import type { Chapter, ShowcaseData } from '../../mcp/report/showcase';

// jsdom ships without type declarations here, so it is loaded through require with the small surface used.
interface Dom { window: Window & typeof globalThis }
type JsdomCtor = new (html: string, o: { runScripts: 'dangerously'; url: string; beforeParse?(w: Window & typeof globalThis): void }) => Dom;
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: JsdomCtor };

const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";
const GREY = 'data:image/png;base64,iVBORw0KGgo=';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

const chapter = (i: number, over: Partial<Chapter> = {}): Chapter => ({
  n: String(i + 1).padStart(2, '0'), rank: i + 1, score: 80 - i, held: false, d: 20 + i, h: 1.5, alt: 'Natural knoll',
  evidence: ['Round in plan', 'Domed in section'], doubt: 'Flagged as a possible natural knoll.',
  ringFrac: 0.4, hillshade: GREY, open: GREY, contours: GREY, aerial: JPEG, ...over,
});

const data = (chapters: Chapter[], over: Partial<ShowcaseData> = {}): ShowcaseData => ({
  title: 'Scan of 2026-12-01', date: '2026-12-01', engine: 'shape', sentence: 'Four rises picked by shape from 1 m lidar. 2 score 60 or more.', hero: GREY,
  band: { possibilities: 4, strong: 2, top: 80, tallest: 2.1, widest: 40 },
  chapters,
  rest: [{ rank: 4, score: 31, d: 18 }],
  ledger: [
    { rank: 1, score: 80, d: 20, h: 1.5, alt: 'Natural knoll' }, { rank: 2, score: 79, d: 21, h: 1.5, alt: 'Natural knoll' },
    { rank: 3, score: 44, d: 30, h: 2.1, alt: 'Pond dam' }, { rank: 4, score: 31, d: 18, h: 0.6, alt: 'Unknown' },
  ],
  plate0: { image: GREY, marks: chapters.map((_, i) => ({ n: i + 1, fx: 0.2 + i * 0.1, fy: 0.3 })) },
  reviewed: true, coordinates: false, ...over,
});

function load(d: ShowcaseData) {
  const html = showcasePage(d);
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://127.0.0.1/showcase.html', beforeParse(w) { w.HTMLCanvasElement.prototype.getContext = (() => null) as never; } });
  return { html, dom, doc: dom.window.document };
}

describe('showcasePage', () => {
  it('names the other picks after a scan or a survey', () => {
    expect(load(data([chapter(0)])).doc.querySelector('.also h2')?.textContent).toBe('ALSO ON THIS SCAN');
    expect(load(data([chapter(0)], { survey: true })).doc.querySelector('.also h2')?.textContent).toBe('ALSO ON THIS SURVEY');
  });

  it('one chapter per pick, numbered 01, 02', () => {
    const { doc } = load(data([chapter(0), chapter(1)]));
    const nums = [...doc.querySelectorAll('.chapter .num')].map((e) => e.textContent);
    expect(nums).toEqual(['01', '02']);
    const line = doc.querySelector('.chapter .line')?.textContent;
    expect(line).toBe('rank 1 · score 80 · look-alike: Natural knoll');
    expect(doc.body.textContent).toContain('THE MAIN DOUBT');
    for (const cap of ['OPENNESS', '0.25 M CONTOURS', '3D VIEW', 'AERIAL', 'ALSO ON THIS SCAN']) expect(doc.body.textContent).toContain(cap);
  });

  it('marks a held score in the chapter line', () => {
    const { doc } = load(data([chapter(0, { held: true })]));
    expect(doc.querySelector('.chapter .line')?.textContent).toBe('rank 1 · score 80, held · look-alike: Natural knoll');
  });

  it("dragging the swipe sets the aerial's clip", () => {
    const { doc, dom } = load(data([chapter(0)]));
    const range = doc.querySelector<HTMLInputElement>('.chapter .swipe input[type=range]')!;
    expect(range.value).toBe('50');
    range.value = '30';
    range.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const style = (doc.querySelector('.chapter .swipe img.aerial')!.getAttribute('style') ?? '').replace(/\b0px\b/g, '0');
    expect(style).toContain('clip-path: inset(0 0 0 30%)');
    expect(doc.querySelector<HTMLElement>('.chapter .swipe .handle')!.style.left).toBe('30%');
  });

  it('a chapter with no aerial has no range input', () => {
    const { doc } = load(data([chapter(0, { aerial: undefined }), chapter(1)]));
    const chs = doc.querySelectorAll('.chapter');
    expect(chs[0].querySelector('input[type=range]')).toBeNull();
    expect(chs[0].querySelector('.swipe img')).not.toBeNull();
    expect(chs[1].querySelector('input[type=range]')).not.toBeNull();
  });

  it('a chapter whose lidar could not be read still opens', () => {
    const { doc } = load(data([chapter(0, { hillshade: undefined, open: undefined, contours: undefined, aerial: undefined, ringFrac: undefined })]));
    expect(doc.querySelectorAll('.chapter')).toHaveLength(1);
    expect(doc.querySelector('.chapter input[type=range]')).toBeNull();
  });

  it('the Print version button switches the body to the folio', () => {
    const { doc } = load(data([chapter(0)]));
    expect(doc.body.getAttribute('data-view')).toBe('screen');
    const b = doc.getElementById('view-toggle')!;
    expect(b.textContent).toBe('Print version');
    b.click();
    expect(doc.body.getAttribute('data-view')).toBe('folio');
    b.click();
    expect(doc.body.getAttribute('data-view')).toBe('screen');
  });

  it('the print stylesheet names the folio rules', () => {
    const { doc } = load(data([chapter(0)]));
    const css = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('');
    expect(css).toContain('@media print');
    expect(css).toMatch(/@media print\{[^]*\.folio/);
  });

  it('the ledger lists every pick', () => {
    const { doc } = load(data([chapter(0), chapter(1)]));
    const rows = [...doc.querySelectorAll('.folio table.ledger tbody tr')];
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.querySelector('td')?.textContent)).toEqual(['1', '2', '3', '4']);
    expect(doc.querySelectorAll('.folio .plate0 .mark')).toHaveLength(2);
    expect(doc.querySelectorAll('.folio .plate.pick')).toHaveLength(2);
  });

  it('not reviewed shows NOT REVIEWED YET', () => {
    expect(load(data([chapter(0)], { reviewed: false })).doc.body.textContent).toContain('NOT REVIEWED YET');
    expect(load(data([chapter(0)])).doc.body.textContent).not.toContain('NOT REVIEWED YET');
  });

  it('the file has the strict policy and no http address', () => {
    const { html, doc } = load(data([chapter(0)]));
    expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toBe(POLICY);
    expect(html).not.toContain('http://');
    expect(html).not.toContain('https://');
  });

  it('prints coordinates only when they are in the data', () => {
    const off = load(data([chapter(0)]));
    expect(off.doc.querySelector('.chapter .ll')).toBeNull();
    expect(off.html).not.toContain('12.345');
    const on = load(data([chapter(0, { coords: [12.345678, -98.765432] })], { coordinates: true }));
    expect(on.doc.querySelector('.chapter .ll')?.textContent).toBe('12.34568, -98.76543');
    expect(on.doc.querySelector('.folio .pcap')?.textContent).toContain('12.34568, -98.76543');
  });

  it('the point view line leaves out a dataset name that is not in the data', () => {
    const { dom } = load(data([chapter(0)]));
    const PV = (dom.window as unknown as { PV: { line(p: object): string } }).PV;
    const line = PV.line({ n: 2, halfM: 75, year: 2018 });
    expect(line).not.toContain('undefined');
    expect(line).toContain('2018');
    expect(PV.line({ n: 2, halfM: 75, dataset: 'TEST_Lidar', year: 2018 })).toContain('TEST_Lidar (2018)');
  });

  it('escapes text from the data', () => {
    const { doc } = load(data([chapter(0, { doubt: '<b>bold</b>' })], { title: '<i>x</i>' }));
    expect(doc.querySelector('.chapter b')).toBeNull();
    expect(doc.querySelector('h1')?.textContent).toBe('<i>x</i>');
  });
});

describe('showcasePage: KLSS', () => {
  const full = { persistence: 1, match: 0.8, roundness: 0.8, height: 1, penalties: [{ label: 'Pond dam', weight: 0.1 }] };
  const klssChapter = chapter(0, { kla: 'KLA-26-0142-07', cls: 'B', criteria: criteriaFor(full, 1.4), alts: alternativesFor(full, 'Pond dam') });

  it('opens with the KLSS number and no headline sentence', () => {
    const { doc } = load(data([klssChapter], { klss: 'KLS-2026-0142', band: { possibilities: 4, strong: 2, top: 80, tallest: 2.1, widest: 40, classAB: 1 } }));
    const hero = doc.querySelector('.hero')!.textContent!;
    expect(hero).toContain('KLSS 1.0 · KLS-2026-0142 · SHOWCASE');
    expect(hero).not.toContain('Four rises picked by shape');
    expect([...doc.querySelectorAll('.band .fig .cap')].map((e) => e.textContent)).toEqual(['RISES MEASURED', 'SCORE 60+', 'CLASS A OR B', 'KEPT']);
    expect([...doc.querySelectorAll('.funnel .frn')].map((e) => e.textContent)).toEqual(['4', '2', '1', '1']);
    expect(doc.querySelector('.kfoot')?.textContent).toContain('UNVERIFIED ANOMALY. DETECTED BY SHAPE ONLY.');
  });

  it('heads a chapter with its KLSS number and lists its criteria and alternatives', () => {
    const { doc } = load(data([klssChapter]));
    const c = doc.querySelector('.chapter')!;
    expect(c.querySelector('.num')?.textContent).toBe('KLA-26-0142-07');
    expect(c.querySelector('.chip.on')?.textContent).toBe('CLASS B');
    expect([...c.querySelectorAll('.crit .code')].map((e) => e.textContent)).toEqual(['R1', 'S3', 'M1', 'C1', 'X1']);
    expect(c.querySelector('.crit .fail')?.textContent).toBe('FAIL');
    expect(c.querySelector('.alts')?.textContent).toContain('Pond dam');
  });

  it('keeps the chapter number when there is no KLSS number', () => {
    const { doc } = load(data([chapter(0)]));
    expect(doc.querySelector('.chapter .num')?.textContent).toBe('01');
    expect(doc.querySelector('.chapter .alts')).toBeNull();
  });
});
