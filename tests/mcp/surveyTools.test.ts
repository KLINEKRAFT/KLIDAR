// @vitest-environment node
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { DecisionStore } from '../../mcp/decisions';
import { pickId } from '../../mcp/pickId';
import { areasLine, checksLine, createSurveyTools, readFailure, readSurveyFile } from '../../mcp/surveyTools';

const runner: TileRunner = async (tile) => {
  const lat = tile.core[3] - 300 / 111000, lng = tile.core[0] + 300 / (111000 * Math.cos((tile.core[3] * Math.PI) / 180));
  return { candidates: [{ lat, lng, outline: [[lng, lat]], score: 70, height_m: 1, diameter_m: 20, evidence: [], alt: 'Unknown' }], sources: ['S'] };
};
const FILE = JSON.stringify({ name: 'River bends', areas: [
  { name: 'Bend A', lat: 35.3, lng: -94.6, radius_m: 300 },
  { name: 'Bend B', lat: 35.4, lng: -94.6, radius_m: 300 },
  { name: 'Broken' },
] });

const setup = (file = FILE) => {
  const d = mkdtempSync(join(tmpdir(), 'klidar-survey-tools-'));
  const jobs = new JobManager(d, runner, { concurrency: 1, retries: 0 });
  const surveys = new SurveyManager(d, jobs);
  const readFile = vi.fn(async (p: string) => { if (p !== '/x/areas.json') throw new Error('That file could not be found or read on this Mac.'); return file; });
  const decisions = new DecisionStore(jobs);
  return { d, jobs, surveys, readFile, decisions, tools: createSurveyTools(surveys, jobs, { readFile, decisions }) };
};
const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? '').join('\n');

