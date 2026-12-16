// The showcase's picks and data: which picks become chapters, each chapter's main doubt, and everything the
// page draws, gathered with the same per-pick work as the report (mcp/report/pick.ts).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Decision } from '../decisions.js';
import { readTileOverview, type Job, type JobCandidate } from '../jobs.js';
import { composeOverview } from '../overview.js';
import { encodePng } from '../png.js';
import { pickId } from '../pickId.js';
import { scrubEvidence } from '../review.js';
import { lookAlikeCell } from '../report.js';
import { kindOf, type CandidateKind } from '../../src/scan/kinds.js';
import { lookAlikeText } from '../../src/scan/altText.js';
import { STRONG_SCORE } from '../live/snapshot.js';
import type { Survey, SurveyCandidate } from '../surveys.js';
import { ENGINE_VERSION } from '../../src/scan/pipeline.js';
import { readCachedAerial } from '../aerial.js';
import type { PointPatch } from '../lidarPoints.js';
import { SHEET_TIMEOUT_MS, orNull } from '../tools.js';
import { classOf, type HeightPatch } from './data.js';
import { alternativesFor, criteriaFor, smallParts, type Alternative, type Criterion, type Klss, type KlssClass } from '../klss.js';
import { aerialOf, keepPoints, keptPoints, panelPngs, pickAerialUrl, readPickLidar } from './pick.js';
import { AERIAL_BUDGET_MS, type ReportDeps } from './tools.js';

export const MAX_CHAPTERS = 12;
const DEFAULT_PICKS = 5;
const MAX_REST = 24;
const MAX_EVIDENCE = 3;
const AT_ONCE = 3;
const HELD = 'Score held at 70';

export type PickRule = 'kept' | { min_score?: number; limit?: number; ranks?: number[] };

/** The scan has no possibilities, so there is nothing to show. */
export class ShowcaseEmpty extends Error {
  constructor() { super('This scan has no possibilities to show.'); this.name = 'ShowcaseEmpty'; }
}

const best = <T extends JobCandidate>(a: T, b: T) => b.score - a.score || a.rank - b.rank;

export function choosePicks<T extends JobCandidate>(cands: T[], decisionOf: (c: T) => Decision | undefined, rule?: PickRule): { picks: T[]; reviewed: boolean } {
  const sorted = [...cands].sort(best);
  if (rule && rule !== 'kept') {
    let out = sorted;
    if (rule.min_score !== undefined) out = out.filter((c) => c.score >= rule.min_score!);
    if (rule.ranks) out = out.filter((c) => rule.ranks!.includes(c.rank));
    const limit = Math.max(0, Math.min(MAX_CHAPTERS, Math.floor(rule.limit ?? MAX_CHAPTERS)));
    return { picks: out.slice(0, limit), reviewed: true };
  }
  const kept = sorted.filter((c) => decisionOf(c)?.decision === 'keep');
  if (kept.length) return { picks: kept.slice(0, MAX_CHAPTERS), reviewed: true };
  return { picks: sorted.slice(0, DEFAULT_PICKS), reviewed: false };
}

const percent = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);

export function mainDoubt(c: JobCandidate, d: Decision | undefined, given: string | undefined): string {
  if (d?.note) return d.note;
  if (given) return given;
  const kind = kindOf(c);
  const like = lookAlikeText(c.alt, kind);
  if (like) return `Flagged as a possible ${like.toLowerCase()}.`;
  // A ridge, ring or group says what it is; its doubt is in its own lines, not a weak score part.
  if (kind === 'ridge' || kind === 'ring' || kind === 'group') return '';
  const k = smallParts(c.components);
  if (k) {
    // The parts are fractions of their maxima, as the report page's score bars draw them.
    const platform = kind === 'platform';
    const parts: [string, number][] = [['Scales', k.persistence], [platform ? 'Flat-top match' : 'Dome match', k.match], [platform ? 'Solid footprint' : 'Roundness', k.roundness], ['Height', k.height]];
    let low = parts[0];
    for (const p of parts) if (p[1] < low[1]) low = p;
    return `${low[0]} is the weak part, at ${percent(low[1])}%.`;
  }
  return 'Too large to judge by shape alone.';
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A count in words for 0 to 999, first letter capitalised; larger counts in digits with thousands separators. */
export function wordsFor(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) return Math.round(n).toLocaleString('en-US');
  const under100 = (x: number) => (x < 20 ? ONES[x] : TENS[Math.floor(x / 10)] + (x % 10 ? `-${ONES[x % 10]}` : ''));
  const w = n < 100 ? under100(n) : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${under100(n % 100)}` : ''}`;
  return w[0].toUpperCase() + w.slice(1);
}

