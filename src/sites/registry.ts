import profilesJson from '../../data/earthworks/site_profiles.json';
import geojson from '../../data/earthworks/sites.geojson?raw';
import sitesCsv from '../../data/earthworks/sites.csv?raw';
import lidarCsv from '../../data/earthworks/lidar_research.csv?raw';
import relatedJson from '../../data/earthworks/related_research.json';
import mediaJson from '../../data/earthworks/media_results.json';
import reviewJson from '../../data/earthworks/media_review.json';
import historicalJson from '../../data/earthworks/historical_collections.json';
import supplementsJson from '../../data/earthworks/supplements.json';
import type {
  HistoricalRef, MediaReview, RawEvent, RawFeature, RawMediaResult, RawProfile, RawResearch,
  SiteMedia, SiteProfile, TimelineGroup, TimelineGroupKey,
} from './types';

/** Minimal CSV reader (quoted fields, BOM). */
export function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, k) => [h.trim(), (r[k] ?? '').trim()])));
}

export interface RawData {
  profiles: { sites: RawProfile[] };
  geojson: { features: RawFeature[] };
  csvRows: Record<string, string>[];
  lidarRows: Record<string, string>[];
  related: RawResearch[];
  media: RawMediaResult[];
  review: { items: MediaReview[] };
  historical: { collections: HistoricalRef[]; stewardship: HistoricalRef[] };
  supplements: { sites: Supplement[] };
}

/** Additions to a profile from later sources (data/earthworks/supplements.json). */
export interface Supplement { site_id: string; sources?: RawProfile['sources']; lidar_research?: RawProfile['lidar_research']; lidar_research_status?: string }

export const RAW: RawData = {
  profiles: profilesJson as unknown as RawData['profiles'],
  geojson: JSON.parse(geojson),
  csvRows: readCsv(sitesCsv),
  lidarRows: readCsv(lidarCsv),
  related: relatedJson as RawResearch[],
  media: mediaJson as RawMediaResult[],
  review: reviewJson as RawData['review'],
  historical: historicalJson as RawData['historical'],
  supplements: supplementsJson as RawData['supplements'],
};

const GROUPS: { key: TimelineGroupKey; label: string; types: string[] }[] = [
  { key: 'occupation', label: 'Occupation', types: ['occupation'] },
  { key: 'documentation', label: 'Documentation', types: ['documentation_milestone', 'historical_documentation'] },
  { key: 'research', label: 'Research', types: ['research'] },
  { key: 'history', label: 'Preservation and public history', types: [] },
];
const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, '_');

export function groupTimeline(events: RawEvent[]): TimelineGroup[] {
  return GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    events: events.filter((e) => {
      const t = norm(e.event_type);
      const home = GROUPS.find((x) => x.types.includes(t))?.key ?? 'history';
      return home === g.key;
    }),
  })).filter((g) => g.events.length > 0);
}

export interface Registry {
  sites: SiteProfile[];
  byId: Map<string, SiteProfile>;
  bySlug: Map<string, SiteProfile>;
  historical: RawData['historical'];
}

