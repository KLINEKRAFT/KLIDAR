import type { AppState, Store } from '../state/store';
import { runTestSet, type SiteResult, type SiteStatus, type TestScan } from '../scan/evaluate';
import { startScan } from '../scan/client';
import { defaultService, refreshSites, type SitesService } from '../data/service';
import { ENGINE_VERSION } from '../scan/pipeline';
import { cutoffs, labelSets, partMeans, rankAgreement, rescanFinds, type Rescan } from '../scan/labels';
import { findNumber, STATUS_LABEL, type Find } from '../notebook/types';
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

/** Scan accuracy: how the score ranks Colin's labelled finds, and a run over the test sites. */
export function mountAccuracy(root: HTMLElement, store: Store<AppState>, scan: TestScan = realScan, svc: SitesService = defaultService()): void {
  mountSheet(root, store, 'accuracy', body => {
    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Scan accuracy' }), el('span', { className: 'cap', text: `Engine ${ENGINE_VERSION}` })),
      labelsSection(store, scan),
      testSitesSection(store, scan, svc),
    );
    return () => {};
  });
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const agreementText = (v: number | null) =>
  v === null ? 'Needs at least one of each to compare.' : `A Promising find outscores a Ruled-out one in ${pct(v)} of pairs (50% is chance).`;

function cutoffTable(pos: number[], neg: number[]): HTMLElement {
  return el('div', { className: 'acc-cutoffs' },
    ...cutoffs(pos, neg).map(r => el('div', { className: 'ctx-row' },
      el('span', { className: 'mono', text: `${r.min}+` }),
      el('span', { className: 'mono hint', text: `keeps ${r.promising} of ${pos.length} Promising · ${r.ruledOut} of ${neg.length} Ruled out` }))));
}

const PARTS: [keyof Omit<ReturnType<typeof partMeans>, 'n' | 'flags'>, string][] = [
  ['persistence', 'Scales seen'], ['match', 'Dome match'], ['roundness', 'Roundness'], ['height', 'Height in range'],
];

function partsTable(rs: Rescan[]): HTMLElement {
  const p = partMeans(rs.filter(r => r.find.status === 'promising'));
  const n = partMeans(rs.filter(r => r.find.status === 'ruled_out'));
  const row = (label: string, a: string, b: string) => el('div', { className: 'ctx-row acc-part' },
    el('span', { text: label }), el('span', { className: 'mono hint', text: `${a} · ${b}` }));
  const flags = [...new Set([...Object.keys(p.flags), ...Object.keys(n.flags)])].sort();
  return el('div', { className: 'acc-parts' },
    el('div', { className: 'cap sec', text: 'Score parts · Promising · Ruled out' }),
    ...PARTS.map(([k, label]) => row(label, pct(p[k]), pct(n[k]))),
    ...flags.map(f => row(`Flag: ${f}`, `${p.flags[f] ?? 0} of ${p.n}`, `${n.flags[f] ?? 0} of ${n.n}`)));
}

function labelsSection(store: Store<AppState>, scan: TestScan): HTMLElement {
  const sets = labelSets(store.get().finds);
  const node = el('div', { className: 'acc-labels' }, el('div', { className: 'cap sec', text: 'Your labels' }));
  if (!sets.promising.length && !sets.ruledOut.length) {
    node.append(el('p', { className: 'hint', text: 'Mark finds Promising or Ruled out in the notebook to see how well the score ranks them.' }));
    return node;
  }
  const scores = (fs: Find[]) => fs.map(f => f.score);
  const counts = el('div', { className: 'mono acc-total', text: `${sets.promising.length} Promising · ${sets.ruledOut.length} Ruled out` });
  const agree = el('p', { className: 'acc-agree', text: `Saved scores: ${agreementText(rankAgreement(scores(sets.promising), scores(sets.ruledOut)))}` });
  let table = cutoffTable(scores(sets.promising), scores(sets.ruledOut));
  const detail = el('div', {});
  const list = el('div', { className: 'acc-list' });
  const run = tapTarget(el('button', { className: 'outline cap', text: 'Rescan labelled finds' }));
  let running = false;
  run.addEventListener('click', async () => {
    if (running) return;
    running = true;
    run.setAttribute('disabled', '');
    list.replaceChildren();
    const rs: Rescan[] = [];
    for await (const r of rescanFinds(store.get().finds, scan)) {
      if (store.get().sheet !== 'accuracy') break;
      rs.push(r);
      const now = r.score === null ? 'could not scan' : r.seen ? `${r.find.score} → ${r.score}` : `${r.find.score} → not flagged`;
      list.append(el('div', { className: 'ctx-row' },
        el('span', { text: `${findNumber(r.find)} · ${STATUS_LABEL[r.find.status]}` }),
        el('span', { className: 'mono hint', text: now })));
    }
    const ok = rs.filter(r => r.score !== null);
    const pos = ok.filter(r => r.find.status === 'promising').map(r => r.score!);
    const neg = ok.filter(r => r.find.status === 'ruled_out').map(r => r.score!);
    agree.textContent = `Engine ${ENGINE_VERSION}: ${agreementText(rankAgreement(pos, neg))}`;
    const next = cutoffTable(pos, neg);
    table.replaceWith(next);
    table = next;
    detail.replaceChildren(partsTable(ok));
    running = false;
    run.removeAttribute('disabled');
  });
  node.append(counts, agree, table, run, detail, list,
    el('p', { className: 'hint', text: 'Promising and Ruled out are your own calls, not confirmed sites. With fewer than 10 of each, treat these numbers as rough. Rescan reads the public 1 m lidar around each find, as a normal scan does.' }));
  return node;
}

function testSitesSection(store: Store<AppState>, scan: TestScan, svc: SitesService): HTMLElement {
  const sites = store.get().knownSites.filter(s => s.is_test);
  const node = el('div', { className: 'acc-tests' }, el('div', { className: 'cap sec', text: 'Test sites' }));
  if (!sites.length) {
    node.append(el('p', { className: 'hint', text: 'No test sites yet. Add exact known sites (4 or more decimals) and tick "Use in scan accuracy test".' }));
    return node;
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
      // Keep the result on the site so its sheet can show it. A failed save only means the sheet shows the older result.
      if (r.status !== 'error') await svc.update(r.site.id, { engine_score: r.score, engine_version: ENGINE_VERSION });
      list.append(el('div', { className: `ctx-row acc-${r.status}` },
        el('span', { text: r.site.name }),
        el('span', { className: 'mono hint', text: `${LABEL[r.status]}${r.status === 'error' ? '' : ` · ${r.falseHits} other`}` })));
      total.textContent = summary(results, sites.length);
    }
    await refreshSites(store, svc);
    running = false;
    run.removeAttribute('disabled');
  });
  node.append(
    el('p', { className: 'hint', text: 'Scans a 600 m box around each test site. "Other" counts candidates that are not the site; some may be real.' }),
    total, run, list);
  return node;
}

function summary(rs: SiteResult[], n: number): string {
  const scored = rs.filter(r => r.status === 'caught' || r.status === 'missed');
  const caught = scored.filter(r => r.status === 'caught').length;
  const other = rs.reduce((s, r) => s + r.falseHits, 0);
  return `Caught ${caught} of ${scored.length} · ${other} other candidates${rs.length < n ? ` · ${rs.length}/${n} done` : ''}`;
}