export interface Chapter {
  /** KLSS: the pick's number (when known), class, diagnostic criteria and alternative interpretations. */
  kla?: string; cls?: KlssClass; criteria?: Criterion[]; alts?: Alternative[];
  n: string; rank: number; score: number; held: boolean; d: number; h: number; alt: string; kind?: CandidateKind; evidence: string[]; doubt: string;
  ringFrac?: number; hillshade?: string; open?: string; contours?: string; aerial?: string; surface?: HeightPatch; points?: Omit<PointPatch, 'dataset'> & { dataset?: string }; coords?: [number, number];
}

export interface ShowcaseData {
  title: string; date: string; engine: string; sentence: string; hero: string;
  band: { possibilities: number; strong: number; top: number; tallest: number; widest: number; classAB?: number };
  /** The scan's or survey's KLSS number, when known. */
  klss?: string;
  chapters: Chapter[];
  rest: { rank: number; score: number; d: number; thumb?: string }[];
  ledger: { rank: number; score: number; d: number; h: number; alt: string }[];
  plate0: { image: string; marks: { n: number; fx: number; fy: number }[] };
  reviewed: boolean; coordinates: boolean;
  /** True for a survey's showcase, which says "survey" where a scan's says "scan". */
  survey?: boolean;
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
const pngUrl = (png: Uint8Array) => `data:image/png;base64,${b64(png)}`;
const jpegUrl = (jpg: Uint8Array) => `data:image/jpeg;base64,${b64(jpg)}`;
const tenth = (v: number) => Math.round(v * 10) / 10;

/** A hillshade the page server already kept for this pick; nothing is read from the lidar for it. */
function cachedThumb(folder: string, id: string): string | undefined {
  try {
    const f = join(folder, 'cache', id, 'hillshade.png');
    return existsSync(f) ? pngUrl(new Uint8Array(readFileSync(f))) : undefined;
  } catch { return undefined; }
}

/** Where each pick's files are and where it sits on the hero picture: what differs between a scan and a survey. */
interface Ground<T extends JobCandidate> {
  idOf(c: T): string;
  /** The folder of the scan the pick belongs to, where its aerial photo and cached pictures are kept. */
  folderOf(c: T): string;
  /** The pick's place on the hero picture, as fractions across and down. */
  place(c: T): { fx: number; fy: number };
}

/**
 * The showcase's data from a list of picks, best first by score. Shared by a scan and a survey: the chapters,
 * the rest, the ledger and the numbers band are built the same way, from each pick's own rank.
 */
async function assemble<T extends JobCandidate>(
  cands: T[], deps: ReportDeps, g: Ground<T>,
  o: { decisionOf: (c: T) => Decision | undefined; rule?: PickRule; doubts?: Record<string, string>; title: string; date: string; engine: string; hero: string; coordinates: boolean; klaOf?: (c: T) => string; klss?: string },
): Promise<ShowcaseData> {
  if (!cands.length) throw new ShowcaseEmpty();
  const { picks, reviewed } = choosePicks(cands, o.decisionOf, o.rule);
  const limit = deps.sheetTimeoutMs ?? SHEET_TIMEOUT_MS;
  const aerial = aerialOf(deps);
  const aerialBy = Date.now() + (deps.aerialBudgetMs ?? AERIAL_BUDGET_MS);

  // One chapter's pictures: the same reads as the report's pick detail. A pick that cannot be read still has its chapter.
  const gather = async (c: T, i: number): Promise<Chapter> => {
    const id = g.idOf(c), folder = g.folderOf(c);
    const ch: Chapter = {
      n: String(i + 1).padStart(2, '0'), rank: c.rank, score: c.score, held: c.evidence.some((l) => l.includes(HELD)),
      d: Math.round(c.diameter_m), h: tenth(c.height_m), alt: c.alt, ...(c.kind ? { kind: c.kind } : {}), evidence: c.evidence.slice(0, MAX_EVIDENCE).map(scrubEvidence),
      doubt: mainDoubt(c, o.decisionOf(c), o.doubts?.[id]),
      cls: classOf(c), criteria: criteriaFor(c.components, c.height_m, c.kind), alts: alternativesFor(c.components, c.alt, c.kind),
    };
    const kla = o.klaOf?.(c);
    if (kla) ch.kla = kla;
    const photo = (async (): Promise<Uint8Array | null> => {
      const kept = readCachedAerial(folder, id);
      if (kept) return kept;
      const left = aerialBy - Date.now();
      if (left <= 0) return null;
      try { return await orNull(aerial(folder, id, pickAerialUrl(c)), left); } catch { return null; }
    })();
    // The point cloud the review page or an earlier report kept is used as it is; otherwise it is read now and kept.
    const keptPts = keptPoints(folder, id);
    const pts = keptPts ? Promise.resolve(keptPts)
      : deps.points ? orNull(deps.points(c).then((p) => { if (p) keepPoints(folder, id, p); return p; }), limit).catch(() => null) : Promise.resolve(null);
    const [read, photoBytes, points] = await Promise.all([readPickLidar(c, deps, limit).catch(() => null), photo, pts]);
    if (read) {
      const pngs = panelPngs(read.panels.panels);
      ch.ringFrac = read.panels.win.ringFrac;
      ch.hillshade = pngUrl(pngs.hillshade);
      ch.open = pngUrl(pngs.open);
      ch.contours = pngUrl(pngs.contours);
      if (photoBytes) ch.aerial = jpegUrl(photoBytes);
      if (read.surface) ch.surface = read.surface;
    }
    if (points) {
      // The 3DEP project name usually holds a place name, so it stays out unless coordinates are asked for.
      const { dataset, ...rest } = points;
      ch.points = o.coordinates ? points : rest;
      void dataset;
    }
    if (o.coordinates) ch.coords = [c.lat, c.lng];
    return ch;
  };

  const chapters: Chapter[] = new Array(picks.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, picks.length) }, async () => {
    for (let i = next++; i < picks.length; i = next++) chapters[i] = await gather(picks[i], i);
  }));

  const chosen = new Set(picks);
  const rest = [...cands].sort(best).filter((c) => !chosen.has(c)).slice(0, MAX_REST).map((c) => {
    const thumb = cachedThumb(g.folderOf(c), g.idOf(c));
    return { rank: c.rank, score: c.score, d: Math.round(c.diameter_m), ...(thumb ? { thumb } : {}) };
  });

  const strong = cands.filter((c) => c.score >= STRONG_SCORE).length;
  return {
    title: o.title, date: o.date, engine: o.engine,
    sentence: `${wordsFor(cands.length)} ${cands.length === 1 ? 'rise' : 'rises'} picked by shape from 1 m lidar. ${strong} score ${STRONG_SCORE} or more.`,
    hero: o.hero,
    band: {
      possibilities: cands.length, strong, top: cands.reduce((m, c) => Math.max(m, c.score), 0),
      tallest: tenth(cands.reduce((m, c) => Math.max(m, c.height_m), 0)), widest: Math.round(cands.reduce((m, c) => Math.max(m, c.diameter_m), 0)),
      classAB: cands.filter((c) => { const k = classOf(c); return k === 'A' || k === 'B'; }).length,
    },
    ...(o.klss ? { klss: o.klss } : {}),
    chapters, rest,
    ledger: [...cands].sort((x, y) => x.rank - y.rank).map((c) => ({ rank: c.rank, score: c.score, d: Math.round(c.diameter_m), h: tenth(c.height_m), alt: lookAlikeCell(c) })),
    plate0: { image: o.hero, marks: picks.map((c, i) => ({ n: i + 1, ...g.place(c) })) },
    reviewed, coordinates: o.coordinates,
  };
}