export function buildRegistry(raw: RawData): Registry {
  const markers = new Map(raw.geojson.features.map((f) => [f.properties.site_id ?? f.id, f.geometry.coordinates]));
  const results = new Map(raw.media.map((m) => [m.media_id, m]));
  const reviews = new Map(raw.review.items.map((r) => [r.media_id, r]));
  const extraResearch = raw.related;

  const sites = raw.profiles.sites.map((base): SiteProfile => {
    const p = withSupplement(base, raw.supplements.sites.find((x) => x.site_id === base.site_id));
    const media: SiteMedia[] = [];
    const held: SiteProfile['heldMedia'] = [];
    const rejected: SiteProfile['rejectedMedia'] = [];
    for (const c of p.media.candidates) {
      const r = results.get(c.media_id), rv = reviews.get(c.media_id);
      if (rv?.decision === 'rejected') { rejected.push({ media_id: c.media_id, site_id: p.site_id, note: rv.note }); continue; }
      if (r?.local_path && rv?.decision === 'approved') {
        media.push({
          media_id: c.media_id, site_id: p.site_id, role: c.role, kind: c.kind, displayKind: rv.display_kind,
          caption: c.caption, alt: c.alt_text, path: `site-media/${p.site_id}/${c.media_id}.webp`,
          width: r.width, height: r.height, author: rv.author, license: r.license, license_url: r.license_url,
          source_url: r.source_url, changes: r.changes, note: rv.note, review: rv,
        });
      } else {
        held.push({ media_id: c.media_id, site_id: p.site_id, caption: c.caption, note: rv?.note || (r?.local_path ? 'Awaiting review.' : 'Not downloaded.') });
      }
    }
    media.sort((a, b) => (a.role === 'hero' ? -1 : 0) - (b.role === 'hero' ? -1 : 0));
    const research = [...(p.related_research ?? [])];
    for (const r of extraResearch.filter((x) => x.research_id.startsWith(`${p.site_id}-`))) {
      if (!research.some((x) => x.research_id === r.research_id)) research.push(r);
    }
    return {
      id: p.site_id, slug: p.slug, name: p.name, aliases: p.aliases ?? [], subtitle: p.subtitle ?? '',
      locality: p.location.locality, state: p.location.state, precision: p.location.precision,
      classification: p.classification, culture: p.culture, occupationPeriod: p.occupation_period,
      summary: p.summary ?? '', significance: p.significance ?? '', highlights: p.highlights ?? [],
      culturalContext: p.cultural_context_note ?? '', preservation: p.preservation, documentation: p.documentation,
      timeline: p.timeline, timelineGroups: groupTimeline(p.timeline),
      lidar: p.lidar_research, lidarStatus: p.lidar_research_status ?? '',
      relatedResearch: research.filter((r) => !r.is_lidar),
      relatedIds: p.related_site_ids ?? [], relatedNote: p.related_site_note ?? '',
      media, heldMedia: held, rejectedMedia: rejected, mediaReferenceUrl: p.media.media_reference_url,
      overviewSourceIds: p.source_ids_for_overview, sources: p.sources,
      marker: (markers.get(p.site_id) as [number, number] | undefined) ?? null,
    };
  });
  return {
    sites,
    byId: new Map(sites.map((s) => [s.id, s])),
    bySlug: new Map(sites.map((s) => [s.slug, s])),
    historical: raw.historical,
  };
}

function withSupplement(p: RawProfile, sup?: Supplement): RawProfile {
  if (!sup) return p;
  return {
    ...p,
    sources: [...p.sources, ...(sup.sources ?? []).filter((x) => !p.sources.some((y) => y.source_id === x.source_id))],
    lidar_research: [...p.lidar_research, ...(sup.lidar_research ?? [])],
    lidar_research_status: sup.lidar_research_status ?? p.lidar_research_status,
  };
}

/** Problems that would make a profile wrong or misleading. Empty means valid. */
export function validateRegistry(raw: RawData): string[] {
  const out: string[] = [];
  const ids = raw.profiles.sites.map((p) => p.site_id);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) out.push(`Duplicate site ids: ${dup.join(', ')}`);
  const fids = raw.geojson.features.map((f) => f.properties.site_id ?? f.id);
  if (new Set(fids).size !== fids.length) out.push('Duplicate map markers');
  for (const id of ids) {
    if (!fids.includes(id)) out.push(`${id}: no map marker`);
    if (!raw.csvRows.some((r) => r.site_id === id)) out.push(`${id}: no CSV row`);
  }
  for (const f of fids) if (!ids.includes(f)) out.push(`${f}: marker without a profile`);
  for (const r of raw.lidarRows) if (!ids.includes(r.site_id)) out.push(`LiDAR record for unknown site ${r.site_id}`);
  for (const r of raw.related) if (r.is_lidar) out.push(`${r.research_id}: related research marked as LiDAR`);
  for (const base of raw.profiles.sites) {
    const sup = raw.supplements.sites.find((x) => x.site_id === base.site_id);
    const p = withSupplement(base, sup);
    const src = new Set(p.sources.map((s) => s.source_id));
    const refs = [...p.source_ids_for_overview, ...p.timeline.flatMap((t) => t.source_ids), ...p.lidar_research.map((l) => l.source_id), ...(p.related_research ?? []).flatMap((r) => r.source_ids)];
    for (const r of refs) if (!src.has(r)) out.push(`${p.site_id}: source ${r} not in its source list`);
    for (const rel of p.related_site_ids ?? []) if (!ids.includes(rel)) out.push(`${p.site_id}: related site ${rel} unknown`);
    const lidarCount = raw.lidarRows.filter((r) => r.site_id === p.site_id).length;
    if (lidarCount !== base.lidar_research.length) out.push(`${p.site_id}: ${lidarCount} LiDAR rows but ${base.lidar_research.length} in profile`);
  }
  const reviewed = new Set(raw.review.items.map((r) => r.media_id));
  for (const m of raw.media) if (!reviewed.has(m.media_id)) out.push(`${m.media_id}: not reviewed`);
  return out;
}

let cached: Registry | undefined;
export const registry = (): Registry => (cached ??= buildRegistry(RAW));
