// KLSS, the KLINEKRAFT Lidar Survey System: the numbers and words the reports use for scans, surveys and picks.
// Scans are KLS-YYYY-NNNN and surveys KLS-YYYY-NNN, numbered in the order they were made within their year,
// archived ones included, so a number never moves. A pick (an anomaly) is KLA-YY-NNNN-RR: the year, its scan's
// number and its rank within that scan. Diagnostic criteria and classes come from the engine's own score parts.
// The criterion thresholds and class rules are placeholders until the score fixes design settles them.
import type { ScoreComponents } from '../src/scan/score.js';
import { kindOf, type CandidateKind } from '../src/scan/kinds.js';
import { lookAlikeText } from '../src/scan/altText.js';

export const KLSS_VERSION = '1.0';

export type KlssClass = 'A' | 'B' | 'C' | 'D';

/** A form code. Rises and large rises are MD, platforms PL, rings RG and winding ridges LN; groups are MD until they have a code of their own. */
export type FormCode = 'MD' | 'PL' | 'RG' | 'EN' | 'LN' | 'EF';
export const FORM_NAMES: Record<FormCode, string> = { MD: 'Mound or dome', PL: 'Platform', RG: 'Ring', EN: 'Enclosure', LN: 'Linear', EF: 'Effigy' };

interface Made { id: string; created: string }

const pad = (n: number, w: number) => String(n).padStart(w, '0');
const yearOf = (created: string) => created.slice(0, 4);

/** Each item's place within its year, by when it was made (then id, so ties are stable). */
function places(items: Made[]): Map<string, { year: string; n: number }> {
  const sorted = [...items].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  const seen = new Map<string, number>();
  const out = new Map<string, { year: string; n: number }>();
  for (const it of sorted) {
    const year = yearOf(it.created);
    const n = (seen.get(year) ?? 0) + 1;
    seen.set(year, n);
    out.set(it.id, { year, n });
  }
  return out;
}

export interface Klss {
  /** KLS-YYYY-NNNN, or '' for a scan it does not know. */
  scan(jobId: string): string;
  /** KLS-YYYY-NNN, or '' for a survey it does not know. */
  survey(id: string): string;
  /** KLA-YY-NNNN-RR for the pick of that rank in that scan, or '' for a scan it does not know. */
  pick(jobId: string, rank: number): string;
}

/** The numbers for every scan and survey made, archived ones included. */
export function klssIndex(scans: Made[], surveys: Made[] = []): Klss {
  const s = places(scans), v = places(surveys);
  return {
    scan: (id) => { const p = s.get(id); return p ? `KLS-${p.year}-${pad(p.n, 4)}` : ''; },
    survey: (id) => { const p = v.get(id); return p ? `KLS-${p.year}-${pad(p.n, 3)}` : ''; },
    pick: (id, rank) => { const p = s.get(id); return p ? `KLA-${p.year.slice(2)}-${pad(p.n, 4)}-${pad(rank, 2)}` : ''; },
  };
}

export interface Criterion { code: string; label: string; measured: string; needs: string; pass: boolean }

/** Placeholders until the score fixes design: what each criterion needs to pass. */
export const CRITERIA_RULES = { heightFull: 0.999, scales: 3, dome: 0.6, round: 0.6 } as const;

const percent = (v: number) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;

/**
 * The diagnostic criteria for a pick, from the engine's score parts and its height. A large rise has no score
 * parts and so no criteria. A platform is matched against a flat top, and its roundness part is how solid its footprint is.
 */
/**
 * The small-rise score parts, or undefined for a large rise. Since engine 0.12.1 a large rise carries
 * its own parts (steep, tall, compact, match, platform) with the four small-rise parts at 0, so
 * anything drawn or judged from those four must skip it, as it skipped a large rise with no parts.
 */
export const smallParts = (parts: ScoreComponents | undefined): ScoreComponents | undefined => (parts && !parts.large ? parts : undefined);

