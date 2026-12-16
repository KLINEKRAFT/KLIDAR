// @vitest-environment node
import { createRequire } from 'node:module';
import { livePage } from '../../mcp/live/page';
import type { LiveProgress, LiveSnapshot, LiveTile } from '../../mcp/live/snapshot';

// jsdom ships without type declarations here, so it is loaded through require with the small surface used.
interface Dom { window: Window & typeof globalThis & { EventSource: unknown }; serialize(): string }
type JsdomCtor = new (html: string, o: { runScripts: 'dangerously'; url: string; beforeParse(w: Window & { EventSource: unknown; Date: DateConstructor }): void }) => Dom;
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: JsdomCtor };

type Listener = (e: { data: string }) => void;

/** Records every source the page opens; a test emits events on it by name. */
class FakeEventSource {
  static made: FakeEventSource[] = [];
  closed = false;
  private listeners = new Map<string, Listener[]>();
  constructor(readonly url: string) { FakeEventSource.made.push(this); }
  addEventListener(type: string, fn: Listener) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  close() { this.closed = true; }
  emit(type: string, data?: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn({ data: data === undefined ? '' : JSON.stringify(data) });
  }
}

const progress = (over: Partial<LiveProgress> = {}): LiveProgress => ({
  state: 'running', done: 1, total: 3, perMin: 2, minLeft: 1, runMs: 0, candidates: 0, strong: 0,
  areas: [{ name: 'Area one', tiles: 3, read: 1, state: 'running' }], ...over,
});

const tile = (idx: number, state: LiveTile['state']): LiveTile => ({ area: 0, idx, x: 0.1 + idx * 0.3, y: 0.1, w: 0.25, h: 0.25, state });

const snapshot = (over: Partial<LiveSnapshot> = {}): LiveSnapshot => ({
  id: 'demo-1', name: 'Demo', aspect: 0.5,
  tiles: [tile(0, 'waiting'), tile(1, 'scanning'), tile(2, 'done')],
  candidates: [], progress: progress(), ...over,
});

function load(name = 'Demo') {
  FakeEventSource.made = [];
  const html = livePage({ id: 'demo-1', token: 'tok', name });
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://127.0.0.1:4000/live/demo-1?t=tok',
    beforeParse(w) { w.EventSource = FakeEventSource; w.Date = Date; },
  });
  const doc = dom.window.document;
  const source = () => FakeEventSource.made[FakeEventSource.made.length - 1];
  return { html, dom, doc, source };
}

afterEach(() => { vi.useRealTimers(); });

