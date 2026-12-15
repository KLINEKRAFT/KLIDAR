// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner, type TileOutcome } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey } from '../../mcp/surveyFile';
import { LiveHub, type LiveEvent } from '../../mcp/live/hub';
import { buildSnapshot } from '../../mcp/live/snapshot';
import type { HuntTile } from '../../src/hunt/tiles';

const centre = (t: HuntTile): [number, number] => [(t.core[0] + t.core[2]) / 2, (t.core[1] + t.core[3]) / 2];
const overview = { gray: new Uint8Array(4), w: 2, h: 2, factor: 2, win: { x0: 0, y0: 0, w: 2, h: 2, zone: 15 } };

/** One candidate per tile and an overview, unless told otherwise. */
const quick = (withOverview = true): TileRunner => async (t): Promise<TileOutcome> => {
  const [lng, lat] = centre(t);
  return { candidates: [{ lat, lng, outline: [[lng, lat]], score: 70, height_m: 1.2, diameter_m: 18, evidence: [], alt: 'Unknown' }], sources: ['S'], ...(withOverview ? { overview } : {}) };
};

/** A runner whose tiles each wait for release(), so events can be seen one tile at a time. */
const stepped = () => {
  const waiting: (() => void)[] = [];
  const run: TileRunner = (t, o) => new Promise<TileOutcome>((resolve) => {
    waiting.push(() => { void quick()(t, o).then(resolve); });
  });
  return { run, release: () => waiting.shift()?.(), count: () => waiting.length };
};

/** A runner that waits until released. */
const held = () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const run: TileRunner = async (t, o) => { await gate; return quick()(t, o); };
  return { run, release };
};

const setup = (runner: TileRunner, areasAtOnce?: number, concurrency = 1) => {
  const d = mkdtempSync(join(tmpdir(), 'klidar-live-hub-'));
  const jobs = new JobManager(d, runner, { concurrency, retries: 0 });
  const surveys = new SurveyManager(d, jobs, areasAtOnce ? { areasAtOnce } : {});
  const hub = new LiveHub(jobs, surveys);
  return { jobs, surveys, hub };
};

const parse = (areas: unknown[]) => {
  const r = parseSurvey(JSON.stringify({ name: 'S', areas }));
  if ('error' in r) throw new Error(r.error);
  return r.data;
};
const circle = (name: string, lat: number) => ({ name, lat, lng: -94.6, radius_m: 300 });
/** A box two tiles wide and one tile high. */
const TWO = { west: -95, south: 35, east: -94.98, north: 35.001 };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const types = (events: LiveEvent[]) => events.map((e) => e.type === 'tile' ? `tile:${e.data.state}` : e.type);

