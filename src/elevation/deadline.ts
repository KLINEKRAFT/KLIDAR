// Time limits for the public elevation and lidar services, which can accept a request and never answer.

/**
 * How long a lookup (which files cover this spot) may take. The USGS index has been measured
 * answering in 24 s, and its own gateway gives up at about 30 s, so this sits above that:
 * it only ends requests the service has already abandoned.
 */
export const LOOKUP_TIMEOUT_MS = 45_000;
/** How long reading one 1 m window out of its GeoTIFFs may take. */
export const READ_TIMEOUT_MS = 90_000;
/** How long one point-cloud file may take. */
export const POINTS_TIMEOUT_MS = 45_000;
/** How long one whole 2025 lidar tile (17 to 24 MB) may take on a phone connection. */
export const D25_TIMEOUT_MS = 120_000;

/** A fetch that aborts ms after it starts, headers and body together. */
export const timedFetch = (ms: number, fetchFn: typeof fetch = fetch): typeof fetch => (input, init) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  init?.signal?.addEventListener('abort', () => ctl.abort());
  return fetchFn(input, { ...init, signal: ctl.signal }).catch((e: unknown) => { clearTimeout(timer); throw e; });
};

/** The promise's own result, or the given error once ms have passed. The work itself is not stopped. */
export function withDeadline<T>(work: Promise<T>, ms: number, onLate: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(onLate()), ms);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (e: unknown) => { clearTimeout(timer); reject(e); });
  });
}
