// @vitest-environment node
import { mkdtempSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { JobManager, type TileRunner } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey } from '../../mcp/surveyFile';
import { buildIndexHtml } from '../../mcp/indexHtml';
import { jobReview, scrubEvidence, surveyReview } from '../../mcp/review';
import { createLibraryTools } from '../../mcp/libraryTools';
import { DecisionStore } from '../../mcp/decisions';
import { pickId } from '../../mcp/pickId';

// Nine tiles, so candidates at tile centres fall inside the box.
// Made-up ground: a small box with no known site in it.
const AREA = { west: -100.05, south: 30.0, east: -100.0, north: 30.045 };
const cand = (lat: number, lng: number) => ({
  lat, lng, outline: [[lng, lat]] as [number, number][], score: 71, height_m: 1.2, diameter_m: 22, alt: 'Roadside fill or spoil',
  evidence: ['Rises 1.2 m', 'Mapped road 12 m away (County Road 5)', 'State well record 30 m away: Oil well, active, ACME #1'],
  components: { persistence: 1, match: 0.8, roundness: 0.9, height: 1, penalties: [{ label: 'Roadside fill or spoil', weight: 0.25 }] },
});
/** One candidate at the tile's centre (inside a big box) and one 300 m in from its north-west corner (inside a small survey circle). */
const runner: TileRunner = async (tile) => ({
  candidates: [
    cand((tile.core[1] + tile.core[3]) / 2, (tile.core[0] + tile.core[2]) / 2),
    cand(tile.core[3] - 300 / 111000, tile.core[0] + 300 / (111000 * Math.cos((tile.core[3] * Math.PI) / 180))),
  ],
  sources: ['OK_Secret_Project_2019'], skipped: ['wells'],
});
const FILE = { name: 'River bends', areas: [{ name: 'Secret Farm', lat: 35.3, lng: -94.6, radius_m: 300 }, { name: 'Bend B', lat: 35.4, lng: -94.6, radius_m: 300 }] };

async function setup() {
  const d = mkdtempSync(join(tmpdir(), 'klidar-lib-'));
  const jobs = new JobManager(d, runner, { concurrency: 2, retries: 0 });
  const surveys = new SurveyManager(d, jobs);
  const lone = jobs.start(AREA, { name: 'Lone scan' });
  if ('error' in lone) throw new Error(lone.error);
  await jobs.idle(lone.data.id);
  const p = parseSurvey(JSON.stringify(FILE));
  if ('error' in p) throw new Error(p.error);
  const s = surveys.start(p.data);
  await surveys.idle(s.id);
  const open = vi.fn(async () => {});
  const decisions = new DecisionStore(jobs);
  return { d, jobs, surveys, lone: lone.data.id, survey: s.id, open, decisions, tools: createLibraryTools(jobs, surveys, { open, decisions }) };
}
const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? '').join('\n');
const COORD = /\d{2}\.\d{4,}/;