export function criteriaFor(given: ScoreComponents | undefined, heightM: number, kind?: CandidateKind): Criterion[] {
  const parts = smallParts(given);
  if (!parts) return [];
  const scales = Math.round(parts.persistence * 3);
  const flags = (parts.penalties ?? []).length;
  const platform = kind === 'platform';
  return [
    { code: 'R1', label: 'Relief in the full-marks band', measured: `${(Math.round(heightM * 10) / 10).toFixed(1)} m`, needs: '1.0 to 8.0 m', pass: parts.height >= CRITERIA_RULES.heightFull },
    { code: 'S3', label: 'Seen at three scales', measured: `${scales} of 3`, needs: '3 of 3', pass: scales >= CRITERIA_RULES.scales },
    { code: 'M1', label: platform ? 'Flat-top match' : 'Dome match', measured: percent(parts.match), needs: `${CRITERIA_RULES.dome * 100}%+`, pass: parts.match >= CRITERIA_RULES.dome },
    { code: 'C1', label: platform ? 'Solid footprint' : 'Roundness of outline', measured: percent(parts.roundness), needs: `${CRITERIA_RULES.round * 100}%+`, pass: parts.roundness >= CRITERIA_RULES.round },
    { code: 'X1', label: 'Clear of look-alike flags', measured: flags === 1 ? '1 flag' : `${flags} flags`, needs: 'None', pass: flags === 0 },
  ];
}

/**
 * The class from the score and the criteria passed. A: 80+ with all five. B: 60+ with four. C: 40+ with three.
 * D otherwise. A large rise, with no criteria, is classed by its score alone. Placeholders until the score fixes design.
 */
export function classFor(score: number, criteria: Criterion[]): KlssClass {
  const passed = criteria.filter((c) => c.pass).length;
  const all = criteria.length;
  if (!all) return score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
  if (score >= 80 && passed === all) return 'A';
  if (score >= 60 && passed >= all - 1) return 'B';
  if (score >= 40 && passed >= all - 2) return 'C';
  return 'D';
}

export const CLASS_RULE: Record<KlssClass, string> = {
  A: 'Class A: all five diagnostic criteria pass and the score is 80 or higher.',
  B: 'Class B: four of five diagnostic criteria pass and the score is 60 or higher.',
  C: 'Class C: three of five diagnostic criteria pass and the score is 40 or higher.',
  D: 'Class D: below class C.',
};

export interface Alternative { code: string; label: string; weight: string }

/**
 * Alternative interpretations: every look-alike the engine flagged, heaviest first, with what it cost the score.
 * When none was flagged the engine's own look-alike is listed, if it named one (a ridge's, ring's or group's label is its own name, not one).
 */
export function alternativesFor(parts: ScoreComponents | undefined, alt: string, kind?: CandidateKind): Alternative[] {
  const flags = [...(parts?.penalties ?? [])].sort((a, b) => b.weight - a.weight);
  const out: Alternative[] = [];
  const seen = new Set<string>();
  for (const f of flags) {
    if (seen.has(f.label)) continue;
    seen.add(f.label);
    out.push({ code: `A${out.length + 1}`, label: f.label, weight: `FLAGGED · -${Math.round(f.weight * 100)}` });
  }
  const named = lookAlikeText(alt, kindOf({ kind, alt }));
  if (!out.length && named) out.push({ code: 'A1', label: named, weight: 'NAMED BY THE ENGINE' });
  return out;
}

/** The form of a pick, from its kind. A pick saved before kinds existed is MD. */
export function formFor(kind?: CandidateKind): FormCode {
  switch (kind) {
    case 'platform': return 'PL';
    case 'ring': return 'RG';
    case 'ridge': return 'LN';
    default: return 'MD';
  }
}

/** The footer every KLSS page carries. */
export const KLSS_FOOTER = 'UNVERIFIED ANOMALY. DETECTED BY SHAPE ONLY.';
