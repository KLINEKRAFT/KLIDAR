import type { AppState, Store } from '../state/store';
import { SAMPLE_CANDIDATES } from '../data/sampleCandidates';
import { el } from './dom';
import { frame } from './aug';
import { scramble } from './scramble';
import { showToast } from './toast';

const STEPS = ['FETCHING ELEVATION · 1 M', 'BUILDING RELIEF · 3 SCALES', 'DETECTING SHAPES', 'RULING OUT PONDS AND ROADS'];

// Stand-in for the real scan (next build): runs the scanning animation and then shows
// the labelled sample candidates. The real scan will drive the same panel from its steps.
export async function runScanPreview(root: HTMLElement, store: Store<AppState>, opts: { stepMs?: number } = {}): Promise<void> {
  const { stepMs = 800 } = opts;
  if (store.get().terrainStatus === 'no-coverage') {
    showToast('No lidar here to scan');
    return;
  }
  if (root.querySelector('.scan-panel')) return;
  store.set({ candidates: [], dock: { expanded: false, index: 0 } });

  const label = el('span', { className: 'mono scan-step' });
  const pct = el('span', { className: 'mono scan-pct', text: '0%' });
  const fill = el('i');
  const panel = frame(el('div', { className: 'panel scan-panel tracing', attrs: { role: 'status' } },
    el('div', { className: 'scan-head' }, el('span', { className: 'cap', text: 'PREVIEW' }), pct),
    label,
    el('div', { className: 'boot-bar' }, fill)));
  root.append(panel);

  for (let i = 0; i < STEPS.length; i++) {
    const p = Math.round(((i + 1) / STEPS.length) * 100);
    pct.textContent = `${p}%`;
    fill.style.width = `${p}%`;
    await Promise.all([scramble(label, STEPS[i], { duration: 420 }), new Promise(r => setTimeout(r, stepMs))]);
  }
  panel.classList.remove('tracing');
  await scramble(label, `${SAMPLE_CANDIDATES.length} SAMPLE CANDIDATES`, { duration: 420 });
  await new Promise(r => setTimeout(r, 500));
  panel.remove();
  store.set({ candidates: SAMPLE_CANDIDATES });
}
