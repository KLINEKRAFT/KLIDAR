import type { Setting } from '../scan/setting';
import type { CandidateKind } from '../scan/kinds.js';
import type { ThemeId } from '../theme/themes';
import type { KnownSite } from '../data/knownSites';
import type { Find } from '../notebook/types';
import type { ScoreComponents } from '../scan/score';
import type { Box } from '../elevation/coverage';
import type { CoordFormat, Sensitivity } from './prefs';
import type { OwnCloud } from '../pointcloud/ownFile';

export type TerrainView = 'hillshade' | 'relief' | 'slope' | 'sky' | 'open' | 'contours';
export type ReliefScale = 5 | 15 | 36;

export interface Candidate {
  id: string;
  score: number;
  title: string;
  /** Equivalent diameter, metres. */
  diameterM: number;
  /** Peak height above its surroundings, metres. */
  riseM: number;
  /** Most likely non-archaeological look-alike, or 'Unknown'. */
  alt: string;
  lng: number;
  lat: number;
  /** Footprint outline as [lng, lat]. */
  outline: [number, number][];
  evidence: string[];
  /** True when the candidate sits on one of the known sites. */
  recorded: boolean;
  /** Set when this candidate is one of Colin's saved finds. */
  findId?: string;
  findNumber?: string;
  /** Score parts for the evidence bars (absent on older data). */
  components?: ScoreComponents;
  /** What kind of possibility (absent on older data: see kindOf). */
  kind?: CandidateKind;
  /** Wells and mine ground around it (counts and gaps), for training and review. */
  setting?: Setting;
}

export interface AppState {
  theme: ThemeId;
  view: TerrainView;
  reliefScale: ReliefScale;
  sunAzimuth: number;
  exaggeration: number;
  /** Computed terrain view over the 1 m window: 'idle', 'loading', 'ready' or an error code. */
  computeStatus: string;
  /** Bumped by the map's Retry to compute the same view again. */
  computeRetry: number;
  /** The map shows more than the centre 2 km the computed view covers. */
  computeClipped: boolean;
  /** The point a long-press opened the press menu for. */
  pressAt: { lng: number; lat: number } | null;
  /** Pinned detail area: read once at 1 m around a point and kept while the map moves. */
  detailArea: { lng: number; lat: number; radiusM: number } | null;
  /** Radius the next pin uses, metres. */
  detailRadius: number;
  sheet: 'none' | 'layers' | 'settings' | 'search' | 'site' | 'accuracy' | 'find' | 'export' | 'candidate' | 'laws' | 'offline' | 'profile' | 'press';
  dock: { expanded: boolean; index: number };
  candidates: Candidate[];
  terrainStatus: 'ok' | 'loading' | 'unavailable' | 'no-coverage';
  center: { lng: number; lat: number };
  units: 'ft' | 'm';
  /** Signed-in account, or null. */
  account: { email: string } | null;
  knownSites: KnownSite[];
  showKnown: boolean;
  /** Site being added (from a long-press) or edited (from its marker). */
  siteDraft: SiteDraft | null;
  /** Full-screen page over the map: the site directory or one site profile. */
  page: Page;
  /** Show the generalized public reference sites on the map. */
  showPublic: boolean;
  /** Saved finds (the notebook). */
  finds: Find[];
  showFinds: boolean;
  /** The find open in the find sheet. */
  findId: string | null;
  /** The candidate open in the detail sheet. */
  candidateId: string | null;
  coordFormat: CoordFormat;
  sensitivity: Sensitivity;
  /** Elevation projects the last scan read, or null before the first scan. */
  lastSources: string[] | null;
  /** Set when a scan found no 1 m tiles: opens the no-coverage screen at this spot. */
  noCoverage: { lat: number; lng: number } | null;
  /** 1 m tile footprints drawn as the coverage outline. */
  coverageBoxes: Box[];
  /** Context map layers that are on. */
  context: Record<ContextLayer, boolean>;
  /** Historic topo shows the newest edition on or before this year. */
  topoYear: number;
  /** NAIP photo year at the map centre, once looked up. */
  aerialYear: number | null;
  /** A NAIP year picked in Layers (from NAIP_PICKS), or null for the newest photos. */
  aerialPick: number | null;
  /** 'unavailable' when the picked year's service did not answer; the newest photos stay on screen. */
  aerialPickStatus: 'ok' | 'unavailable';
  /** How opaque the aerial layer is drawn, 1 to 100; remembered while the layer is off. */
  aerialOpacity: number;
  /** The point cloud file picked in Layers: its name, outline and header facts only. The File itself is never stored here. */
  ownCloud: OwnCloud | null;
  /** Native Land territories at the map centre, looked up only while on and never stored. */
  territories: TerritoryState;
  /** The elevation profile line ([lng, lat] ends) being drawn or shown, or null when the tool is off. */
  profile: ProfileLine | null;
  /** State oil and gas well records drawn on the map, looked up for the view only while on. */
  wells: WellsState;
  /** Outline being drawn for a new hunt ([lng, lat] taps), or null when not drawing. */
  huntDraw: { points: [number, number][] } | null;
  /** The hunt open on the hunts page. */
  huntId: string | null;
  /** Outline of the hunt whose queue is being reviewed on the map. */
  huntArea: [number, number][] | null;
  /** Field mode: the phone's position and compass, kept in memory only, never saved or sent. */
  gps: GpsState;
}

