import type { ThemeId } from '../theme/themes';

export type TerrainView = 'hillshade' | 'relief' | 'slope';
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
}

export interface AppState {
  theme: ThemeId;
  view: TerrainView;
  reliefScale: ReliefScale;
  sunAzimuth: number;
  exaggeration: number;
  sheet: 'none' | 'layers' | 'settings' | 'search';
  dock: { expanded: boolean; index: number };
  candidates: Candidate[];
  terrainStatus: 'ok' | 'loading' | 'unavailable' | 'no-coverage';
  center: { lng: number; lat: number };
  units: 'ft' | 'm';
}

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
    sheet: 'none',
    dock: { expanded: false, index: 0 },
    candidates: [],
    terrainStatus: 'loading',
    center: { lng: -95.99, lat: 36.15 },
    units: 'ft',
  };
}
