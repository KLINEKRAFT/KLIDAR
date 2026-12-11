import type { TerritoryCollection } from '../../api/territories';

export type { TerritoryCollection };
export type TerritoryError = 'no-key' | 'unavailable' | 'offline';
export type TerritoryResult = { data: TerritoryCollection } | { error: TerritoryError };

/** Native Land territories at a point, through the app's own server function. Never throws. */
export async function territoriesAt(lat: number, lng: number, fetcher: typeof fetch = fetch): Promise<TerritoryResult> {
  try {
    // About 100 m is enough to name a territory; send no more than that.
    const r = (v: number) => Math.round(v * 1000) / 1000;
    const res = await fetcher(`/api/territories?lat=${r(lat)}&lng=${r(lng)}`);
    if (res.status === 503 && (await res.text()) === 'no-key') return { error: 'no-key' };
    if (!res.ok) return { error: 'unavailable' };
    return { data: (await res.json()) as TerritoryCollection };
  } catch {
    return { error: 'offline' };
  }
}