export async function buildShowcaseData(
  job: Job, cands: JobCandidate[], folder: string, deps: ReportDeps,
  o: { decisions: Record<string, Decision>; rule?: PickRule; doubts?: Record<string, string>; title?: string; coordinates: boolean; klss?: Klss },
): Promise<ShowcaseData> {
  if (!cands.length) throw new ShowcaseEmpty();
  const a = job.area;
  const idOf = (c: JobCandidate) => pickId(job.id, c);
  const clean = composeOverview(job, cands, (i) => readTileOverview(folder, i), 30, false);
  const date = job.created.slice(0, 10);
  return assemble(cands, deps, {
    idOf, folderOf: () => folder,
    place: (c) => ({ fx: (c.lng - a.west) / (a.east - a.west), fy: (a.north - c.lat) / (a.north - a.south) }),
  }, {
    decisionOf: (c) => o.decisions[idOf(c)], rule: o.rule, doubts: o.doubts, coordinates: o.coordinates,
    title: o.title ?? (o.coordinates ? job.name : `Scan of ${date}`), date, engine: job.engine, hero: pngUrl(encodePng(clean)),
    ...(o.klss ? { klaOf: (c: JobCandidate) => o.klss!.pick(job.id, c.rank), klss: o.klss.scan(job.id) } : {}),
  });
}

