import { altLine, measureLine } from '../scan/altText.js';
import type { AppState, Candidate, Store } from '../state/store';
import type { Detail, Section, Tile } from '../scan/detail';
import type { FindsService } from '../notebook/service';
import { requestDetail } from '../scan/client';
import { dismiss } from '../scan/dismissed';
import { el, tapTarget } from './dom';
import { icon } from './icons';
import { mountSheet } from './sheet';
import { showToast } from './toast';
import { defaultFinds, saveCandidate } from './dock';
import { soilAt, type SoilResult } from '../geo/soil';
import { formatCoord } from '../geo/format';

export interface CandidateSheetDeps {
  /** Soil at a point; only called when the user asks. */
  soil?: (lat: number, lng: number) => Promise<SoilResult>;
  svc?: FindsService;
  /** Sun tiles and cross-sections from the scan worker; null when its grid is gone. */
  detail?: (c: Candidate) => Promise<Detail | null>;
  /** Remember a dismissed position (localStorage by default). */
  onDismiss?: (c: Candidate) => void;
  /** Open a URL outside the app; only ever called from a tap. */
  openUrl?: (url: string) => void;
}

/** Apple Maps at the coordinates, with no label (nothing about the candidate leaves the phone). */
export const appleMapsUrl = (lat: number, lng: number) => `https://maps.apple.com/?ll=${lat.toFixed(6)},${lng.toFixed(6)}&z=17`;