describe('index page', () => {
  it('marks scans from an older engine and says how many there are', async () => {
    const { jobs, surveys, lone } = await setup();
    const fresh = buildIndexHtml(jobs, surveys);
    expect(fresh).not.toContain('class="old"');
    expect(fresh).not.toMatch(/older engine/);
    jobs.get(lone)!.engine = '0.7.0';
    const html = buildIndexHtml(jobs, surveys);
    const scans = html.slice(html.indexOf('id="scans"'), html.indexOf('id="archive"'));
    expect(scans).toMatch(/class="old"[^>]*>0\.7\.0 old</);
    expect(html.slice(html.indexOf('id="surveys"'), html.indexOf('id="scans"'))).not.toContain('class="old"');
    expect(html).toMatch(/1 scan ran on an older engine/);
    expect(html).toMatch(/not comparable/);
  });

  it('lists surveys with their areas, lone scans apart, and links reports', async () => {
    const { d, jobs, surveys, lone } = await setup();
    writeFileSync(join(jobs.folder(lone), 'report.html'), '<html></html>');
    const html = buildIndexHtml(jobs, surveys);
    expect(html).toContain('River bends');
    expect(html).toContain('Secret Farm');
    expect(html).toContain(`href="${lone}/report.html"`);
    // A survey's area scans are shown under the survey, not again among the lone scans.
    const scans = html.slice(html.indexOf('id="scans"'), html.indexOf('id="archive"'));
    expect(scans).toContain('Lone scan');
    expect(scans).not.toContain('Secret Farm');
    expect(html).not.toMatch(COORD);
    expect(html).not.toMatch(/https?:/);
    expect(html).toMatch(/possibilit/i);
    expect(d).toBeTruthy();
  });

  it("links an area scan's report inside its survey folder", async () => {
    const { jobs, surveys, survey } = await setup();
    const area = surveys.get(survey)!.areas[0].jobId!;
    writeFileSync(join(jobs.folder(area), 'report.html'), '<html></html>');
    expect(buildIndexHtml(jobs, surveys)).toContain(`href="surveys/${survey}/areas/${area}/report.html"`);
    expect(surveys.archive(survey)).toEqual({ data: true });
    expect(buildIndexHtml(jobs, surveys)).toContain(`href="Archive/surveys/${survey}/areas/${area}/report.html"`);
  });

  it('puts archived scans in the archive section with a link that still works', async () => {
    const { jobs, surveys, lone } = await setup();
    writeFileSync(join(jobs.folder(lone), 'report.html'), '<html></html>');
    jobs.archive(lone);
    const html = buildIndexHtml(jobs, surveys);
    const archive = html.slice(html.indexOf('id="archive"'));
    expect(archive).toContain('Lone scan');
    expect(archive).toContain(`href="Archive/${lone}/report.html"`);
    expect(html.slice(html.indexOf('id="scans"'), html.indexOf('id="archive"'))).not.toContain('Lone scan');
  });
});

describe('review export', () => {
  it('takes road and well names out of evidence', () => {
    expect(scrubEvidence('Mapped road 12 m away (County Road 5)')).toBe('Mapped road 12 m away');
    expect(scrubEvidence('State well record 30 m away: Oil well, active, ACME #1')).toBe('State well record 30 m away');
    expect(scrubEvidence('Rises 1.2 m')).toBe('Rises 1.2 m');
  });

  it('carries scores and timings and no locations or names', async () => {
    const { jobs, surveys, lone, survey } = await setup();
    const one = JSON.stringify(jobReview(jobs.get(lone)!, jobs.candidates(lone), 'Scan'));
    const all = JSON.stringify(surveyReview(surveys.get(survey)!, jobs, surveys, false));
    for (const t of [one, all]) {
      expect(t).not.toMatch(COORD);
      expect(t).not.toMatch(/"lat"|"lng"|"outline"|"west"|"sources"|"ring"|"box"/);
      expect(t).not.toMatch(/County Road|ACME|OK_Secret|Secret Farm|Lone scan|lone-scan|secret-farm/);
      expect(t).toMatch(/"score":71/);
      expect(t).toMatch(/"engine"/);
      expect(t).toMatch(/"skipped":\{"wells":\d+\}/);
      expect(t).toMatch(/private/i);
    }
    expect(all).toMatch(/"Area 1"/);
    expect(JSON.stringify(surveyReview(surveys.get(survey)!, jobs, surveys, true))).toMatch(/Secret Farm/);
    const r = jobReview(jobs.get(lone)!, jobs.candidates(lone), 'Scan');
    expect(r.area_km2).toBeGreaterThan(0);
    expect(r.candidates[0]).toMatchObject({ rank: 1, score: 71, diameter_m: 22, height_m: 1.2, alt: 'Roadside fill or spoil' });
    expect(r.candidates[0].kind).toBeUndefined();
    const kinds = jobReview(jobs.get(lone)!, jobs.candidates(lone).map((c) => ({ ...c, kind: 'platform' as const })), 'Scan');
    expect(kinds.candidates[0].kind).toBe('platform');
    expect(r.candidates[0].setting).toBeUndefined();
    // The setting facts used for training: counts and gaps only, never a place.
    const setting = { wells_300m: 4, well_m: 62, mine_m: null };
    const withSetting = jobReview(jobs.get(lone)!, jobs.candidates(lone).map((c) => ({ ...c, setting })), 'Scan');
    expect(withSetting.candidates[0].setting).toEqual(setting);
  });
});