describe('live hub', () => {
  it('sends a snapshot on subscribe', async () => {
    // The snapshot carries how long the scan has run, so the clock is held still to compare two builds.
    vi.useFakeTimers({ toFake: ['Date'] });
    const h = held();
    const { jobs, surveys, hub } = setup(h.run);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    const got: LiveEvent[] = [];
    hub.subscribe({ kind: 'job', id: r.data.id }, (e) => got.push(e));
    expect(got).toHaveLength(1);
    expect(got[0]).toEqual({ type: 'snapshot', data: buildSnapshot({ kind: 'job', id: r.data.id }, jobs, surveys) });
    vi.useRealTimers();
    h.release();
    await jobs.idle(r.data.id);
  });

  it('sends scanning, then done and progress, for a tile', async () => {
    const s = stepped();
    const { jobs, hub } = setup(s.run);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    const got: LiveEvent[] = [];
    hub.subscribe({ kind: 'job', id: r.data.id }, (e) => got.push(e));
    // The first tile was already scanning when the page arrived, so it is in the snapshot.
    s.release();
    await tick();
    s.release();
    await jobs.idle(r.data.id);
    // snapshot, tile 0 done + progress, tile 1 scanning, tile 1 done + progress, then the stop's progress.
    expect(types(got)).toEqual(['snapshot', 'tile:done', 'progress', 'tile:scanning', 'tile:done', 'progress', 'progress']);
    const tiles = got.filter((e) => e.type === 'tile').map((e) => (e.type === 'tile' ? e.data : null)!);
    expect(tiles.every((t) => t.area === 0)).toBe(true);
    expect(tiles[1].idx).toBe(tiles[2].idx);
    expect(tiles[0].idx).not.toBe(tiles[1].idx);
    const last = got[got.length - 1];
    expect(last.type === 'progress' && last.data).toMatchObject({ state: 'done', done: 2, total: 2 });
  });

  it('projects the candidates of a finished tile and never sends latitude or longitude', async () => {
    const { jobs, hub } = setup(quick());
    const got: LiveEvent[] = [];
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    hub.subscribe({ kind: 'job', id: r.data.id }, (e) => got.push(e));
    await jobs.idle(r.data.id);
    const done = got.filter((e) => e.type === 'tile' && e.data.state === 'done');
    expect(done.length).toBeGreaterThan(0);
    for (const e of got) if (e.type === 'tile') {
      for (const c of e.data.candidates) {
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.x).toBeLessThanOrEqual(1);
        expect(c.tile).toBe(e.data.idx);
        expect(c.area).toBe(e.data.area);
      }
    }
    expect(JSON.stringify(got)).not.toMatch(/"(lat|lng|lon|latitude|longitude)"/);
    expect(JSON.stringify(got)).not.toMatch(/-9[45]\.\d{3}/);
  });

  it('a done tile with no saved overview is sent as no-lidar', async () => {
    const { jobs, hub } = setup(quick(false));
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    const got: LiveEvent[] = [];
    hub.subscribe({ kind: 'job', id: r.data.id }, (e) => got.push(e));
    await jobs.idle(r.data.id);
    const states = got.flatMap((e) => (e.type === 'tile' && e.data.state !== 'scanning' ? [e.data.state] : []));
    expect(states.length).toBeGreaterThan(0);
    expect(states.every((s) => s === 'no-lidar')).toBe(true);
  });

  it('a newly started survey area brings a fresh snapshot', async () => {
    const s = stepped();
    const { jobs, surveys, hub } = setup(s.run, 1);
    const sv = surveys.start(parse([circle('First', 35.3), circle('Second', 35.4)]));
    const got: LiveEvent[] = [];
    hub.subscribe({ kind: 'survey', id: sv.id }, (e) => got.push(e));
    const first = got[0];
    expect(first.type === 'snapshot' && first.data.tiles.map((t) => t.state)).toEqual(['scanning', 'waiting']);
    s.release();
    await tick();
    // Area one finished, so the second area began: a snapshot, not a tile event.
    expect(types(got)).toEqual(['snapshot', 'tile:done', 'progress', 'progress', 'snapshot']);
    const fresh = got[got.length - 1];
    expect(fresh.type === 'snapshot' && fresh.data.tiles.map((t) => t.state)).toEqual(['done', 'scanning']);
    // The second area's own tile events follow as usual.
    s.release();
    await surveys.idle(sv.id);
    expect(types(got).slice(5)).toEqual(['tile:done', 'progress', 'progress']);
    const tile = got.find((e, i) => i >= 5 && e.type === 'tile');
    expect(tile && tile.type === 'tile' && tile.data.area).toBe(1);
    void jobs;
  });

  it('two subscribers both get events; unsubscribing one stops its events and clients() drops from 2 to 1', async () => {
    const s = stepped();
    const { jobs, hub } = setup(s.run);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    const target = { kind: 'job', id: r.data.id } as const;
    const a: LiveEvent[] = [], b: LiveEvent[] = [];
    const offA = hub.subscribe(target, (e) => a.push(e));
    hub.subscribe(target, (e) => b.push(e));
    expect(hub.clients()).toBe(2);
    s.release();
    await tick();
    expect(types(a)).toEqual(types(b));
    expect(a.length).toBeGreaterThan(1);
    offA();
    offA();
    expect(hub.clients()).toBe(1);
    const seen = a.length;
    s.release();
    await jobs.idle(r.data.id);
    expect(a).toHaveLength(seen);
    expect(b.length).toBeGreaterThan(seen);
  });

  it('events for another survey or scan are not sent', async () => {
    const hOther = held();
    const { jobs, surveys, hub } = setup(hOther.run, 2);
    const mine = surveys.start(parse([circle('Mine', 35.3)]));
    const other = surveys.start(parse([circle('Other', 36.3)]));
    const lone = jobs.start(TWO, { name: 'Lone' });
    if ('error' in lone) throw new Error(lone.error);
    const onSurvey: LiveEvent[] = [], onLone: LiveEvent[] = [];
    hub.subscribe({ kind: 'survey', id: mine.id }, (e) => onSurvey.push(e));
    hub.subscribe({ kind: 'job', id: lone.data.id }, (e) => onLone.push(e));
    hOther.release();
    await Promise.all([surveys.idle(mine.id), surveys.idle(other.id), jobs.idle(lone.data.id)]);
    // Everything about the survey is about its own area, and nothing from the others leaks in.
    const tilesOnSurvey = onSurvey.filter((e) => e.type === 'tile');
    expect(tilesOnSurvey).toHaveLength(1);
    const own = surveys.get(mine.id)!.areas[0].jobId;
    expect(own).toBeTruthy();
    const loneTiles = onLone.filter((e) => e.type === 'tile');
    // The lone job has two tiles: one may be in the snapshot already, the rest arrive as events.
    expect(loneTiles.length).toBeGreaterThan(0);
    expect(loneTiles.length).toBeLessThanOrEqual(4);
    for (const e of onLone) if (e.type === 'progress') expect(e.data.total).toBe(2);
    for (const e of onSurvey) if (e.type === 'progress') expect(e.data.total).toBe(1);
  });

  it('a send that throws does not stop other subscribers or the scan', async () => {
    const { jobs, hub } = setup(quick());
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good: LiveEvent[] = [];
    let first = true;
    hub.subscribe({ kind: 'job', id: r.data.id }, () => { if (first) { first = false; return; } throw new Error('socket closed'); });
    hub.subscribe({ kind: 'job', id: r.data.id }, (e) => good.push(e));
    await jobs.idle(r.data.id);
    expect(jobs.get(r.data.id)!.state).toBe('done');
    expect(jobs.get(r.data.id)!.done).toHaveLength(2);
    expect(types(good).filter((t) => t === 'tile:done').length + types(good).filter((t) => t === 'snapshot').length).toBeGreaterThan(1);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
