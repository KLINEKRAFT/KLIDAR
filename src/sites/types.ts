/** Raw shapes of the earthworks reference data (data/earthworks). */
export interface RawSource { source_id: string; title: string; url: string; category: string; verification?: string }
export interface RawEvent { date_label: string; event_type: string; description: string; source_ids: string[]; verification?: string }
export interface RawLidar { year: number; title: string; summary: string; source_id: string; url: string }
export interface RawResearch { research_id: string; start_year?: number; method: string; title: string; summary: string; source_ids: string[]; is_lidar: boolean }
export interface RawCandidate { media_id: string; site_id: string; role: string; kind: string; caption: string; alt_text: string; source_url: string }
export interface RawProfile {
  site_id: string;
  slug: string;
  name: string;
  aliases?: string[];
  subtitle?: string;
  location: { locality: string; state: string; country: string; precision: string };
  classification: string;
  culture: string;
  occupation_period: string;
  summary?: string;
  significance?: string;
  highlights?: string[];
  cultural_context_note?: string;
  preservation?: { status?: string; access?: string; official_url?: string; visitor_url?: string };
  documentation?: { milestone?: string; note?: string };
  timeline: RawEvent[];
  lidar_research: RawLidar[];
  lidar_research_status?: string;
  related_research?: RawResearch[];
  related_site_ids?: string[];
  related_site_note?: string;
  media: { media_reference_url?: string; candidates: RawCandidate[] };
  source_ids_for_overview: string[];
  sources: RawSource[];
}
export interface RawMediaResult {
  media_id: string; site_id: string; role: string; kind: string; caption: string; alt_text: string;
  source_url: string; local_path: string | null; author: string; license: string; license_url?: string;
  original_file_url?: string; credit?: string; photo_date?: string; width?: number; height?: number; changes?: string;
}
export interface MediaReview {
  media_id: string; site_id: string; decision: 'approved' | 'held' | 'rejected'; reviewed_by: string; reviewed_on: string;
  display_kind: string; author: string; checks: Record<string, string>; note: string;
}
export interface RawFeature { id: string; geometry: { type: 'Point'; coordinates: [number, number] }; properties: Record<string, string> }
export interface HistoricalRef { id: string; year?: number | null; title: string; summary: string; kind?: string; url: string }

/** A published (approved) image. */
export interface SiteMedia {
  media_id: string; site_id: string; role: string; kind: string; displayKind: string;
  caption: string; alt: string; path: string; width?: number; height?: number;
  author: string; license: string; license_url?: string; source_url: string; changes?: string; note: string;
  review: MediaReview;
}

export type TimelineGroupKey = 'occupation' | 'documentation' | 'research' | 'history';
export interface TimelineGroup { key: TimelineGroupKey; label: string; events: RawEvent[] }

/** One site profile, joined across all files. */
export interface SiteProfile {
  id: string; slug: string; name: string; aliases: string[]; subtitle: string;
  locality: string; state: string; precision: string;
  classification: string; culture: string; occupationPeriod: string;
  summary: string; significance: string; highlights: string[]; culturalContext: string;
  preservation: RawProfile['preservation'];
  documentation: RawProfile['documentation'];
  timeline: RawEvent[]; timelineGroups: TimelineGroup[];
  lidar: RawLidar[]; lidarStatus: string;
  relatedResearch: RawResearch[];
  relatedIds: string[]; relatedNote: string;
  media: SiteMedia[]; heldMedia: { media_id: string; site_id: string; caption: string; note: string }[];
  /** Candidates removed by decision; never shown. */
  rejectedMedia: { media_id: string; site_id: string; note: string }[];
  mediaReferenceUrl?: string;
  overviewSourceIds: string[]; sources: RawSource[];
  /** Generalized municipal anchor [lng, lat]; not archaeological coordinates. */
  marker: [number, number] | null;
}
