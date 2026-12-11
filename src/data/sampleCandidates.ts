import type { Candidate } from '../state/store';

// Invented placeholders so the card can be designed before scanning exists.
// Positions are arbitrary points in Tulsa, not real or suspected sites.
export const SAMPLE_CANDIDATES: Candidate[] = [
  { id: 'C-01', score: 82, title: 'Possible mound', sizeM: [28, 24], riseM: 1.6, form: 'round', alt: 'spoil pile from the pond 140 m east', lng: -95.992, lat: 36.153, sample: true },
  { id: 'C-02', score: 64, title: 'Low earthwork', sizeM: [41, 9], riseM: 0.7, form: 'linear', alt: 'old field terrace', lng: -95.985, lat: 36.149, sample: true },
  { id: 'C-03', score: 41, title: 'Possible mound', sizeM: [18, 17], riseM: 0.9, form: 'round', alt: 'tree throw or house pad', lng: -95.996, lat: 36.146, sample: true },
];
