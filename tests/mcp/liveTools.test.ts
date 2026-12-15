// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { JobManager, type TileRunner } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey } from '../../mcp/surveyFile';
import { createLiveTools } from '../../mcp/live/tools';
import type { LiveServer } from '../../mcp/live/server';
import type { LiveTarget } from '../../mcp/live/snapshot';
import { openCommand } from '../../mcp/openFile';

const FILE = { name: 'River bends', areas: [{ name: 'Bend A', lat: 35.3, lng: -94.6, radius_m: 300 }] };
const never: TileRunner = () => new Promise(() => {});
const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? '').join('\n');

function setup(runner: TileRunner = never) {
  const d = mkdtempSync(join(tmpdir(), 'klidar-live-tools-'));
  const jobs = new JobManager(d, runner, { concurrency: 1, retries: 0 });
  const surveys = new SurveyManager(d, jobs);
  const server: LiveServer = {
    port: 4321, token: 'tok', address: '127.0.0.1',
    url: (t: LiveTarget) => `http://127.0.0.1:4321/live/${t.id}?t=tok`,
    reportUrl: (id: string) => `http://127.0.0.1:4321/report/${id}?t=tok`,
    close: async () => {},
  };
  const ensureServer = vi.fn(async () => server);
  const open = vi.fn(async (_url: string) => {});
  const tools = createLiveTools({ jobs, surveys, ensureServer, open });
  const startSurvey = () => {
    const p = parseSurvey(JSON.stringify(FILE));
    if ('error' in p) throw new Error(p.error);
    return surveys.start(p.data);
  };
  return { jobs, surveys, server, ensureServer, open, tools, startSurvey };
}

describe('open_live_view', () => {
  it('is read-only and idempotent', () => {
    const { tools } = setup();
    expect(Object.keys(tools)).toEqual(['open_live_view']);
    expect(tools.open_live_view.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true });
  });

  it("opens the running survey's live view", async () => {
    const { tools, ensureServer, open, startSurvey } = setup();
    const s = startSurvey();
    const r = await tools.open_live_view.handler({});
    expect(r.isError).toBeUndefined();
    const url = `http://127.0.0.1:4321/live/${s.id}?t=tok`;
    expect(ensureServer).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(url);
    expect(textOf(r)).toBe(`Opened the live view of River bends. It updates by itself and is only reachable from this Mac: ${url}`);
  });

  it('opens a named scan by its job id', async () => {
    const { tools, open, jobs } = setup();
    const j = jobs.start({ west: -95, south: 35, east: -94.98, north: 35.001 }, { name: 'Lone scan' });
    if ('error' in j) throw new Error(j.error);
    const r = await tools.open_live_view.handler({ job_id: j.data.id });
    expect(open).toHaveBeenCalledWith(`http://127.0.0.1:4321/live/${j.data.id}?t=tok`);
    expect(textOf(r)).toContain('Lone scan');
  });

  it('says when there is nothing to show, without starting the server', async () => {
    const { tools, ensureServer, open } = setup();
    const r = await tools.open_live_view.handler({});
    expect(textOf(r)).toBe('There is no scan or survey to show yet.');
    expect(ensureServer).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('says when the id is unknown, without starting the server', async () => {
    const { tools, ensureServer, startSurvey } = setup();
    startSurvey();
    const r = await tools.open_live_view.handler({ survey_id: 'nope' });
    expect(textOf(r)).toBe('No survey or scan nope.');
    expect(ensureServer).not.toHaveBeenCalled();
  });

  it('falls back to giving the address when opening fails', async () => {
    const { tools, open, startSurvey } = setup();
    const s = startSurvey();
    open.mockRejectedValueOnce(new Error('no browser'));
    const r = await tools.open_live_view.handler({});
    expect(r.isError).toBeUndefined();
    expect(textOf(r)).toBe(`The live view is at http://127.0.0.1:4321/live/${s.id}?t=tok; open it in a browser on this Mac.`);
  });

  it('answers with a sentence, and does not throw, when the server cannot start', async () => {
    const { tools, ensureServer, startSurvey } = setup();
    startSurvey();
    ensureServer.mockRejectedValueOnce(new Error('listen EADDRINUSE'));
    const r = await tools.open_live_view.handler({});
    expect(r.isError).toBe(true);
    expect(textOf(r)).toMatch(/could not be started/);
    expect(textOf(r)).not.toMatch(/EADDRINUSE|tok/);
  });
});

describe('opening an address', () => {
  it('passes a live view address to the system opener as one argument', () => {
    const url = 'http://127.0.0.1:4321/live/s-1?t=abc&x=1';
    expect(openCommand('darwin', url)).toEqual(['open', [url]]);
    expect(openCommand('linux', url)).toEqual(['xdg-open', [url]]);
  });
});
