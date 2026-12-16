// The written report for a finished (or partly finished) area scan. Every candidate is a possibility.
import { smallParts } from './klss.js';
import { areaKm2 } from '../src/hunt/tiles.js';
import type { Job, JobCandidate } from './jobs.js';
import { kindOf, type CandidateKind } from '../src/scan/kinds.js';
import { lookAlikeText, measureLine, titleFor } from '../src/scan/altText.js';
import { lawsFor, stateFor, STATE_NAME } from './laws.js';

const f5 = (n: number) => n.toFixed(5);

const pc = (v: number) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;

/** A score's parts in percent, with what was taken off; empty for large rises, which have none. */
export function partsLine(c: Pick<JobCandidate, 'components'>): string {
  const k = smallParts(c.components);
  if (!k) return '';
  const off = k.penalties.map((p) => `${p.label} -${Math.round(p.weight * 100)}`);
  return `scales ${pc(k.persistence)}, dome ${pc(k.match)}, round ${pc(k.roundness)}, height ${pc(k.height)}${k.ditch ? `, ring ditch ${pc(k.ditch)}` : ''}${off.length ? `; taken off: ${off.join(', ')}` : ''}`;
}

/** Area for people: two decimals under 1 km2, one under 10, whole numbers above. */
export const fmtKm2 = (k: number): string => (k < 1 ? k.toFixed(2) : k < 10 ? k.toFixed(1) : String(Math.round(k)));

type Described = { alt: string; kind?: CandidateKind; diameter_m: number; height_m: number };

/** True for a ridge, ring or group: its label is its own name, not a look-alike. */
export const ownName = (c: Pick<Described, 'alt' | 'kind'>): boolean => ['ridge', 'ring', 'group'].includes(kindOf(c));

/** The look-alike as a report words it: the label, or 'none'. */
export const lookAlikeWord = (c: Pick<Described, 'alt' | 'kind'>): string => lookAlikeText(c.alt, kindOf(c)) || 'none';

/**
 * What a pick is and its size, then its look-alike. A rise or large rise reads as before; a platform, ridge,
 * ring or group leads with its title and its own size line, and a ridge, ring or group has no look-alike.
 */
/** A table's look-alike cell: the look-alike or 'none', and for a ridge, ring or group its own name. */
export const lookAlikeCell = (c: Pick<Described, 'alt' | 'kind'>): string => (ownName(c) ? titleFor(c.alt, kindOf(c)) : lookAlikeWord(c));

export function describeLine(c: Described): string {
  const kind = kindOf(c);
  const like = `look-alike: ${lookAlikeWord(c)}`;
  if (kind === 'mound' || kind === 'large') return `${Math.round(c.diameter_m)} m across, ${c.height_m.toFixed(1)} m high  ${like}`;
  const size = `${titleFor(c.alt, kind)}, ${measureLine(c.alt, Math.round(c.diameter_m), Math.round(c.height_m * 10) / 10, kind)}`;
  return ownName(c) ? size : `${size}  ${like}`;
}

export function candidateLine(c: JobCandidate): string {
  const parts = partsLine(c);
  return `#${c.rank}  score ${c.score}  ${f5(c.lat)}, ${f5(c.lng)}  ${describeLine(c)}${parts ? `  score parts: ${parts}` : ''}  evidence: ${c.evidence.join('; ') || 'none listed'}`;
}

export function buildReport(job: Job, cands: JobCandidate[], opts: { top: number; sheets: number[] }): string {
  const a = job.area;
  const km2 = areaKm2([[a.west, a.south], [a.east, a.south], [a.east, a.north], [a.west, a.north]]);
  const state = stateFor([a.west, a.south, a.east, a.north]);
  const band = (lo: number, hi = 101) => cands.filter((c) => c.score >= lo && c.score < hi).length;
  const alts = new Map<string, number>();
  for (const c of cands) if (!ownName(c)) alts.set(lookAlikeWord(c), (alts.get(lookAlikeWord(c)) ?? 0) + 1);
  const top = cands.slice(0, opts.top);
  const L: string[] = [];
  L.push(`# KLIDAR area scan: ${job.name}`, '');
  L.push('Every candidate below is a possibility picked out of 1 m lidar by shape. None is a known or recorded site, and most turn out to be natural rises or modern earthwork. Treat this as a list of places worth a closer look in the imagery, nothing more.', '');
  L.push('## The scan', '');
  L.push(`- Area: west ${f5(a.west)}, south ${f5(a.south)}, east ${f5(a.east)}, north ${f5(a.north)} (about ${fmtKm2(km2)} km2)`);
  L.push(`- State: ${state ? `${STATE_NAME[state]} (by a rough boundary box; check near a state line)` : 'not one KLIDAR has notes for'}`);
  L.push(`- Tiles: ${job.done.length} of ${job.tiles} scanned${job.failed.length ? `, ${job.failed.length} could not be read (tiles ${job.failed.map((x) => x.idx).join(', ')})` : ''}`);
  L.push(`- Lidar: ${job.sources.length ? job.sources.join(', ') : 'none found'} (USGS 3DEP 1 m)`);
  L.push(`- Scan engine ${job.engine}, lowest score kept ${job.minScore}`);
  L.push(`- Started ${job.created.slice(0, 16).replace('T', ' ')} UTC${job.finished ? `, finished ${job.finished.slice(0, 16).replace('T', ' ')} UTC` : `, state: ${job.state}`}`, '');
  L.push('## What turned up', '');
  L.push(`${cands.length} possibilities: ${band(80)} scoring 80 or more, ${band(60, 80)} from 60 to 79, ${band(0, 60)} below 60.`, '');
  if (alts.size) {
    L.push('Most likely look-alikes, by count:', '');
    for (const [k, n] of [...alts].sort((x, y) => y[1] - x[1])) L.push(`- ${k}: ${n}`);
    L.push('');
  }
  L.push('![Overview](overview.png)', '', 'The overview is a hillshade of the area with the top possibilities numbered by rank.', '');
  L.push(`## Top ${top.length} possibilities`, '');
  if (!top.length) L.push('None scored high enough to list.', '');
  else {
    L.push('| Rank | Score | Lat, lng | Across | High | Look-alike | Score parts | Evidence |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const c of top) L.push(`| ${c.rank} | ${c.score} | ${f5(c.lat)}, ${f5(c.lng)} | ${Math.round(c.diameter_m)} m | ${c.height_m.toFixed(1)} m | ${lookAlikeCell(c)} | ${partsLine(c) || 'large rise'} | ${c.evidence.join('; ')} |`);
    L.push('');
  }
  if (opts.sheets.length) {
    L.push('## Candidate sheets', '', 'Each sheet shows the same ground three ways: hillshade, openness, and 0.25 m contours. The red circle is the size of the rise. A built mound tends to be round, smooth and even on every side; a dune, a spoil pile or a windthrow mound usually is not.', '');
    for (const r of opts.sheets) L.push(`### Possibility #${r}`, '', `![Possibility ${r}](sheets/candidate-${r}.png)`, '');
  }
  L.push('## Interactive report', '', 'report.html in this folder is the same report as a page you can sort and filter, with score bars and a turning 3D view of each top possibility. It loads nothing from the internet.', '');
  L.push('## Laws and reporting', '');
  for (const l of lawsFor(state)) L.push(`- ${l}`);
  L.push('', '## Privacy', '', 'This report is saved only in this folder on this Mac. KLIDAR did not upload it or share it anywhere. Keep the coordinates private: do not post them or send them to anyone except the state archaeology office.', '');
  return L.join('\n');
}