describe('survey tools', () => {
  it('previews the file without starting anything', async () => {
    const { tools, surveys, jobs } = setup();
    const r = await tools.import_survey.handler({ path: '/x/areas.json' });
    const t = textOf(r);
    expect(r.isError).toBeFalsy();
    expect(t).toMatch(/2 areas can be scanned: 2 tiles, about \d+ min/);
    expect(t).toMatch(/1 area was left out:\n- entry 3 \(Broken\): It needs a centre/);
    expect(t).toMatch(/Nothing has started/);
    expect(surveys.list()).toEqual([]);
    expect(jobs.list()).toEqual([]);
  });

  it('starts the survey when asked, then reports progress and one combined list', async () => {
    const { tools, surveys } = setup();
    const r = await tools.import_survey.handler({ path: '/x/areas.json', start: true, min_score: 55 });
    const id = /Started survey (\S+)\./.exec(textOf(r))![1];
    expect(textOf(r)).toMatch(/Everything is saved in .*surveys/);
    expect(textOf(r)).not.toContain('beside it');
    expect(surveys.get(id)!.minScore).toBe(55);
    await surveys.idle(id);

    const all = textOf(await tools.survey_status.handler({}));
    expect(all).toContain(`${id} (River bends): done. 2 areas: 2 done, 0 running, 0 waiting`);
    const one = textOf(await tools.survey_status.handler({ survey_id: id }));
    expect(one).toMatch(/2 of 2 tiles read\. 2 possibilities so far\./);
    expect(one).toMatch(/possibilities only/);

    const c = textOf(await tools.survey_candidates.handler({ survey_id: id }));
    expect(c).toMatch(/2 possibilities across 2 areas of River bends; showing 2\./);
    expect(c).toMatch(/#1 {2}score 70 {2}Bend A {2}\(job \S+, #1 there\)/);
    expect(c).toMatch(/#2 {2}score 70 {2}Bend B/);
    const md = readFileSync(join(surveys.folder(id), 'survey.md'), 'utf8');
    expect(md).toMatch(/\| 1 \| 70 \| Bend A \|/);
    expect(md).toMatch(/possibilities only/);
    expect(md).toMatch(/Do not dig/);
    expect(md).toMatch(/Keep this file private/);
  });

  it('survey_candidates shows each pick\'s decision from its own scan and filters by it', async () => {
    const { tools, surveys, decisions } = setup();
    const id = /Started survey (\S+)\./.exec(textOf(await tools.import_survey.handler({ path: '/x/areas.json', start: true })))![1];
    await surveys.idle(id);
    const [a, b] = surveys.candidates(id);
    expect(a.jobId).not.toBe(b.jobId);
    decisions.set(b.jobId, pickId(b.jobId, b), { decision: 'reject', reason: 'natural' });
    const all = textOf(await tools.survey_candidates.handler({ survey_id: id }));
    expect(all).toMatch(/^#2 .*decision: rejected \(natural knoll or terrace\)$/m);
    expect(all).not.toMatch(/^#1 .*decision:/m);
    const out = textOf(await tools.survey_candidates.handler({ survey_id: id, decision: 'reject' }));
    expect(out.match(/^#\d+/gm)).toEqual(['#2']);
    const none = textOf(await tools.survey_candidates.handler({ survey_id: id, decision: 'none' }));
    expect(none.match(/^#\d+/gm)).toEqual(['#1']);
  });

  it('answers with an error for a missing file, a bad file and an unknown survey', async () => {
    const { tools } = setup();
    const missing = await tools.import_survey.handler({ path: '/x/other.json', start: true });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toMatch(/could not be found/);
    const bad = setup('nope');
    expect(textOf(await bad.tools.import_survey.handler({ path: '/x/areas.json' }))).toMatch(/not valid JSON/);
    for (const name of ['survey_status', 'survey_candidates', 'cancel_survey', 'resume_survey']) {
      expect((await tools[name].handler({ survey_id: 'nope' })).isError).toBe(true);
    }
    expect(textOf(await tools.survey_status.handler({}))).toMatch(/No surveys yet/);
  });

  it('cancels and resumes through the tools', async () => {
    const { tools, surveys } = setup();
    const id = /Started survey (\S+)\./.exec(textOf(await tools.import_survey.handler({ path: '/x/areas.json', start: true })))![1];
    expect(textOf(await tools.cancel_survey.handler({ survey_id: id }))).toMatch(/Stopping/);
    await surveys.idle(id);
    expect(textOf(await tools.resume_survey.handler({ survey_id: id }))).toMatch(/Resumed/);
    await surveys.idle(id);
    expect(surveys.counts(id)).toMatchObject({ areas: 2, done: 2 });
  });
});

describe('readSurveyFile', () => {
  it('reads a .json file by full path and refuses other paths', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-read-'));
    writeFileSync(join(d, 'a.json'), '[1]');
    writeFileSync(join(d, 'a.txt'), '[1]');
    expect(await readSurveyFile(join(d, 'a.json'))).toBe('[1]');
    await expect(readSurveyFile(join(d, 'a.txt'))).rejects.toThrow(/\.json or \.geojson/);
    await expect(readSurveyFile('a.json')).rejects.toThrow(/full path/);
    // The error names the path it tried, so a wrong folder is easy to spot.
    await expect(readSurveyFile(join(d, 'missing.json'))).rejects.toThrow(new RegExp(`No file at ${join(d, 'missing.json')}`));
    await expect(readSurveyFile('~/klidar-no-such-file.json')).rejects.toThrow(new RegExp(`No file at ${join(homedir(), 'klidar-no-such-file.json')}`));
    expect(existsSync(join(d, 'a.json'))).toBe(true);
  });
});

describe('a file macOS will not let the connector read', () => {
  it('says it is blocked, not missing, and how to get round it', () => {
    const m = readFailure('/Users/x/Downloads/a.json', Object.assign(new Error('x'), { code: 'EPERM' }));
    expect(m).toMatch(/macOS did not allow/);
    expect(m).toMatch(/KLIDAR Reports/);
    expect(readFailure('/x/a.json', Object.assign(new Error('x'), { code: 'ENOENT' }))).toMatch(/No file at \/x\/a\.json/);
    expect(readFailure('/x/a.json', Object.assign(new Error('x'), { code: 'EISDIR' }))).toMatch(/could not be read/);
  });
});

describe('a stopped survey', () => {
  const c = { areas: 3, done: 0, running: 2, stopped: 0, waiting: 1, failed: 0, noLidar: 0, tiles: 3, tilesRead: 0, candidates: 0, skipped: {} };
  it('says the areas in hand are finishing and the rest were not started', () => {
    const t = areasLine('cancelled', c);
    expect(t).toMatch(/2 finishing the tile in hand/);
    expect(t).toMatch(/1 not started/);
    expect(t).not.toMatch(/running|waiting/);
    expect(areasLine('cancelled', { ...c, running: 0, stopped: 2 })).toMatch(/2 stopped/);
  });
  it('keeps the usual words while it runs', () => {
    expect(areasLine('running', c)).toMatch(/2 running, 1 waiting/);
  });
});

describe('look-alike checks that could not be reached', () => {
  it('names the check and how many tiles went without it', () => {
    expect(checksLine({})).toBe('');
    const t = checksLine({ roads: 1, wells: 2 });
    expect(t).toMatch(/roads \(1 tile\)/);
    expect(t).toMatch(/wells \(2 tiles\)/);
    expect(t).toMatch(/scores there can run high/i);
  });
});

describe('status details', () => {
  it('says how long a finished survey took', async () => {
    const { tools, surveys } = setup();
    const id = /Started survey (\S+)\./.exec(textOf(await tools.import_survey.handler({ path: '/x/areas.json', start: true })))![1];
    await surveys.idle(id);
    expect(textOf(await tools.survey_status.handler({ survey_id: id }))).toMatch(/possibilities so far\. Took \d+ s\./);
  });
});
