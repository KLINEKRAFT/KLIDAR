import type { SiteProfile } from './types';

/** Cultural traditions named in the data, used as the "cultural period" filter. */
const PERIODS = ['Late Archaic', 'Woodland', 'Adena', 'Hopewell', 'Plum Bayou', 'Mississippian', 'Caddoan', 'Natchez', 'Muscogee'];

/** Broad site classifications derived from each profile's classification text. */
const CLASSES: { label: string; test: RegExp }[] = [
  { label: 'Ceremonial or political center', test: /ceremonial|political|capital/i },
  { label: 'Town or settlement', test: /town|village|urban|population|settlement/i },
  { label: 'Monumental earthworks', test: /monumental|geometric|earthworks/i },
  { label: 'Effigy earthworks', test: /effigy/i },
];

export const periodsOf = (s: SiteProfile) => PERIODS.filter((p) => s.culture.toLowerCase().includes(p.toLowerCase()));
export const classesOf = (s: SiteProfile) => CLASSES.filter((c) => c.test.test(s.classification)).map((c) => c.label);

export interface SiteQuery { text?: string; state?: string; period?: string; classification?: string }

export function filterSites(sites: SiteProfile[], q: SiteQuery): SiteProfile[] {
  const words = (q.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return sites.filter((s) => {
    if (q.state && s.state !== q.state) return false;
    if (q.period && !periodsOf(s).includes(q.period)) return false;
    if (q.classification && !classesOf(s).includes(q.classification)) return false;
    if (!words.length) return true;
    const hay = [s.name, ...s.aliases, s.locality, s.state, s.classification, s.culture, s.subtitle].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function facets(sites: SiteProfile[]) {
  const uniq = (xs: string[]) => [...new Set(xs)];
  return {
    states: uniq(sites.map((s) => s.state)).sort(),
    periods: PERIODS.filter((p) => sites.some((s) => periodsOf(s).includes(p))),
    classifications: CLASSES.map((c) => c.label).filter((l) => sites.some((s) => classesOf(s).includes(l))),
  };
}