describe('library tools', () => {
  it('archives one scan, hides it, and brings it back', async () => {
    const { d, jobs, tools, lone } = await setup();
    expect(textOf(await tools.archive_scans.handler({ job_id: lone }))).toMatch(/Archived/);
    expect(jobs.get(lone)!.archived).toBe(true);
    expect(existsSync(join(d, 'index.html'))).toBe(true);
    expect(textOf(await tools.unarchive_scans.handler({ job_id: lone }))).toMatch(/back/i);
    expect(jobs.get(lone)!.archived).toBeUndefined();
  });

  it('will not archive or delete an area scan apart from its survey', async () => {
    const { surveys, tools, survey } = await setup();
    const id = surveys.get(survey)!.areas[0].jobId!;
    const a = await tools.archive_scans.handler({ job_id: id });
    expect(a.isError).toBe(true);
    expect(textOf(a)).toContain(survey);
    expect((await tools.delete_scans.handler({ job_id: id, confirm: true })).isError).toBe(true);
  });

  it('archives everything finished before a cut-off and leaves the rest', async () => {
    const { jobs, surveys, tools, lone, survey } = await setup();
    jobs.get(lone)!.created = new Date(Date.now() - 40 * 86400000).toISOString();
    const t = textOf(await tools.archive_scans.handler({ older_than_days: 30 }));
    expect(t).toMatch(/Archived 1/);
    expect(jobs.get(lone)!.archived).toBe(true);
    expect(surveys.get(survey)!.archived).toBeUndefined();
  });

  it('deletes only after confirm', async () => {
    const { jobs, surveys, tools, lone, survey } = await setup();
    const ask = await tools.delete_scans.handler({ job_id: lone });
    expect(textOf(ask)).toMatch(/confirm/i);
    expect(jobs.get(lone)).toBeTruthy();
    expect(textOf(await tools.delete_scans.handler({ job_id: lone, confirm: true }))).toMatch(/Deleted/);
    expect(jobs.get(lone)).toBeUndefined();
    await tools.delete_scans.handler({ survey_id: survey, confirm: true });
    expect(surveys.get(survey)).toBeUndefined();
  });

  it('needs exactly one thing to act on', async () => {
    const { tools, lone, survey } = await setup();
    expect((await tools.archive_scans.handler({})).isError).toBe(true);
    expect((await tools.archive_scans.handler({ job_id: lone, survey_id: survey })).isError).toBe(true);
    expect((await tools.review_export.handler({ job_id: 'nope' })).isError).toBe(true);
  });

  it('writes the index and opens it', async () => {
    const { d, tools, open } = await setup();
    await tools.open_index.handler({});
    expect(open).toHaveBeenCalledWith(join(d, 'index.html'));
  });

  it('writes review.json with a privacy note and no upload', async () => {
    const { jobs, surveys, tools, lone, survey } = await setup();
    const r = await tools.review_export.handler({ job_id: lone });
    expect(textOf(r)).toMatch(/private|privacy/i);
    expect(textOf(r)).toMatch(/not sent|nothing is sent|stays on this Mac/i);
    const f = join(jobs.folder(lone), 'review.json');
    expect(JSON.parse(readFileSync(f, 'utf8')).candidates).toHaveLength(jobs.candidates(lone).length);
    expect(jobs.candidates(lone).length).toBeGreaterThan(0);
    await tools.review_export.handler({ survey_id: survey });
    expect(JSON.parse(readFileSync(join(surveys.folder(survey), 'review.json'), 'utf8')).areas).toHaveLength(2);
  });

  it('says so when there is nothing to do, and asks for the right thing', async () => {
    const { jobs, tools, lone } = await setup();
    expect(textOf(await tools.unarchive_scans.handler({ job_id: lone }))).toMatch(/not archived/);
    await tools.archive_scans.handler({ job_id: lone });
    expect(textOf(await tools.archive_scans.handler({ job_id: lone }))).toMatch(/already archived/);
    expect(jobs.get(lone)!.archived).toBe(true);
    expect(textOf(await tools.archive_scans.handler({}))).toMatch(/job_id, a survey_id or older_than_days/);
    expect(textOf(await tools.unarchive_scans.handler({}))).toMatch(/Give a job_id or a survey_id/);
    expect(textOf(await tools.archive_scans.handler({ job_id: lone, survey_id: 'x' }))).toMatch(/not both/);
  });

  it('the review file carries decisions and no coordinates', async () => {
    const { jobs, surveys, tools, lone, survey, decisions } = await setup();
    const c = jobs.candidates(lone);
    decisions.set(lone, pickId(lone, c[0]), { decision: 'keep' });
    decisions.set(lone, pickId(lone, c[1]), { decision: 'reject', reason: 'pond' });
    decisions.set(lone, pickId(lone, c[2]), { decision: 'unsure', note: 'Look again in winter' });
    const areaJob = surveys.get(survey)!.areas[0].jobId!;
    const ac = jobs.candidates(areaJob);
    decisions.set(areaJob, pickId(areaJob, ac[0]), { decision: 'reject', reason: 'road' });
    await tools.review_export.handler({ job_id: lone });
    const raw = readFileSync(join(jobs.folder(lone), 'review.json'), 'utf8');
    const r = JSON.parse(raw);
    expect(r.candidates[0]).toMatchObject({ rank: 1, decision: 'keep' });
    expect(r.candidates[0].reason).toBeUndefined();
    expect(r.candidates[1]).toMatchObject({ rank: 2, decision: 'reject', reason: 'pond' });
    expect(r.candidates[2]).toMatchObject({ rank: 3, decision: 'unsure' });
    expect(r.candidates[3].decision).toBeUndefined();
    expect(raw).not.toMatch(COORD);
    expect(raw).not.toMatch(/"lat"|"lng"|Look again/);
    expect(r.candidates.some((x: { note?: string }) => 'note' in x)).toBe(false);
    await tools.review_export.handler({ survey_id: survey });
    const sv = JSON.parse(readFileSync(join(surveys.folder(survey), 'review.json'), 'utf8'));
    expect(sv.areas[0].candidates[0]).toMatchObject({ decision: 'reject', reason: 'road' });
    expect(JSON.stringify(sv)).not.toMatch(COORD);
  });

  it('a free-text reason is left out of review.json and kept in review-named.json', async () => {
    const { jobs, tools, lone, decisions } = await setup();
    const c = jobs.candidates(lone);
    decisions.set(lone, pickId(lone, c[0]), { decision: 'reject', reason: 'Cattle pen by the old barn', note: 'Owner said so' });
    await tools.review_export.handler({ job_id: lone });
    const plain = readFileSync(join(jobs.folder(lone), 'review.json'), 'utf8');
    expect(JSON.parse(plain).candidates[0]).toMatchObject({ decision: 'reject' });
    expect(JSON.parse(plain).candidates[0].reason).toBeUndefined();
    expect(plain).not.toMatch(/Cattle pen|Owner said/);
    await tools.review_export.handler({ job_id: lone, include_names: true });
    const named = JSON.parse(readFileSync(join(jobs.folder(lone), 'review-named.json'), 'utf8'));
    expect(named.candidates[0]).toMatchObject({ decision: 'reject', reason: 'Cattle pen by the old barn', note: 'Owner said so' });
  });

  it('keeps the named review file apart from the one without names', async () => {
    const { surveys, tools, survey } = await setup();
    await tools.review_export.handler({ survey_id: survey });
    const named = await tools.review_export.handler({ survey_id: survey, include_names: true });
    expect(textOf(named)).toContain('review-named.json');
    const plain = readFileSync(join(surveys.folder(survey), 'review.json'), 'utf8');
    expect(plain).not.toMatch(/Secret Farm/);
    expect(readFileSync(join(surveys.folder(survey), 'review-named.json'), 'utf8')).toMatch(/Secret Farm/);
  });
});

