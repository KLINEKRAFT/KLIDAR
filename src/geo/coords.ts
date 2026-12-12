export interface LatLng { lat: number; lng: number }

const inNorthAmerica = (lat: number, lng: number) => lat >= 14 && lat <= 84 && lng >= -170 && lng <= -50;
const round = (v: number) => Math.round(v * 1e6) / 1e6;

function parseHemisphereForm(text: string): LatLng | null {
  const groups = [...text.matchAll(/([0-9.\s°'"′″]+?)\s*([NSEW])/g)];
  if (groups.length !== 2) return null;
  // Everything outside the two groups may only be separators.
  if (text.replace(/([0-9.\s°'"′″]+?)\s*([NSEW])/g, '').replace(/[\s,]/g, '') !== '') return null;
  let lat: number | null = null;
  let lng: number | null = null;
  for (const [, body, hemi] of groups) {
    const parts = body.trim().split(/[\s°'"′″]+/).filter(Boolean).map(Number);
    if (parts.length < 1 || parts.length > 3 || parts.some(n => !Number.isFinite(n) || n < 0)) return null;
    const [d, m = 0, s = 0] = parts;
    if (m >= 60 || s >= 60) return null;
    const value = d + m / 60 + s / 3600;
    const signed = hemi === 'S' || hemi === 'W' ? -value : value;
    if (hemi === 'N' || hemi === 'S') {
      if (lat !== null || value > 90) return null;
      lat = signed;
    } else {
      if (lng !== null || value > 180) return null;
      lng = signed;
    }
  }
  return lat === null || lng === null ? null : { lat: round(lat), lng: round(lng) };
}

function parseDecimalPair(text: string): LatLng | null {
  const nums = text.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length !== 2) return null;
  if (text.replace(/-?\d+(?:\.\d+)?/g, '').replace(/[\s,]/g, '') !== '') return null;
  const [a, b] = nums.map(Number);
  const asIs = inNorthAmerica(a, b);
  const swapped = inNorthAmerica(b, a);
  if (asIs === swapped) return null; // impossible, or ambiguous: don't guess
  return asIs ? { lat: a, lng: b } : { lat: b, lng: a };
}

export function parseCoordinates(text: string): LatLng | null {
  const t = text.trim().toUpperCase();
  if (!t) return null;
  return /[NSEW]/.test(t) ? parseHemisphereForm(t) : parseDecimalPair(t);
}

const NUM = String.raw`[-+]?\d+(?:\.\d+)?\s*°?\s*[NSEW]?`;
const PAIR = new RegExp(`^\\s*${NUM}\\s*[,;\\s]\\s*${NUM}\\s*$`, 'i');

/** Two numbers written as a coordinate pair, whether or not they are a usable position. */
export const looksLikeCoordinates = (text: string): boolean => PAIR.test(text);
