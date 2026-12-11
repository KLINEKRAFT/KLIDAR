import type { AppState, Store } from '../state/store';
import { runTestSet, type SiteResult, type SiteStatus, type TestScan } from '../scan/evaluate';
import { startScan } from '../scan/client';
import { el, tapTarget } from './dom';
import { mountSheet } from './sheet';

const LABEL: Record<SiteStatus, string> = {
  caught: 'Caught',
  missed: 'Missed',
  'relief-seen': 'Relief check: seen',
  'relief-missed': 'Relief check: not seen',
  error: 'Could not scan',
};

const realScan: TestScan = (view) => startScan(view).done;

/** Scan accuracy: run the scan over each test site and show caught, missed and false hits. */
export function mountAccuracy(root: HTMLElement, store: Store<AppState>, scan: TestScan = realScan): void {
  mountSheet(root, store, 'accuracy', body => {
    const sites = store.get().knownSites.filter(s => s.is_test);
    const title = el('div', { className: 'sheet-title' }, el('h2', { text: 'Scan accuracy' }));
    if (!sites.length) {
      body.append(title, el('p', { className: 'hint', text: 'No test sites yet. Add exact known sites (4 or more decimals) and tick "Use in scan accuracy test".' }));
      return () => {};
    }
    const total = el('div', { className: 'mono acc-total', text: `${sites.length} test site${sites.length === 1 ? '' : 's'}` });
    const list = el('div', { className: 'acc-list' });
    const run = tapTarget(el('button', { className: 'accent cap', text: 'Run test' }));
    let running = false;
    run.addEventListener('click', async () => {
      if (running) return;
      running = true;
      run.setAttribute('disabled', '');
      list.replaceChildren();
      const results: SiteResult[] = [];
      for await (const r of runTestSet(sites, scan)) {
        if (store.get().sheet !== 'accuracy') break;
        results.push(r);
        list.append(el('div', { className: `ctx-row acc-${r.status}` },
          el('span', { text: r.site.name }),
          el('span', { className: 'mono hint', text: `${LABEL[r.status]}${r.status === 'error' ? '' : ` · ${r.falseHits} other`}` })));
        total.textContent = summary(results, sites.length);
      }
      running = false;
      run.removeAttribute('disabled');
    });
    body.append(title,
      el('p', { className: 'hint', text: 'Scans a 600 m box around each test site. "Other" counts candidates that are not the site; some may be real.' }),
      total, run, list);
    return () => {};
  });
}

function summary(rs: SiteResult[], n: number): string {
  const scored = rs.filter(r => r.status === 'caught' || r.status === 'missed');
  const caught = scored.filter(r => r.status === 'caught').length;
  const other = rs.reduce((s, r) => s + r.falseHits, 0);
  return `Caught ${caught} of ${scored.length} · ${other} other candidates${rs.length < n ? ` · ${rs.length}/${n} done` : ''}`;
}