const SVG = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, ...kids: (Node | string)[]) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  n.append(...kids);
  return n;
};
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** One sun-angle hillshade tile drawn into a canvas. */
function tileNode(t: Tile): HTMLElement {
  const canvas = el('canvas', { attrs: { width: String(t.size), height: String(t.size), role: 'img', 'aria-label': `Hillshade, sun from the ${t.label}` } });
  const ctx = (() => { try { return canvas.getContext('2d'); } catch { return null; } })();
  if (ctx) {
    const img = ctx.createImageData(t.size, t.size);
    for (let i = 0; i < t.pixels.length; i++) {
      const v = t.pixels[i];
      img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  return el('figure', { className: 'sun-tile' }, canvas, el('figcaption', { className: 'cap', text: t.label }), el('i', { className: 'sun-reticle' }));
}

/** Inline SVG profile with metre labels in Geist Mono. */
export function sectionSvg(s: Section, label: string, mid = true): SVGSVGElement {
  const W = 340, H = 96, padL = 46, padB = 16, padT = 8;
  const zMin = Math.min(...s.z), zMax = Math.max(...s.z);
  const span = Math.max(zMax - zMin, 0.5);
  const d0 = s.d[0], d1 = s.d[s.d.length - 1];
  const X = (d: number) => padL + ((d - d0) / (d1 - d0 || 1)) * (W - padL - 4);
  const Y = (z: number) => padT + (1 - (z - zMin) / span) * (H - padT - padB);
  const path = s.d.map((d, i) => `${i ? 'L' : 'M'}${X(d).toFixed(1)} ${Y(s.z[i]).toFixed(1)}`).join(' ');
  const text = (x: number, y: number, t: string, anchor = 'start') => svg('text', { x, y, 'text-anchor': anchor, class: 'xsec-num' }, t);
  return svg('svg', { class: 'xsec', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${label} cross-section` },
    svg('line', { x1: padL, x2: W - 4, y1: H - padB, y2: H - padB, class: 'xsec-axis' }),
    mid ? svg('line', { x1: X(0), x2: X(0), y1: padT, y2: H - padB, class: 'xsec-mid' }) : '',
    svg('path', { d: path, class: 'xsec-line' }),
    text(padL - 4, Y(zMax) + 4, `+${fmt(Math.round((zMax - zMin) * 10) / 10)} m`, 'end'),
    text(padL - 4, H - padB, '0', 'end'),
    text(padL, H - 2, `${d0} m`),
    text(W - 4, H - 2, `${d1} m`, 'end'));
}

function evidenceRows(c: Candidate): HTMLElement[] {
  const k = c.components;
  if (!k) return [el('p', { className: 'mono hint', text: c.evidence.join(' · ') })];
  const row = (label: string, v: number, neg = false) => el('div', { className: `ev-row${neg ? ' neg' : ''}` },
    el('span', { className: 'ev-label', text: label }),
    el('span', { className: 'ev-bar' }, el('i', { style: { width: `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%` } })),
    el('span', { className: 'mono ev-val', text: neg ? `-${Math.round(v * 100)}` : String(Math.round(v * 100)) }));
  if (k.large) {
    return [
      row('Steep sides', k.large.steep),
      row('Height', k.large.tall),
      row('Compact', k.large.compact),
      row('Dome match', k.large.match),
      row('Platform shape', k.large.platform),
      ...k.penalties.map((p) => row(p.label, p.weight, true)),
    ];
  }
  return [
    row('Seen across scales', k.persistence),
    row('Dome match', k.match),
    row('Roundness', k.roundness),
    row('Height in range', k.height),
    ...(k.ditch ? [row('Ring ditch', k.ditch)] : []),
    ...k.penalties.map((p) => row(p.label, p.weight, true)),
  ];
}

/** Screen 6: one candidate in full. */
export function mountCandidateSheet(root: HTMLElement, store: Store<AppState>, deps: CandidateSheetDeps = {}): void {
  const svc = deps.svc ?? defaultFinds();
  const detail = deps.detail ?? requestDetail;
  const onDismiss = deps.onDismiss ?? ((c: Candidate) => dismiss(c));
  const soil = deps.soil ?? ((lat: number, lng: number) => soilAt(lat, lng));
  const openUrl = deps.openUrl ?? ((u: string) => { window.open(u, '_blank', 'noopener'); });

  mountSheet(root, store, 'candidate', (body) => {
    const c = store.get().candidates.find((x) => x.id === store.get().candidateId);
    if (!c) {
      body.append(el('div', { className: 'sheet-title' }, el('h2', { text: 'Candidate' })), el('p', { className: 'hint', text: 'This candidate is no longer in view. Scan again.' }));
      return () => {};
    }
    const tiles = el('div', { className: 'sun-grid' }, ...[0, 1, 2, 3].map(() => el('div', { className: 'sun-tile wait' })));
    const sections = el('div', { className: 'xsec-wrap' }, el('p', { className: 'hint', text: 'Reading the scan…' }));
    const axes = el('p', { className: 'mono hint' });
    void detail(c).then((d) => {
      if (!d) {
        tiles.replaceChildren(el('p', { className: 'hint', text: 'Scan again to see the sun-angle views and cross-sections.' }));
        sections.replaceChildren();
        return;
      }
      tiles.replaceChildren(...d.tiles.map(tileNode));
      sections.replaceChildren(
        el('div', { className: 'cap', text: 'Long axis' }), sectionSvg(d.long, 'Long axis'),
        el('div', { className: 'cap', text: 'Short axis' }), sectionSvg(d.short, 'Short axis'));
      axes.textContent = `${Math.round(d.longM)} m long · ${Math.round(d.shortM)} m wide · elongation ${(d.longM / Math.max(d.shortM, 1)).toFixed(1)}`;
    }, () => tiles.replaceChildren(el('p', { className: 'hint', text: 'Scan again to see the sun-angle views and cross-sections.' })));

    // Soil is looked up only on request, so the candidate's spot is not sent anywhere on its own.
    const soilLine = el('div', { className: 'soil-line' });
    const soilBtn = tapTarget(el('button', { className: 'outline cap', text: 'Look up soil' })) as HTMLButtonElement;
    soilBtn.addEventListener('click', () => {
      soilBtn.disabled = true;
      soilBtn.textContent = 'Looking up…';
      void soil(c.lat, c.lng).then((r) => {
        soilLine.replaceChildren('data' in r
          ? el('p', { className: 'mono hint', text: [r.data.name, r.data.drainage, r.data.order].filter(Boolean).join(' · ') })
          : el('p', { className: 'hint', text: r.error === 'offline' ? 'Offline. Try again with a connection.' : 'No soil survey here.' }));
      });
    });
    soilLine.append(soilBtn);

    const save = tapTarget(el('button', { className: `${c.findId ? 'outline' : 'accent'} cap cand-act` }, icon('bookmark'), c.findId ? `Saved · ${c.findNumber}` : 'Save'));
    save.addEventListener('click', () => void saveCandidate(store.get().candidates.find((x) => x.id === c.id) ?? c, store, svc, save).then((ok) => {
      if (ok) { save.className = 'outline cap cand-act'; save.replaceChildren(icon('bookmark'), `Saved · ${store.get().candidates.find((x) => x.id === c.id)?.findNumber ?? ''}`); }
    }));
    const three = tapTarget(el('button', { className: 'outline cap cand-act' }, icon('box'), '3D'));
    three.addEventListener('click', () => store.set({ sheet: 'none', page: { name: 'points', lat: c.lat, lng: c.lng, label: `${c.id} · ${c.title}` } }));
    const maps = tapTarget(el('button', { className: 'outline cap cand-act', text: 'Maps' }));
    maps.addEventListener('click', () => openUrl(appleMapsUrl(c.lat, c.lng)));
    const drop = tapTarget(el('button', { className: 'outline cap cand-act', text: 'Dismiss' }));
    drop.addEventListener('click', () => {
      onDismiss(c);
      const left = store.get().candidates.filter((x) => x.id !== c.id);
      store.set({ candidates: left, sheet: 'none', candidateId: null, dock: { expanded: store.get().dock.expanded && left.length > 0, index: 0 } });
      showToast(`${c.id} dismissed. It stays hidden on later scans.`);
    });

    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: `${c.id} · ${c.title}` }), el('span', { className: 'mono cand-score', text: String(c.score) })),
      c.recorded ? el('p', { className: 'cap', text: 'Already recorded' }) : '',
      tiles,
      el('div', { className: 'cap sec', text: 'Cross-sections' }), sections,
      el('div', { className: 'cap sec', text: 'Measurements' }),
      el('p', { className: 'mono hint', text: measureLine(c.alt, c.diameterM, c.riseM, c.kind) }),
      axes,
      el('p', { className: 'mono hint', text: formatCoord(c.lat, c.lng, store.get().coordFormat) }),
      el('div', { className: 'cap sec', text: 'Soil · USDA SSURGO' }), soilLine,
      el('div', { className: 'cap sec', text: 'Evidence' }), ...evidenceRows(c),
      el('p', { className: 'hint', text: altLine(c.alt, c.kind) }),
      el('div', { className: 'acct-row cand-detail-acts' }, save, three, maps, drop),
    );
    return () => {};
  });
}
