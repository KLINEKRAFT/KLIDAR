import { titleFor, measureLine } from '../scan/altText.js';
import { RIDGE_ALT } from '../scan/ridges.js';
import type { AppState, Store } from '../state/store';
import { el, listItem, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';
import { frame } from '../ui/aug';
import { showToast as toast } from '../ui/toast';
import { toKnownLatLng } from '../data/knownSites';
import { createHuntsService, type Hunt, type HuntCandidate, type HuntsService } from './service';
import { toQueueCandidates } from './queue';
import { matchFinds } from '../notebook/match';
import { findNumber } from '../notebook/types';

const STATUS: Record<Hunt['status'], string> = { queued: 'Queued', running: 'Scanning', paused: 'Paused', done: 'Finished' };
const LAW = 'Every result is a possible mound for desk review, not confirmed sites. Never dig or visit; possible burials are protected by Oklahoma law (21 O.S. 1168) and ARPA. Report to the Oklahoma Archeological Survey, (405) 325-7211.';

const progress = (h: Hunt) => {
  const pct = h.tiles_total ? Math.round(((h.tiles_done + h.tiles_failed) / h.tiles_total) * 100) : 0;
  const bar = el('div', { className: 'hunt-bar', attrs: { role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' } }, el('i', { style: { width: `${pct}%` } }));
  return bar;
};
const tilesLine = (h: Hunt) => `${h.tiles_done} of ${h.tiles_total} tiles`;

/** Hunts: big-area scans that run on the server and leave a ranked review queue. */
export function mountHuntsPage(root: HTMLElement, store: Store<AppState>, svc: HuntsService = createHuntsService()): void {
  const host = el('div');
  root.append(host);
  let hunts: Hunt[] | null = null;
  let queue: { huntId: string; rows: HuntCandidate[] } | null = null;
  let scanning = false;
  let scannedNow = 0;
  let armed = false;
  let disarm: ReturnType<typeof setTimeout> | undefined;
  /** Counts scan loops, so one that was stopped cannot carry on beside a newer one. */
  let run = 0;
  let error = '';
  let lastKey = '';

  const isOpen = () => store.get().page.name === 'hunts';
  const refresh = async () => {
    const r = await svc.list();
    if ('error' in r) error = r.error === 'offline' ? "Can't reach your hunts right now" : 'Could not load hunts';
    else { hunts = r.data; error = ''; }
    paint(true);
  };
  const loadQueue = async (huntId: string) => {
    const r = await svc.candidates(huntId);
    if ('data' in r && store.get().huntId === huntId) { queue = { huntId, rows: r.data }; paint(true); }
  };

  const render = (s: AppState) => {
    const key = `${s.page.name}|${s.account?.email ?? ''}|${s.huntId ?? ''}`;
    if (key === lastKey) return;
    const wasOpen = lastKey.startsWith('hunts|');
    lastKey = key;
    if (s.page.name !== 'hunts') { host.replaceChildren(); scanning = false; return; }
    armed = false;
    // Also when the page was opened before the account was known (a cold start at #/hunts).
    if (s.account && (!wasOpen || hunts === null)) void refresh();
    if (s.account && s.huntId && queue?.huntId !== s.huntId) { queue = null; void loadQueue(s.huntId); }
    paint(true);
    if (!wasOpen) host.querySelector<HTMLElement>('h1')?.focus();
  };

  const paint = (force = false) => {
    if (!force || !isOpen()) return;
    const s = store.get();
    host.replaceChildren(page(s));
  };

  const scanLoop = async (huntId: string) => {
    if (scanning) return;
    const mine = ++run;
    scanning = true; scannedNow = 0; paint(true);
    while (scanning && run === mine && isOpen()) {
      const r = await svc.work();
      // Stopped, or stopped and started again, while that request was out.
      if (run !== mine) return;
      if ('error' in r) { toast(r.error === 'signed-out' ? 'Sign in again to keep scanning' : "Can't reach the scan server right now"); break; }
      scannedNow += r.data.scanned;
      await refresh();
      if (run !== mine) return;
      if (store.get().huntId === huntId) void loadQueue(huntId);
      if (r.data.idle) break;
    }
    scanning = false;
    paint(true);
  };

  const openCandidate = (h: Hunt, rows: HuntCandidate[], i: number) => {
    // A result on a spot that is already a saved find opens as that find, so Save cannot add it twice.
    const { matches } = matchFinds(toQueueCandidates(rows, toKnownLatLng(store.get().knownSites)), store.get().finds);
    const cands = toQueueCandidates(rows, toKnownLatLng(store.get().knownSites)).map((x) => {
      const f = matches.get(x.id);
      return f ? { ...x, findId: f.id, findNumber: findNumber(f) } : x;
    });
    const c = cands[i];
    void svc.markSeen(rows[i].id);
    rows[i].seen = true;
    store.set({
      page: { name: 'map' }, candidates: cands, candidateId: c.id, sheet: 'candidate',
      dock: { expanded: false, index: i }, huntArea: h.area.coordinates[0],
    });
    window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { lng: c.lng, lat: c.lat, zoom: 17 } }));
  };

  const listView = (s: AppState): HTMLElement[] => {
    const add = tapTarget(el('button', { className: 'accent cap', text: 'New hunt' }));
    add.addEventListener('click', () => store.set({ page: { name: 'map' }, huntDraw: { points: [] }, sheet: 'none' }));
    const rows = (hunts ?? []).map((h) => {
      const r = frame(el('button', { className: 'panel hunt-row' },
        el('span', { className: 'hunt-mid' },
          el('span', { className: 'hunt-name', text: h.name }),
          el('span', { className: 'mono hint', text: `${STATUS[h.status]} · ${tilesLine(h)} · ${Math.round(h.area_km2)} km2` }),
          progress(h))));
      r.addEventListener('click', () => store.set({ huntId: h.id }));
      return listItem(r);
    });
    return [
      el('p', { className: 'lede', text: 'Scan a whole area, tile by tile, with the same scan as the map. Results wait here as a ranked queue of possible mounds.' }),
      el('div', { className: 'acct-row hunt-head' }, el('span', { className: 'mono hint', text: hunts ? `${hunts.length} hunts` : error || 'Loading...' }), add),
      el('div', { className: 'hunt-list', attrs: { role: 'list' } }, ...(hunts && !hunts.length ? [el('p', { className: 'empty', text: 'No hunts yet. Tap New hunt and outline an area on the map.' })] : rows)),
      el('p', { className: 'mono hint', text: LAW }),
    ];
  };

  const detailView = (s: AppState, h: Hunt): HTMLElement[] => {
    const all = tapTarget(el('button', { className: 'outline cap', text: 'All hunts' }));
    all.addEventListener('click', () => store.set({ huntId: null }));
    const scan = tapTarget(el('button', { className: scanning ? 'outline cap' : 'accent cap', text: scanning ? 'Stop' : 'Scan now' }));
    scan.addEventListener('click', () => { if (scanning) { scanning = false; run++; paint(true); } else void scanLoop(h.id); });
    if (h.status === 'done' || h.status === 'paused') (scan as HTMLButtonElement).disabled = !scanning;
    const pause = tapTarget(el('button', { className: 'outline cap', text: h.status === 'paused' ? 'Resume' : 'Pause' }));
    (pause as HTMLButtonElement).disabled = h.status === 'done';
    pause.addEventListener('click', async () => {
      const r = await svc.setPaused(h.id, h.status !== 'paused');
      if ('error' in r) toast('Could not change the hunt'); else void refresh();
    });
    const del = tapTarget(el('button', { className: 'outline cap', text: armed ? 'Tap again to delete' : 'Delete' }));
    del.addEventListener('click', async () => {
      if (!armed) {
        armed = true; del.textContent = 'Tap again to delete';
        // The second tap has to follow soon; an armed button left on screen is a delete waiting for a stray tap.
        clearTimeout(disarm);
        disarm = setTimeout(() => { armed = false; paint(true); }, 4000);
        return;
      }
      clearTimeout(disarm);
      armed = false;
      const r = await svc.remove(h.id);
      if ('error' in r) { toast('Could not delete the hunt'); return; }
      hunts = (hunts ?? []).filter((x) => x.id !== h.id);
      queue = null;
      store.set({ huntId: null });
    });
    const rows = queue?.huntId === h.id ? queue.rows : null;
    const cands = rows ? toQueueCandidates(rows, toKnownLatLng(s.knownSites)) : [];
    const list = el('div', { className: 'hunt-list', attrs: { role: 'list' } },
      ...(!rows ? [el('p', { className: 'mono hint', text: 'Loading the queue...' })]
        : !rows.length ? [el('p', { className: 'empty', text: h.tiles_done ? 'Nothing scored high enough yet.' : 'No tiles scanned yet.' })]
        : cands.map((c, i) => {
          const r = frame(el('button', { className: 'panel queue-row' },
            el('span', { className: 'mono find-num', text: c.id }),
            el('span', { className: 'find-mid' },
              el('span', { className: 'cap', text: c.recorded ? 'Recorded site nearby' : c.alt === 'Unknown' ? 'Possible mound' : titleFor(c.alt) !== 'Possible mound' ? titleFor(c.alt) : `Possible mound · or ${c.alt.toLowerCase()}` }),
              el('span', { className: 'mono hint', text: c.alt === RIDGE_ALT ? measureLine(c.alt, c.diameterM, c.riseM) : `${c.riseM} m rise · ${c.diameterM} m across` })),
            rows[i].seen ? '' : el('i', { className: 'unseen', attrs: { 'aria-label': 'Not reviewed' } }),
            el('span', { className: 'mono cand-score', text: String(c.score) })));
          r.addEventListener('click', () => openCandidate(h, rows, i));
          return listItem(r);
        })));
    const extra = [h.tiles_no_lidar ? `${h.tiles_no_lidar} without 1 m lidar` : '', h.tiles_failed ? `${h.tiles_failed} could not be read` : ''].filter(Boolean).join(' · ');
    return [
      el('div', { className: 'acct-row hunt-head' }, el('span', { className: 'cap', text: STATUS[h.status] }), all),
      el('p', { className: 'mono hint', text: `${tilesLine(h)} · ${Math.round(h.area_km2)} km2${extra ? ` · ${extra}` : ''}` }),
      progress(h),
      el('div', { className: 'hunt-acts' }, scan, pause, del),
      el('p', { className: 'mono hint', text: scanning ? `Scanning on the server... ${scannedNow} tiles scanned. Keep this page open.`
        : scannedNow ? `${scannedNow} tiles scanned. The server also scans once a day on its own.` : 'The server scans once a day on its own; Scan now keeps it going while this page is open.' }),
      el('h3', { text: `Review queue${rows ? ` · ${rows.length}` : ''}` }),
      list,
      el('p', { className: 'mono hint', text: LAW }),
    ];
  };

  const page = (s: AppState): HTMLElement => {
    const back = tapTarget(frame(el('button', { className: 'panel btn', attrs: { 'aria-label': 'Back to map' } }, icon('chevronLeft'))));
    back.addEventListener('click', () => store.set({ page: { name: 'map' } }));
    const h = s.huntId ? hunts?.find((x) => x.id === s.huntId) : undefined;
    const body = !s.account ? [el('p', { className: 'lede', text: 'Sign in from Settings to run hunts.' })]
      : h ? detailView(s, h) : listView(s);
    return el('div', { className: 'page' },
      el('header', { className: 'page-head' }, back, el('span', { className: 'cap page-kicker', text: 'Private to you' })),
      el('main', { className: 'page-body', attrs: { 'aria-label': 'Hunts' } }, el('h1', { text: h ? h.name : 'Hunts', attrs: { tabindex: '-1' } }), ...body));
  };

  store.subscribe(render);
  render(store.get());
}
