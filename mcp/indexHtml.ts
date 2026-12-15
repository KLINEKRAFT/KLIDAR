// The front page of the reports folder: every survey and scan on this Mac with a link to its report
// (the saved report.html, and the served report while the page server is up).
// One self-contained file. It shows names, dates and counts, never coordinates, and loads nothing
// from the internet.
import { existsSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Job, JobManager } from './jobs.js';
import type { Survey, SurveyManager } from './surveys.js';
import { ENGINE_VERSION } from '../src/scan/pipeline.js';
import type { LiveTarget } from './live/snapshot.js';

/** The address of a scan or survey's live view, or null while the live view server is not running. */
export type LiveUrl = (t: LiveTarget) => string | null;
/** The address of a scan's or survey's served report, or null while the page server is not running. */
export type ReportUrl = (id: string) => string | null;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const day = (iso: string) => iso.slice(0, 16).replace('T', ' ');

const CSS = `
:root{--bg:#0B0F14;--panel:#0E131A;--line:#263242;--text:#E6ECF3;--dim:#93A1B3;--accent:#D9E8FF}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 Geist,-apple-system,"Helvetica Neue",Arial,sans-serif}
.mono,td.n,th.n{font-family:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
.cap{font-family:"Geist Mono",ui-monospace,Menlo,monospace;text-transform:uppercase;letter-spacing:.08em;font-size:11px;color:var(--dim);margin:0}
.top,main{max-width:1040px;margin:0 auto;padding:20px 16px}
h1{font-size:28px;margin:6px 0 8px}h2{font-size:17px;margin:0 0 12px}h3{font-size:15px;margin:0}
.lede,.hint{color:var(--dim);max-width:75ch;margin:0}.hint{font-size:13px}
.panel{background:var(--panel);border:1px solid var(--line);padding:16px;margin:0 0 14px;clip-path:polygon(9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%,0 9px)}
.wrap{overflow-x:auto}
table{width:100%;min-width:980px;border-collapse:collapse;font-size:14px;table-layout:fixed}
col.d{width:150px}col.s{width:130px}col.t{width:70px}col.p{width:120px}col.b{width:60px}col.e{width:104px}col.r{width:170px}
td.d{font-family:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap}
th{text-align:left;font:500 11px "Geist Mono",ui-monospace,Menlo,monospace;text-transform:uppercase;letter-spacing:.06em;color:var(--dim);padding:6px 10px 6px 0;border-bottom:1px solid var(--line)}
td{padding:7px 10px 7px 0;border-bottom:1px solid var(--line);vertical-align:top}
td.n,th.n{text-align:right;white-space:nowrap}
tr:last-child td{border-bottom:0}
a{color:var(--accent)}
.old{color:var(--dim)}
.note{border:1px solid var(--line);padding:10px 12px;margin:14px 0 0;max-width:75ch;font-size:14px}
.survey{margin:0 0 18px}.survey:last-child{margin:0}
.head{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin:0 0 8px}
summary{cursor:pointer;font-size:17px;font-weight:600}
details[open] summary{margin-bottom:12px}
`;

interface Ctx { jobs: JobManager; root: string; liveUrl?: LiveUrl; reportUrl?: ReportUrl }

function link(ctx: Ctx, folder: string, file: string, label: string): string {
  if (!existsSync(join(folder, file))) return '';
  const href = relative(ctx.root, join(folder, file)).split(sep).map(encodeURIComponent).join('/');
  return `<a href="${href}">${label}</a>`;
}

/** A "Live view" link for a scan or survey that is still running, once the live view server is up. */
function liveLink(ctx: Ctx, t: LiveTarget, running: boolean): string {
  if (!running || !ctx.liveUrl) return '';
  const url = ctx.liveUrl(t);
  return url ? `<a href="${esc(url)}">Live view</a>` : '';
}

/** A "Review" link to a scan's served report, where decisions are saved, while the page server is up. */
function reviewLink(ctx: Ctx, id: string): string {
  const url = ctx.reportUrl?.(id);
  return url ? `<a href="${esc(url)}">Review</a>` : '';
}

/** A scan from an earlier engine is marked: its scores were worked out differently and do not compare with newer scans. */
const engineCell = (j: Job) => j.engine === ENGINE_VERSION ? `<td class="n">${esc(j.engine)}</td>` : `<td class="n"><span class="old" title="Scanned on an older engine; scores are not comparable with newer scans">${esc(j.engine)} old</span></td>`;

/** A survey's area scans pass live = false: the survey carries their link. */
function jobRow(ctx: Ctx, j: Job, name = j.name, live = true): string {
  const c = ctx.jobs.candidates(j.id);
  const state = j.state === 'cancelled' ? 'stopped' : j.failed.length ? `${j.state}, ${j.failed.length} unread` : (j.noLidar ?? 0) >= j.tiles ? 'no 1 m lidar' : j.state;
  const reports = [link(ctx, ctx.jobs.folder(j.id), 'report.html', 'Report'), reviewLink(ctx, j.id)].filter(Boolean).join(' ');
  const report = [reports || '<span class="hint">No report yet</span>', live ? liveLink(ctx, { kind: 'job', id: j.id }, j.state === 'running') : ''].filter(Boolean).join(' ');
  return `<tr><td class="d">${day(j.created)}</td><td>${esc(name)}</td><td>${esc(state)}</td><td class="n">${j.done.length}/${j.tiles}</td><td class="n">${c.length}</td><td class="n">${c.length ? c[0].score : ''}</td>${engineCell(j)}<td>${report}</td></tr>`;
}

