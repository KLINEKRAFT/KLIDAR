import type { AppState, Store } from '../state/store';
import { el, tapTarget } from '../ui/dom';
import { mountSheet } from '../ui/sheet';
import { showToast } from '../ui/toast';
import { defaultFinds } from '../ui/dock';
import type { FindsService } from './service';
import { buildKmz, buildZip, snapshotName, type SnapFile } from './export';
import type { Find } from './types';

/** Download each find's snapshots; a failed image is skipped, not fatal. */
async function gatherSnaps(finds: Find[], svc: FindsService): Promise<SnapFile[]> {
  const out: SnapFile[] = [];
  for (const f of finds) {
    const r = await svc.snapshots(f.id);
    if (!('data' in r)) continue;
    for (const [i, s] of r.data.entries()) {
      const b = await svc.snapshotBytes(s.path);
      if ('data' in b) out.push({ findId: f.id, name: snapshotName(f, i), bytes: b.data });
    }
  }
  return out;
}

/** Hand the file to the share sheet when the device has one, else download it. */
async function deliver(bytes: Uint8Array, name: string, type: string): Promise<void> {
  const blob = new Blob([bytes as BlobPart], { type });
  const file = typeof File === 'function' ? new File([blob], name, { type }) : null;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (file && nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = el('a', { attrs: { href: url, download: name } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const stamp = () => new Date().toISOString().slice(0, 10);

export function mountExportSheet(root: HTMLElement, store: Store<AppState>, svc: FindsService = defaultFinds()): void {
  mountSheet(root, store, 'export', (body) => {
    const run = async (btn: HTMLElement & { disabled?: boolean }, kind: 'kmz' | 'zip') => {
      const finds = store.get().finds;
      if (!finds.length) { showToast('No saved finds to export.'); return; }
      btn.disabled = true;
      const label = btn.textContent;
      btn.textContent = 'Preparing…';
      try {
        const snaps = await gatherSnaps(finds, svc);
        if (kind === 'kmz') await deliver(buildKmz(finds, snaps), `klidar-finds-${stamp()}.kmz`, 'application/vnd.google-earth.kmz');
        else await deliver(buildZip(finds, snaps), `klidar-finds-${stamp()}.zip`, 'application/zip');
      } catch {
        showToast('Export failed. Try again.');
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    };
    const kmz = tapTarget(el('button', { className: 'accent cap', text: 'Google Earth (KMZ)' }));
    const zip = tapTarget(el('button', { className: 'outline cap', text: 'ZIP (CSV, GeoJSON, images)' }));
    kmz.addEventListener('click', () => void run(kmz, 'kmz'));
    zip.addEventListener('click', () => void run(zip, 'zip'));
    const count = el('p', { className: 'mono hint' });
    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Export finds' })),
      el('p', { className: 'warn-box', text: 'These files hold the exact locations of every find. Keep them private. Do not post them or share them publicly; disturbing possible burial or archaeological sites is a crime under Oklahoma law and ARPA. To report a find, call the Oklahoma Archeological Survey at (405) 325-7211.' }),
      count,
      el('div', { className: 'acct-row' }, kmz, zip),
    );
    return (s) => { count.textContent = `${s.finds.length} find${s.finds.length === 1 ? '' : 's'}, with snapshots`; };
  });
}