/**
 * The showcase of a survey: the picks of every area, ranked as the survey ranks them (chapter ranks are the
 * overall ranks), with the survey map as the hero. Each pick's aerial photo and cached pictures stay in the
 * folder of its own scan (folderOf), as the survey report keeps them; without folderOf they go in `folder`.
 * `at` places a pick on the survey map for the folio's plate 0; `engine` names the engines of the area scans.
 */
export async function buildSurveyShowcaseData(
  s: Survey, picks: SurveyCandidate[], folder: string, deps: ReportDeps,
  o: {
    decisionOf: (c: SurveyCandidate) => Decision | undefined; rule?: PickRule; doubts?: Record<string, string>; title?: string; coordinates: boolean; hero: string;
    folderOf?: (jobId: string) => string; at?: (id: string) => { fx: number; fy: number } | undefined; engine?: string; klss?: Klss;
  },
): Promise<ShowcaseData> {
  if (!picks.length) throw new ShowcaseEmpty();
  // The survey's own ranking: each pick takes its overall rank, so a rule's ranks and the ledger read as the survey's list.
  const ranked = picks.map((c) => ({ ...c, rank: c.overall }));
  const scanRank = new Map(picks.map((c) => [pickId(c.jobId, c), c.rank] as const));
  // The pick id is made from the scan's own rank-free fields, so the survey's overall rank does not change it.
  const idOf = (c: SurveyCandidate) => pickId(c.jobId, c);
  const date = s.created.slice(0, 10);
  const data = await assemble(ranked, deps, {
    idOf, folderOf: (c) => (o.folderOf ? o.folderOf(c.jobId) : folder),
    place: (c) => o.at?.(idOf(c)) ?? { fx: 0.5, fy: 0.5 },
  }, {
    decisionOf: o.decisionOf, rule: o.rule, doubts: o.doubts, coordinates: o.coordinates,
    title: o.title ?? (o.coordinates ? s.name : `Survey of ${date}`), date, engine: o.engine ?? ENGINE_VERSION, hero: o.hero,
    ...(o.klss ? { klaOf: (c: SurveyCandidate) => o.klss!.pick(c.jobId, scanRank.get(idOf(c)) ?? c.rank), klss: o.klss.survey(s.id) } : {}),
  });
  return { ...data, survey: true };
}
