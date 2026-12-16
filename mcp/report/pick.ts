// What the report gathers for one pick, shared by write_report's file and the page server's routes, so the
// two cannot drift: the lidar read (panels, then surface), the panels as PNG layers, the aerial photo's
// address and request, and the pick's detail put together from whatever arrived.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JobCandidate } from '../jobs.js';
import { encodePng, pasteGray, raster } from '../png.js';
import { lidarPanels, pickWindow, type PickWindow } from '../lidarViews.js';
import type { PanelSet } from '../views.js';
import type { PointPatch } from '../lidarPoints.js';
import { aerialUrlForWindow, cachedAerial } from '../aerial.js';
import { orNull } from '../tools.js';
import type { PickDetail, HeightPatch } from './data.js';
import type { ReportDeps } from './tools.js';
import { alternativesFor, criteriaFor, smallParts } from '../klss.js';

export const PANEL_KEYS = ['hillshade', 'open', 'contours'] as const;
export type PanelKey = (typeof PANEL_KEYS)[number];

/** One grey layer as PNG bytes. */
export function grayPng(gray: ArrayLike<number>, w: number, h: number): Uint8Array {
  const r = raster(w, h);
  pasteGray(r, gray, w, h, 0, 0);
  return encodePng(r);
}

/** The three panels as separate PNG layers. */
export function panelPngs(p: PanelSet): Record<PanelKey, Uint8Array> {
  return { hillshade: grayPng(p.hillshade, p.w, p.h), open: grayPng(p.open, p.w, p.h), contours: grayPng(p.contours, p.w, p.h) };
}

export const panelsOf = (deps: ReportDeps) => deps.panels ?? lidarPanels;
export const aerialOf = (deps: ReportDeps) => deps.aerial ?? ((f: string, n: string, u: string) => cachedAerial(f, n, u));

/** The aerial photo of a pick's window; the window is known without the lidar. */
export const pickAerialUrl = (x: JobCandidate): string => aerialUrlForWindow(pickWindow(x));

/**
 * A pick's kept point cloud: one file in the folder of its scan, shared by the served report, the saved
 * report and the showcase, so points read once for any of them are there for the others.
 */
export const pointsFile = (folder: string, id: string): string => join(folder, 'cache', id, 'points.json');

/** The kept point cloud of a pick, or null when there is none or it cannot be read. */
export function keptPoints(folder: string, id: string): PointPatch | null {
  try {
    const file = pointsFile(folder, id);
    if (!existsSync(file)) return null;
    const p = JSON.parse(readFileSync(file, 'utf8')) as PointPatch;
    return typeof p?.n === 'number' && typeof p.xy === 'string' && typeof p.z === 'string' ? p : null;
  } catch { return null; }
}

/** Best effort: points that cannot be kept are still used this time. */
export function keepPoints(folder: string, id: string, p: PointPatch): void {
  try {
    const file = pointsFile(folder, id);
    mkdirSync(join(folder, 'cache', id), { recursive: true });
    writeFileSync(file, JSON.stringify(p));
  } catch { /* used without keeping */ }
}

export interface PickLidar { panels: { panels: PanelSet; win: PickWindow }; surface?: HeightPatch }

/** The pick's panels, then its surface, each held to limit; null when the panels cannot be had. */
export async function readPickLidar(x: JobCandidate, deps: ReportDeps, limit: number): Promise<PickLidar | null> {
  let work: Promise<{ panels: PanelSet; win: PickWindow } | null>;
  try { work = panelsOf(deps)(x); } catch { return null; }
  const pw = await orNull(work, limit);
  if (!pw) return null;
  const out: PickLidar = { panels: pw };
  if (deps.surface) {
    const surface = await orNull(deps.surface(x), limit);
    if (surface) out.surface = surface;
  }
  return out;
}

/** What has arrived for a pick, with pictures as addresses (data URLs in the file, routes when served). */
export interface PickParts {
  ringFrac?: number;
  panels?: Record<PanelKey, string>;
  aerial?: string;
  surface?: HeightPatch;
  points?: PointPatch;
  note?: string;
  coords?: [number, number];
}

/** A pick's detail. The aerial photo is shown over the hillshade panel, so a pick without panels has no use for it. */
export function pickDetail(id: string, x: JobCandidate, g: PickParts): PickDetail {
  const d: PickDetail = { id, evidence: x.evidence };
  const parts = smallParts(x.components);
  if (parts) d.parts = parts;
  const criteria = criteriaFor(x.components, x.height_m, x.kind);
  if (criteria.length) d.criteria = criteria;
  d.alts = alternativesFor(x.components, x.alt, x.kind);
  if (g.panels) {
    if (g.ringFrac !== undefined) d.ringFrac = g.ringFrac;
    d.panels = g.panels;
    if (g.aerial) d.aerial = g.aerial;
  }
  if (g.surface) d.surface = g.surface;
  if (g.points) d.points = g.points;
  if (g.note) d.note = g.note;
  if (g.coords) d.coords = g.coords;
  return d;
}