export interface GpsState {
  on: boolean;
  status: 'off' | 'locating' | 'ok' | 'denied' | 'unavailable';
  fix: { lat: number; lng: number; accuracy: number } | null;
  /** Compass heading, degrees clockwise from north, when the phone gives one. */
  heading: number | null;
}

export interface TerritoryState {
  on: boolean;
  status: 'idle' | 'loading' | 'ready' | 'no-key' | 'unavailable' | 'offline';
  names: string[];
}

export interface ProfileLine { a: [number, number] | null; b: [number, number] | null }

export interface WellsState {
  on: boolean;
  /** zoom: zoomed out too far to ask; outside: the view is outside Oklahoma. */
  status: 'idle' | 'zoom' | 'outside' | 'loading' | 'ready';
  count: number;
}

export type ContextLayer = 'water' | 'topo' | 'aerial' | 'soils';

export type Page = { name: 'map' } | { name: 'sites' } | { name: 'site'; slug: string } | { name: 'notebook' } | { name: 'known' }
  | { name: 'points'; lat: number; lng: number; label: string; sizeM?: number; /** Profile slug the view was opened from; back returns there. */ fromSite?: string } | { name: 'hunts' };

export type SiteDraft = Partial<KnownSite> & { lat: number; lng: number };

export interface Store<T> {
  get(): T;
  set(patch: Partial<T>): void;
  subscribe(fn: (s: T) => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const subs = new Set<(s: T) => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      subs.forEach(fn => fn(state));
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export function initialState(): AppState {
  return {
    theme: 'gunmetal',
    view: 'relief',
    reliefScale: 15,
    sunAzimuth: 315,
    exaggeration: 3,
    computeStatus: 'idle',
    computeRetry: 0,
    computeClipped: false,
    pressAt: null,
    detailArea: null,
    detailRadius: 500,
    context: { water: false, topo: false, aerial: false, soils: false },
    topoYear: 1940,
    aerialYear: null,
    aerialPick: null,
    aerialPickStatus: 'ok',
    aerialOpacity: 85,
    ownCloud: null,
    territories: { on: false, status: 'idle', names: [] },
    wells: { on: false, status: 'idle', count: 0 },
    profile: null,
    sheet: 'none',
    dock: { expanded: false, index: 0 },
    candidates: [],
    terrainStatus: 'loading',
    center: { lng: -95.99, lat: 36.15 },
    units: 'ft',
    account: null,
    knownSites: [],
    showKnown: true,
    siteDraft: null,
    page: { name: 'map' },
    showPublic: true,
    finds: [],
    showFinds: true,
    findId: null,
    candidateId: null,
    coordFormat: 'dec',
    sensitivity: 'normal',
    lastSources: null,
    noCoverage: null,
    coverageBoxes: [],
    huntDraw: null,
    huntId: null,
    huntArea: null,
    gps: { on: false, status: 'off', fix: null, heading: null },
  };
}