describe('livePage', () => {
  it('has no external URLs', () => {
    const html = livePage({ id: 'demo-1', token: 'tok', name: 'Demo' });
    expect(html.replaceAll('http://www.w3.org/2000/svg', '')).not.toMatch(/https?:\/\//);
  });

  it('opens the event feed for its own survey with the token', () => {
    const { source } = load();
    expect(source().url).toBe('/live/demo-1/events?t=tok');
  });

  it('draws one group per tile from a snapshot and an image only for done tiles', () => {
    const { doc, source } = load();
    source().emit('snapshot', snapshot());
    expect(doc.querySelectorAll('g[id^="t-"]')).toHaveLength(3);
    const images = doc.querySelectorAll('image');
    expect(images).toHaveLength(1);
    expect(images[0].closest('g')?.id).toBe('t-0-2');
    expect(images[0].getAttribute('href')).toBe('/live/demo-1/tile/0/2.png?t=tok');
  });

  it('never asks for an image for a tile without lidar or one not yet read', () => {
    const { doc, source } = load();
    source().emit('snapshot', snapshot({ tiles: [tile(0, 'no-lidar'), tile(1, 'unread'), tile(2, 'waiting')] }));
    expect(doc.querySelectorAll('image')).toHaveLength(0);
  });

  it('a tile event changes only that tile', () => {
    const { doc, source } = load();
    source().emit('snapshot', snapshot());
    const before = doc.getElementById('t-0-0')!.innerHTML;
    source().emit('tile', { area: 0, idx: 1, state: 'done', candidates: [] });
    expect(doc.querySelector('#t-0-1 image')).not.toBeNull();
    expect(doc.getElementById('t-0-0')!.innerHTML).toBe(before);
    expect(doc.querySelectorAll('image')).toHaveLength(2);
  });

  it('draws candidates, larger and pinging when strong', () => {
    const { doc, source } = load();
    const small = (idx: number, state: LiveTile['state']): LiveTile => ({ ...tile(idx, state), w: 0.01, h: 0.01 });
    source().emit('snapshot', snapshot({
      tiles: [small(0, 'waiting'), small(1, 'scanning'), small(2, 'done')],
      candidates: [{ area: 0, tile: 2, x: 0.705, y: 0.105, score: 72, diameter_m: 20, height_m: 1, alt: 'natural rise' }],
    }));
    source().emit('tile', { area: 0, idx: 1, state: 'done', candidates: [{ area: 0, tile: 1, x: 0.405, y: 0.105, score: 40, diameter_m: 12, height_m: 0.5, alt: 'field mound' }] });
    const dots = [...doc.querySelectorAll('#cands circle.cdot')];
    expect(dots).toHaveLength(2);
    const strong = dots.find((c) => c.classList.contains('strong'))!;
    const weak = dots.find((c) => !c.classList.contains('strong'))!;
    // A tile 0.01 page units wide is 10 map units.
    expect(Number(strong.getAttribute('r'))).toBeCloseTo(0.62 * 10);
    expect(Number(weak.getAttribute('r'))).toBeCloseTo(0.34 * 10);
    // The strong find came with the snapshot, so it is drawn larger but still, with no ring.
    expect(doc.querySelectorAll('circle.ping')).toHaveLength(0);
    expect(strong.getAttribute('cx')).toBe('705');
  });

  it('caps candidate dots on big tiles', () => {
    const { doc, source } = load();
    source().emit('snapshot', snapshot({
      candidates: [
        { area: 0, tile: 2, x: 0.8, y: 0.2, score: 72, diameter_m: 20, height_m: 1, alt: '' },
        { area: 0, tile: 2, x: 0.7, y: 0.2, score: 30, diameter_m: 20, height_m: 1, alt: '' },
      ],
    }));
    const r = [...doc.querySelectorAll('#cands circle.cdot')].map((c) => Number(c.getAttribute('r'))).sort((a, b) => a - b);
    expect(r).toEqual([5, 9]);
  });

  it('shows the best three by score', () => {
    const { doc, source } = load();
    const c = (score: number) => ({ area: 0, tile: 2, x: 0.8, y: 0.2, score, diameter_m: 20, height_m: 1, alt: 'natural rise' });
    source().emit('snapshot', snapshot({ candidates: [c(41), c(88), c(12), c(63)] }));
    expect([...doc.querySelectorAll('#best .bs')].map((e) => e.textContent)).toEqual(['88', '63', '41']);
  });

  it('names the area and any look-alike under each of the best, and leaves out an unknown look-alike', () => {
    const { doc, source } = load();
    const c = (score: number, alt: string) => ({ area: 0, tile: 2, x: 0.8, y: 0.2, score, diameter_m: 20, height_m: 1, alt });
    source().emit('snapshot', snapshot({ candidates: [c(90, 'Unknown'), c(80, 'Possible effigy or linear earthwork'), c(70, '')] }));
    expect([...doc.querySelectorAll('#best .ba')].map((e) => e.textContent)).toEqual([
      'Area one', 'Area one', 'Area one',
    ]);
    expect(doc.getElementById('best')!.textContent).not.toContain('Unknown');
    expect(doc.getElementById('best')!.textContent).not.toContain('like ');
  });

  it('gives no look-alike for a ridge, ring or group, which carry their own name, and words a platform', () => {
    const { doc, source } = load();
    const c = (score: number, alt: string, kind?: string) => ({ area: 0, tile: 2, x: 0.8, y: 0.2, score, diameter_m: 20, height_m: 1, alt, ...(kind ? { kind } : {}) });
    source().emit('snapshot', snapshot({ candidates: [c(90, 'Possible ring or enclosure'), c(80, 'Group of rises'), c(70, 'Possible effigy or linear earthwork'), c(60, 'Pond dam', 'platform')] as never }));
    expect([...doc.querySelectorAll('#best .ba')].map((e) => e.textContent)).toEqual(['Area one', 'Area one', 'Area one']);
    expect([...doc.querySelectorAll('#best .bd')].map((e) => e.textContent)).toEqual([
      'Possible ring or enclosure, 20 m across', 'Group of rises, 20 m across', 'Possible effigy or linear earthwork, 20 m across',
    ]);
  });

  it('says it is pausing from the moment Pause is pressed until the state changes', async () => {
    const { dom, doc, source } = load();
    const fetch = vi.fn(() => Promise.resolve({ ok: true }));
    Object.assign(dom.window, { confirm: () => true, fetch });
    source().emit('snapshot', snapshot());
    const note = doc.getElementById('note')!;
    (doc.getElementById('ctl') as HTMLButtonElement).click();
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('Pausing after the tiles in hand.');
    await Promise.resolve(); await Promise.resolve();
    expect(note.textContent).toBe('Pausing after the tiles in hand.');
    // A lone scan finishes the tiles it has in hand before it reports itself paused.
    source().emit('tile', { area: 0, idx: 1, state: 'done', candidates: [] });
    source().emit('progress', progress({ done: 2 }));
    expect(note.hidden).toBe(false);
    source().emit('progress', progress({ state: 'cancelled' }));
    expect(note.hidden).toBe(true);
  });

  it('replaces the pausing note with the error when the pause fails', async () => {
    const { dom, doc, source } = load();
    Object.assign(dom.window, { confirm: () => true, fetch: vi.fn(() => Promise.reject(new Error('down'))) });
    source().emit('snapshot', snapshot());
    (doc.getElementById('ctl') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    expect(doc.getElementById('note')!.textContent).toBe('The connector did not answer.');
    expect((doc.getElementById('ctl') as HTMLButtonElement).disabled).toBe(false);
  });

  it('draws a snapshot still, and animates only what a tile event changes', () => {
    const { doc, source } = load();
    const strong = { area: 0, tile: 2, x: 0.8, y: 0.2, score: 72, diameter_m: 20, height_m: 1, alt: '' };
    source().emit('snapshot', snapshot({ candidates: [strong] }));
    expect(doc.querySelector('#t-0-2 image')!.classList.contains('land')).toBe(false);
    expect(doc.querySelectorAll('circle.pop')).toHaveLength(0);
    expect(doc.querySelectorAll('circle.ping')).toHaveLength(0);
    source().emit('tile', { area: 0, idx: 1, state: 'done', candidates: [{ ...strong, tile: 1, x: 0.5 }] });
    expect(doc.querySelector('#t-0-1 image')!.classList.contains('land')).toBe(true);
    expect(doc.querySelectorAll('circle.pop')).toHaveLength(1);
    expect(doc.querySelectorAll('circle.ping')).toHaveLength(1);
  });

  it('keeps unchanged tiles from an earlier snapshot instead of drawing them again', () => {
    const { doc, source } = load();
    source().emit('snapshot', snapshot());
    const image = doc.querySelector('#t-0-2 image');
    const waiting = doc.querySelector('#t-0-0 circle');
    // Mid-survey: tile 0 has started, tile 2 is unchanged, and a new area's tile appears.
    source().emit('snapshot', snapshot({ tiles: [tile(0, 'scanning'), tile(1, 'scanning'), tile(2, 'done'), { ...tile(3, 'waiting'), area: 1 }] }));
    expect(doc.querySelector('#t-0-2 image')).toBe(image);
    expect(doc.querySelector('#t-0-0 circle')).not.toBe(waiting);
    expect(doc.querySelector('#t-0-0 rect.scan')).not.toBeNull();
    expect(doc.querySelectorAll('g[id^="t-"]')).toHaveLength(4);
    expect(doc.querySelectorAll('image')).toHaveLength(1);
    // A tile the newer snapshot no longer has is taken away.
    source().emit('snapshot', snapshot({ tiles: [tile(0, 'waiting')] }));
    expect(doc.querySelectorAll('g[id^="t-"]')).toHaveLength(1);
  });

  it('Pause asks first and posts to its own pause route; Resume posts without asking', () => {
    const { dom, doc, source } = load();
    const confirm = vi.fn(() => false);
    const fetch = vi.fn(() => Promise.resolve({ ok: true }));
    Object.assign(dom.window, { confirm, fetch });
    source().emit('snapshot', snapshot());
    const btn = doc.getElementById('ctl') as HTMLButtonElement;
    btn.click();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    btn.click();
    expect(fetch).toHaveBeenCalledWith('/live/demo-1/pause?t=tok', { method: 'POST' });
    source().emit('progress', progress({ state: 'cancelled' }));
    confirm.mockClear();
    fetch.mockClear();
    btn.click();
    expect(confirm).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith('/live/demo-1/resume?t=tok', { method: 'POST' });
  });

  it('progress updates the percent', () => {
    const { doc, source } = load();
    source().emit('snapshot', snapshot());
    source().emit('progress', progress({ done: 3, total: 4 }));
    expect(doc.getElementById('pct')!.textContent).toBe('75');
  });

  it('labels the button from progress: Pause while running, Resume once paused', () => {
    const { doc, source } = load();
    source().emit('snapshot', snapshot());
    expect(doc.getElementById('ctl')!.textContent).toBe('Pause');
    source().emit('progress', progress({ state: 'cancelled' }));
    expect(doc.getElementById('ctl')!.textContent).toBe('Resume');
  });

  it('shows the stopped message on error and opens a new source after 10 s', () => {
    vi.useFakeTimers();
    const { doc, source } = load();
    const first = source();
    first.emit('snapshot', snapshot());
    first.emit('error');
    expect(first.closed).toBe(true);
    expect(doc.body.textContent).toContain('Connector stopped. Finds so far are kept.');
    expect(doc.getElementById('stopped')!.textContent).toContain('Trying again every 10 s.');
    // The port and token are kept across a restart, so the page finds the connector again by itself
    // when the scan is running; otherwise Claude opens it afresh.
    const stopped = doc.getElementById('stopped')!.textContent!;
    expect(stopped).toContain('It reconnects by itself when Claude Desktop is back with the scan running.');
    expect(stopped).toContain('If it does not, ask Claude to open the live view.');
    expect(stopped).not.toContain('open the live view again');
    // Nothing can be paused while the connector is gone, and the scan tiles stop moving.
    expect(doc.getElementById('ctl')!.hidden).toBe(true);
    expect(doc.body.getAttribute('data-state')).toBe('offline');
    // The last time left is not shown as if it were current.
    expect(doc.getElementById('sub')!.textContent).toBe('1 of 3 tiles \u00b7 connector stopped');
    expect(FakeEventSource.made).toHaveLength(1);
    vi.advanceTimersByTime(9_999);
    expect(FakeEventSource.made).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.made).toHaveLength(2);
    expect(source().url).toBe('/live/demo-1/events?t=tok');
    source().emit('snapshot', snapshot());
    expect(doc.getElementById('stopped')!.hidden).toBe(true);
    expect(doc.getElementById('ctl')!.textContent).toBe('Pause');
    expect(doc.getElementById('ctl')!.hidden).toBe(false);
  });

  it('escapes area names', () => {
    const { doc, source } = load('<b>x</b>');
    source().emit('snapshot', snapshot({ name: '<b>x</b>', progress: progress({ areas: [{ name: '<b>x</b>', tiles: 3, read: 1, state: 'running' }] }) }));
    expect([...doc.querySelectorAll('b')].filter((b) => b.textContent === 'x')).toHaveLength(0);
    expect(doc.body.textContent).toContain('<b>x</b>');
  });

  it('keeps the name out of script blocks', () => {
    const html = livePage({ id: 'demo-1', token: 'tok', name: '</script><script>alert(1)</script>' });
    expect(html).not.toContain('<script>alert(1)');
  });

  it('turns motion off for reduced motion', () => {
    expect(livePage({ id: 'demo-1', token: 'tok', name: 'Demo' })).toContain('prefers-reduced-motion: reduce');
  });

  describe('time running', () => {
    const clock = (doc: Document) => doc.getElementById('clock') as HTMLElement;
    const shown = (doc: Document) => (doc.getElementById('clock-v') as HTMLElement).textContent;

    it('shows nothing until the connector reports a running time', () => {
      const { doc, source } = load();
      expect(clock(doc).hidden).toBe(true);
      source().emit('snapshot', snapshot({ progress: progress({ state: 'cancelled', runMs: null }) }));
      expect(clock(doc).hidden).toBe(true);
    });

    it('shows minutes and seconds, then hours, and counts up each second', () => {
      vi.useFakeTimers();
      const { doc, source } = load();
      source().emit('snapshot', snapshot({ progress: progress({ runMs: 65_000 }) }));
      expect(clock(doc).hidden).toBe(false);
      expect(shown(doc)).toBe('1:05');
      vi.advanceTimersByTime(3_000);
      expect(shown(doc)).toBe('1:08');
      source().emit('progress', progress({ runMs: 3_725_000 }));
      expect(shown(doc)).toBe('1:02:05');
    });

    it('keeps the last time when paused or finished, and stops counting', () => {
      vi.useFakeTimers();
      const { doc, source } = load();
      source().emit('snapshot', snapshot({ progress: progress({ runMs: 10_000 }) }));
      vi.advanceTimersByTime(5_000);
      source().emit('progress', progress({ state: 'cancelled', runMs: null }));
      expect(shown(doc)).toBe('0:15');
      vi.advanceTimersByTime(60_000);
      expect(shown(doc)).toBe('0:15');
    });

    it('stops counting when the connector goes away and carries on from the new report', () => {
      vi.useFakeTimers();
      const { doc, source } = load();
      const first = source();
      first.emit('snapshot', snapshot({ progress: progress({ runMs: 20_000 }) }));
      vi.advanceTimersByTime(2_000);
      first.emit('error');
      vi.advanceTimersByTime(30_000);
      expect(shown(doc)).toBe('0:22');
      vi.advanceTimersByTime(10_000);
      const second = source();
      expect(second).not.toBe(first);
      second.emit('snapshot', snapshot({ progress: progress({ runMs: 1_000 }) }));
      expect(shown(doc)).toBe('0:01');
      vi.advanceTimersByTime(1_000);
      expect(shown(doc)).toBe('0:02');
    });
  });
});
