import type { AppState, Candidate, Store } from '../state/store';
import type { ScanStep } from '../scan/pipeline';
import { startScan, type KnownLatLng, type ScanJob, type ScanView } from '../scan/client';
import { el, tapTarget } from './dom';
import { frame } from './aug';
import { scramble } from './scramble';
import { showToast } from './toast';
import { SENSITIVITY } from '../state/prefs';
import { holdAwake } from './wake';

export const STEP_TEXT: Record<ScanStep, string> = {
  fetch: 'FETCHING ELEVATION · 1 M',
  clean: 'CLEANING',
  relief: 'BUILDING RELIEF · 3 SCALES',
  shapes: 'FINDING SHAPES',
  rank: 'RANKING',
};

const ERROR_TEXT: Record<string, string> = {
  'no-tiles': 'No 1 m lidar here yet',
  offline: 'Elevation service not responding. Try again.',
  'read-failed': 'Elevation service not responding. Try again.',
  unavailable: 'The elevation service is having trouble. Try again later.',
};

export interface RunScanOptions {
  scan?: (view: ScanView, known: KnownLatLng[]) => ScanJob;
  known?: KnownLatLng[];
  /** Called with the results before they are shown (e.g. to tag saved finds). */
  onResults?: (cands: Candidate[]) => Promise<Candidate[]>;
}

/** Run one scan of the view: the panel shows its steps, Cancel stops it. */
export async function runScan(root: HTMLElement, store: Store<AppState>, view: ScanView, opts: RunScanOptions = {}): Promise<void> {
  const { scan = startScan, known = [], onResults } = opts;
  if (store.get().terrainStatus === 'no-coverage') { showToast('No lidar here to scan'); return; }
  if (root.querySelector('.scan-panel')) return;

  const label = el('span', { className: 'mono scan-step' });
  const pct = el('span', { className: 'mono scan-pct', text: '0%' });
  const fill = el('i');
  const cancel = tapTarget(el('button', { className: 'outline cap scan-cancel', text: 'Cancel', attrs: { 'aria-label': 'Cancel scan' } }));
  const panel = frame(el('div', { className: 'panel scan-panel tracing', attrs: { role: 'status' } },
    el('div', { className: 'scan-head' }, el('span', { className: 'cap', text: 'SCANNING' }), pct),
    label,
    el('div', { className: 'scan-foot' }, el('div', { className: 'boot-bar' }, fill), cancel)));
  root.append(panel);
  document.body.classList.add('scanning');
  // The screen stays on while the scan runs: an auto-lock would suspend it halfway.
  const sleep = holdAwake();
  const finish = () => { panel.remove(); document.body.classList.remove('scanning'); sleep(); };

  const job = scan({ ...view, minScore: SENSITIVITY[store.get().sensitivity] }, known);
  let cancelled = false;
  cancel.addEventListener('click', () => { cancelled = true; job.cancel(); finish(); });
  job.onStep((s, p) => {
    pct.textContent = `${Math.round(p)}%`;
    fill.style.width = `${Math.round(p)}%`;
    void scramble(label, STEP_TEXT[s], { duration: 380 });
  });

  try {
    let cands = await job.done;
    if (cancelled) return;
    store.set({ lastSources: job.sources?.() ?? [] });
    if (onResults) cands = await onResults(cands).catch(() => cands);
    if (cancelled) return;
    panel.classList.remove('tracing');
    pct.textContent = '100%';
    fill.style.width = '100%';
    // Nothing here: the last area's candidates must not stay on screen as if they were this view's.
    if (!cands.length) { finish(); store.set({ candidates: [], dock: { expanded: false, index: 0 } }); showToast('No rises found in view'); return; }
    await scramble(label, `${cands.length} CANDIDATE${cands.length === 1 ? '' : 'S'}`, { duration: 380 });
    await new Promise((r) => setTimeout(r, 500));
    if (cancelled) return;
    finish();
    store.set({ candidates: cands, dock: { expanded: false, index: 0 } });
  } catch (e) {
    finish();
    if (cancelled) return;
    const code = (e as { code?: string }).code ?? 'read-failed';
    // Another scan took over the worker (Scan accuracy, for one); nothing went wrong.
    if (code === 'aborted') return;
    if (code === 'no-tiles') {
      const [w, s, ea, n] = view.bounds;
      store.set({ noCoverage: { lat: (s + n) / 2, lng: (w + ea) / 2 } });
      return;
    }
    showToast(ERROR_TEXT[code] ?? ERROR_TEXT['read-failed']);
  }
}
