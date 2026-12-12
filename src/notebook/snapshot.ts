import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { showToast } from '../ui/toast';
import type { FindsService } from './service';
import { findNumber, notebookError, type Find } from './types';

/** Longest wait for terrain tiles before capturing anyway. */
export const SETTLE_MS = 5000;
export const JPEG_QUALITY = 0.85;

const SNAP_LABEL: Partial<Record<AppState['view'], string>> = { sky: 'SKY VIEW', open: 'OPENNESS', contours: 'CONTOURS 0.25 M' };

export const viewLabel = (s: Pick<AppState, 'view' | 'reliefScale'>) =>
  s.view === 'relief' ? `RELIEF ${s.reliefScale} M` : SNAP_LABEL[s.view] ?? s.view.toUpperCase();

export function stampLines(f: Find, view: string, when: Date): string[] {
  const ll = `${Math.abs(f.lat).toFixed(5)} ${f.lat >= 0 ? 'N' : 'S'}  ${Math.abs(f.lng).toFixed(5)} ${f.lng >= 0 ? 'E' : 'W'}`;
  return [`${findNumber(f)} · ${f.score}`, ll, `${view} · ${when.toISOString().slice(0, 10)}`];
}

export interface Overlay { outline: [number, number][]; reticle: [number, number]; scaleBar: { px: number; label: string } }

type Make = (w: number, h: number) => HTMLCanvasElement;
const defaultMake: Make = () => document.createElement('canvas');

/** Draw the map image with the find's outline, reticle, scale bar and stamp; encode as JPEG. */
export function composeSnapshot(src: CanvasImageSource, size: { w: number; h: number }, o: Overlay, lines: string[], make: Make = defaultMake): Promise<Blob> {
  const c = make(size.w, size.h);
  c.width = size.w; c.height = size.h;
  const ctx = c.getContext('2d')!;
  const u = Math.max(1, size.w / 390); // one CSS pixel at phone width
  const accent = getComputedStyle?.(document.documentElement).getPropertyValue('--accent').trim() || '#D9E8FF';
  ctx.drawImage(src, 0, 0, size.w, size.h);

  // Footprint outline.
  if (o.outline.length > 2) {
    ctx.strokeStyle = accent; ctx.lineWidth = 1.5 * u;
    ctx.beginPath();
    o.outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath(); ctx.stroke();
  }
  // Corner-bracket reticle.
  const [rx, ry] = o.reticle, h = 18 * u, a = 8 * u;
  ctx.strokeStyle = accent; ctx.lineWidth = 2 * u;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.moveTo(rx + sx * h, ry + sy * (h - a)); ctx.lineTo(rx + sx * h, ry + sy * h); ctx.lineTo(rx + sx * (h - a), ry + sy * h);
  }
  ctx.stroke();

  // Stamp panel, bottom left.
  const pad = 10 * u, lh = 16 * u;
  ctx.font = `500 ${12 * u}px "Geist Mono", ui-monospace, monospace`;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2;
  const ph = lines.length * lh + pad * 1.5;
  const px = 12 * u, py = size.h - ph - 12 * u - 30 * u;
  ctx.fillStyle = 'rgba(11, 15, 20, 0.86)'; ctx.fillRect(px, py, w, ph);
  ctx.fillStyle = '#EDEFF2';
  lines.forEach((l, i) => ctx.fillText(l, px + pad, py + pad + lh * (i + 0.75)));

  // Scale bar under the stamp.
  const sy = size.h - 22 * u, sx = px;
  ctx.strokeStyle = '#EDEFF2'; ctx.lineWidth = 2 * u;
  ctx.beginPath(); ctx.moveTo(sx, sy - 5 * u); ctx.lineTo(sx, sy); ctx.lineTo(sx + o.scaleBar.px, sy); ctx.lineTo(sx + o.scaleBar.px, sy - 5 * u); ctx.stroke();
  ctx.fillText(o.scaleBar.label, sx + o.scaleBar.px + 6 * u, sy);

  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', JPEG_QUALITY));
}

const NICE = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];

/** Wait until the map has finished drawing tiles, or SETTLE_MS. */
function settled(map: maplibregl.Map): Promise<void> {
  if (map.loaded() && map.areTilesLoaded()) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, SETTLE_MS);
    map.once('idle', () => { clearTimeout(t); resolve(); });
  });
}

/** Capture what is on screen around a find and save it with the find. Resolves true when saved. */
export async function captureFind(map: maplibregl.Map, f: Find, store: Store<AppState>, svc: FindsService, compose = composeSnapshot): Promise<boolean> {
  if (!store.get().account) { showToast('Sign in from Settings to save snapshots'); return false; }
  try {
    await settled(map);
    const canvas = map.getCanvas();
    const box = map.getContainer();
    const k = canvas.width / (box.clientWidth || canvas.width);
    const toPx = (lng: number, lat: number): [number, number] => { const p = map.project([lng, lat]); return [p.x * k, p.y * k]; };
    const y = box.clientHeight / 2;
    const mPerCss = map.unproject([0, y]).distanceTo(map.unproject([100, y])) / 100;
    const targetM = mPerCss * (box.clientWidth / 4);
    const nice = NICE.reduce((a, b) => (Math.abs(b - targetM) < Math.abs(a - targetM) ? b : a));
    const overlay: Overlay = {
      outline: (f.outline ?? []).map(([lng, lat]) => toPx(lng, lat)),
      reticle: toPx(f.lng, f.lat),
      scaleBar: { px: (nice / mPerCss) * k, label: nice >= 1000 ? `${nice / 1000} km` : `${nice} m` },
    };
    const view = viewLabel(store.get());
    const blob = await compose(canvas, { w: canvas.width, h: canvas.height }, overlay, stampLines(f, view, new Date()));
    const r = await svc.addSnapshot(f.id, blob, { view, width: canvas.width, height: canvas.height });
    if (!('data' in r)) { showToast(notebookError(r.error, 'Snapshot not saved. Try again.')); return false; }
    showToast('Snapshot saved');
    return true;
  } catch {
    showToast('Snapshot not saved. Try again.');
    return false;
  }
}

type Capture = (map: maplibregl.Map, f: Find, store: Store<AppState>, svc: FindsService) => Promise<boolean>;

/** Finds with a snapshot being taken, so repeat taps do not upload the same picture twice. */
const taking = new Set<string>();

/** Snapshot button on a find: bring the find on screen if needed, capture, then tell the find sheet. */
export async function snapshotFind(map: maplibregl.Map, store: Store<AppState>, svc: FindsService, id: string, capture: Capture = captureFind): Promise<boolean> {
  const f = store.get().finds.find((x) => x.id === id);
  if (!f || taking.has(id)) return false;
  taking.add(id);
  try {
    const inView = map.getBounds().contains([f.lng, f.lat]) && map.getZoom() >= 15;
    if (!inView) map.jumpTo({ center: [f.lng, f.lat], zoom: Math.max(16, map.getZoom()) });
    const ok = await capture(map, f, store, svc);
    if (ok) window.dispatchEvent(new CustomEvent('klidar:snapshot-saved', { detail: id }));
    return ok;
  } finally {
    taking.delete(id);
  }
}