const table = (rows: string[]) => `<div class="wrap"><table><colgroup><col class="d"><col><col class="s"><col class="t"><col class="p"><col class="b"><col class="e"><col class="r"></colgroup><thead><tr><th>Started</th><th>Name</th><th>State</th><th class="n">Tiles</th><th class="n">Possibilities</th><th class="n">Best</th><th class="n">Engine</th><th>Report</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

function surveyBlock(ctx: Ctx, surveys: SurveyManager, s: Survey): string {
  const c = surveys.counts(s.id);
  const rows = s.areas.map((a) => {
    const j = a.jobId ? ctx.jobs.get(a.jobId) : undefined;
    if (j) return jobRow(ctx, j, a.name, false);
    return `<tr><td class="d"></td><td>${esc(a.name)}</td><td>${a.error ? 'could not start' : 'not started'}</td><td class="n">0/${a.tiles}</td><td class="n"></td><td class="n"></td><td class="n"></td><td></td></tr>`;
  });
  const list = link(ctx, surveys.folder(s.id), 'survey.md', 'Combined list');
  // The survey's own report across every area: the saved survey.html, and the served one while the server is up.
  const file = link(ctx, surveys.folder(s.id), 'survey.html', 'Survey report');
  const url = ctx.reportUrl?.(s.id);
  const review = url ? `<a href="${esc(url)}">Review survey</a>` : '';
  return `<div class="survey"><div class="head"><h3>${esc(s.name)}</h3>${liveLink(ctx, { kind: 'survey', id: s.id }, s.state === 'running')}<span class="mono hint">${day(s.created)} · ${s.state === 'cancelled' ? 'stopped' : s.state} · ${c.areas} area${c.areas === 1 ? '' : 's'} · ${c.candidates} possibilit${c.candidates === 1 ? 'y' : 'ies'}</span>${file}${review}${list}</div>${table(rows)}</div>`;
}

export function buildIndexHtml(jobs: JobManager, surveys: SurveyManager, liveUrl?: LiveUrl, reportUrl?: ReportUrl): string {
  const ctx: Ctx = { jobs, root: jobs.dir, liveUrl, reportUrl };
  const all = surveys.list(true);
  const owned = new Set(all.flatMap((s) => s.areas.map((a) => a.jobId).filter((x): x is string => !!x)));
  const lone = jobs.list(true).filter((j) => !owned.has(j.id));
  const live = all.filter((s) => !s.archived), oldS = all.filter((s) => s.archived);
  const liveJ = lone.filter((j) => !j.archived), oldJ = lone.filter((j) => j.archived);
  const stale = jobs.list(true).filter((j) => j.engine !== ENGINE_VERSION).length;
  const none = (t: string) => `<p class="hint">${t}</p>`;
  const archive = [...oldS.map((s) => surveyBlock(ctx, surveys, s)), oldJ.length ? table(oldJ.map((j) => jobRow(ctx, j))) : ''].join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>KLIDAR reports</title>
<style>${CSS}</style>
</head>
<body>
<header class="top">
  <p class="cap">KLIDAR reports · saved on this Mac only</p>
  <h1>Scans and surveys</h1>
  <p class="lede">Everything listed here is a set of possibilities picked out of 1 m lidar by shape. None is a known or recorded site, and most turn out to be natural rises or modern earthwork. Keep this folder private, and do not dig or disturb the ground anywhere.</p>
  <p class="hint mono">Current engine ${esc(ENGINE_VERSION)}</p>${stale ? `
  <p class="note">${stale} scan${stale === 1 ? '' : 's'} ran on an older engine, marked "old" in the Engine column. Their scores were worked out differently and are not comparable with scans on engine ${esc(ENGINE_VERSION)}. Ask Claude to rescan one to bring it up to date; the old scan is kept.</p>` : ''}
</header>
<main>
  <section class="panel" id="surveys" aria-label="Surveys"><h2>Surveys</h2>${live.length ? live.map((s) => surveyBlock(ctx, surveys, s)).join('') : none('No surveys yet.')}</section>
  <section class="panel" id="scans" aria-label="Scans"><h2>Scans</h2>${liveJ.length ? table(liveJ.map((j) => jobRow(ctx, j))) : none('No single scans yet.')}</section>
  <section class="panel" id="archive" aria-label="Archive"><details><summary>Archive <span class="mono hint">${oldS.length} survey${oldS.length === 1 ? '' : 's'}, ${oldJ.length} scan${oldJ.length === 1 ? '' : 's'}</span></summary>${archive || none('Nothing archived.')}</details></section>
  <p class="hint">This page is rewritten by the KLIDAR connector. Moving or renaming the folders by hand breaks it; ask Claude to archive or delete scans instead.</p>
</main>
</body>
</html>
`;
}

/** Write index.html at the top of the reports folder and return its path. */
export function writeIndex(jobs: JobManager, surveys: SurveyManager, liveUrl?: LiveUrl, reportUrl?: ReportUrl): string {
  const file = join(jobs.dir, 'index.html');
  writeFileSync(file, buildIndexHtml(jobs, surveys, liveUrl, reportUrl));
  return file;
}
