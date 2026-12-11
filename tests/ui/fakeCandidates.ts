import type { Candidate } from '../../src/state/store';

const base = { title: 'Possible mound', outline: [] as [number, number][], evidence: ['Rises 1.6 m', '26 m across'], recorded: false };
export const CANDS: Candidate[] = [
  { ...base, id: 'C-01', score: 82, diameterM: 26, riseM: 1.6, alt: 'Unknown', lng: -94.57, lat: 35.31 },
  { ...base, id: 'C-02', score: 64, diameterM: 18, riseM: 0.7, alt: 'Terrace or berm', lng: -94.571, lat: 35.311 },
  { ...base, id: 'C-03', score: 41, diameterM: 12, riseM: 0.9, alt: 'Tree throw', lng: -94.572, lat: 35.312, recorded: true },
];