describe('index live view link', () => {
  /** A survey and a lone scan that stay running. */
  async function running() {
    const d = mkdtempSync(join(tmpdir(), 'klidar-live-index-'));
    const jobs = new JobManager(d, () => new Promise(() => {}), { concurrency: 2, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const lone = jobs.start(AREA, { name: 'Lone scan' });
    if ('error' in lone) throw new Error(lone.error);
    const p = parseSurvey(JSON.stringify(FILE));
    if ('error' in p) throw new Error(p.error);
    const s = surveys.start(p.data);
    return { d, jobs, surveys, lone: lone.data.id, survey: s.id };
  }
  const liveUrl = (t: { kind: string; id: string }) => `http://127.0.0.1:5000/live/${t.id}?t=abc`;

  it('links the live view only when the server is up', async () => {
    const { jobs, surveys, lone, survey } = await running();
    const without = buildIndexHtml(jobs, surveys);
    expect(without).not.toContain('Live view');
    expect(buildIndexHtml(jobs, surveys, () => null)).not.toContain('Live view');
    const html = buildIndexHtml(jobs, surveys, liveUrl);
    expect(html).toContain(`href="${liveUrl({ kind: 'survey', id: survey })}">Live view</a>`);
    expect(html).toContain(`href="${liveUrl({ kind: 'job', id: lone })}">Live view</a>`);
    // One link per running scan or survey: a survey's own area scan is shown through the survey.
    expect(html.match(/>Live view</g)).toHaveLength(2);
  });

  it('leaves finished and archived scans without a link', async () => {
    const { d, jobs, surveys, lone } = await setup();
    expect(buildIndexHtml(jobs, surveys, liveUrl)).not.toContain('Live view');
    jobs.archive(lone);
    expect(buildIndexHtml(jobs, surveys, liveUrl)).not.toContain('Live view');
    expect(d).toBeTruthy();
  });

  it('the index links to the served report while the server is up', async () => {
    const { jobs, surveys, lone, survey } = await setup();
    writeFileSync(join(jobs.folder(lone), 'report.html'), '<html></html>');
    const reportUrl = (id: string) => `http://127.0.0.1:5000/report/${id}?t=abc`;
    const down = buildIndexHtml(jobs, surveys, undefined, () => null);
    expect(down).not.toContain('/report/');
    expect(down).toContain(`href="${lone}/report.html"`);
    const html = buildIndexHtml(jobs, surveys, undefined, reportUrl);
    expect(html).toContain(`href="${reportUrl(lone)}">Review</a>`);
    // The saved file keeps its own link beside the served one.
    expect(html).toContain(`href="${lone}/report.html">Report</a>`);
    // Each of a survey's area scans has its own served report, where its decisions are saved.
    const areaJob = surveys.get(survey)!.areas[0].jobId!;
    expect(html).toContain(`href="${reportUrl(areaJob)}">Review</a>`);
    expect(html).not.toMatch(COORD);
  });

  it("a survey's row links to its served report and to survey.html when it exists", async () => {
    const { jobs, surveys, survey } = await setup();
    const reportUrl = (id: string) => `http://127.0.0.1:5000/report/${id}?t=abc`;
    const before = buildIndexHtml(jobs, surveys, undefined, reportUrl);
    expect(before).toContain(`href="${reportUrl(survey)}">Review survey</a>`);
    expect(before).not.toContain('survey.html');
    writeFileSync(join(surveys.folder(survey), 'survey.html'), '<html></html>');
    const html = buildIndexHtml(jobs, surveys, undefined, reportUrl);
    expect(html).toContain(`href="surveys/${survey}/survey.html">Survey report</a>`);
    expect(buildIndexHtml(jobs, surveys, undefined, () => null)).not.toContain('Review survey');
  });

  it('keeps the link whenever the library tools rewrite the index', async () => {
    const { d, jobs, surveys, survey } = await running();
    const open = vi.fn(async () => {});
    const tools = createLibraryTools(jobs, surveys, { open, liveUrl });
    await tools.open_index.handler({});
    expect(readFileSync(join(d, 'index.html'), 'utf8')).toContain(liveUrl({ kind: 'survey', id: survey }));
    // archive_scans rewrites the index through its own path.
    writeFileSync(join(d, 'index.html'), '');
    await tools.archive_scans.handler({ older_than_days: 99999 });
    expect(readFileSync(join(d, 'index.html'), 'utf8')).toContain('Live view');
  });
});
