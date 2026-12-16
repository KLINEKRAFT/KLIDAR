import { unzipSync, strFromU8 } from 'fflate';
import { createStore } from '../../src/state/store';
import { initialState, type AppState } from '../../src/state/store';
import { findsCsv, findsGeoJson, findsKml, buildKmz, buildZip, snapshotName } from '../../src/notebook/export';
import { mountExportSheet } from '../../src/notebook/exportSheet';
import { fakeFinds, mkFind } from './fakeFinds';

const A = mkFind({ id: 'a', seq: 7, notes: 'He said "maybe", near the creek\nsecond line' });
const B = mkFind({ id: 'b', seq: 8, outline: [[-94.57, 35.31], [-94.56, 35.31], [-94.56, 35.32]], alt: 'Pond & dam <fill>' });

describe('notebook exports', () => {
  it('CSV quotes commas, quotes and newlines (RFC 4180)', () => {
    const csv = findsCsv([A]);
    const [head] = csv.split('\r\n');
    expect(head).toBe('number,status,confidence,score,lat,lng,height_m,diameter_m,alt,first_seen,last_seen,notes');
    expect(csv).toContain('"He said ""maybe"", near the creek\nsecond line"');
    expect(csv).toContain('N-07,new,');
  });

  // KL-048: a leading tab or carriage return also lets a spreadsheet run the cell.
  it('CSV neutralises text that a spreadsheet would run as a formula', () => {
    for (const lead of ['=', '+', '-', '@', '\t=', '\r=']) {
      const csv = findsCsv([mkFind({ id: 'x', seq: 1, notes: `${lead}HYPERLINK("http://x")` })]);
      const notes = csv.split('\r\n')[1].split(',').slice(11).join(',');
      expect(notes.replace(/^"/, '').startsWith("'"), JSON.stringify(lead)).toBe(true);
    }
  });

  it('GeoJSON uses a polygon when an outline exists, else a point', () => {
    const fc = findsGeoJson([A, B]);
    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features[0].geometry.type).toBe('Point');
    expect(fc.features[1].geometry.type).toBe('Polygon');
    const ring = (fc.features[1].geometry as { coordinates: number[][][] }).coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(fc.features[1].properties.number).toBe('N-08');
  });

  it('KML escapes & < > and links snapshot images', () => {
    const kml = findsKml([B], new Map([['b', ['N-08-1.jpg']]]));
    expect(kml).toContain('Pond &amp; dam &lt;fill&gt;');
    expect(kml).not.toContain('dam <fill>');
    expect(kml).toContain('<![CDATA[');
    expect(kml).toContain('<name>N-08</name>');
    expect(kml).toContain('files/N-08-1.jpg');
  });

  it('KMZ unzips to doc.kml plus files/', () => {
    const z = unzipSync(buildKmz([A, B], [{ findId: 'b', name: snapshotName(B, 0), bytes: new Uint8Array([9]) }]));
    expect(Object.keys(z).sort()).toEqual(['doc.kml', 'files/N-08-1.jpg']);
    expect(strFromU8(z['doc.kml'])).toContain('files/N-08-1.jpg');
  });

  it('ZIP unzips to CSV, GeoJSON and snapshots/', () => {
    const z = unzipSync(buildZip([A], [{ findId: 'a', name: snapshotName(A, 1), bytes: new Uint8Array([1]) }]));
    expect(Object.keys(z).sort()).toEqual(['klidar-finds.csv', 'klidar-finds.geojson', 'snapshots/N-07-2.jpg']);
  });

  it('export sheet has no warning box and still shows the find count and both buttons', () => {
    const root = document.createElement('div');
    const store = createStore<AppState>({ ...initialState(), sheet: 'export', finds: [A, B], account: { email: 'c@x' } } as AppState);
    mountExportSheet(root, store, fakeFinds({}, [A, B]));
    const text = root.textContent ?? '';
    expect(root.querySelector('.warn-box')).toBeNull();
    expect(text).not.toMatch(/Archeological Survey|crime|Keep them private/i);
    expect(text).toContain('2 finds, with snapshots');
    expect(text).toContain('Google Earth (KMZ)');
    expect(text).toContain('ZIP (CSV, GeoJSON, images)');
  });

  it('the KML carries no possibility footer', () => {
    expect(findsKml([A], new Map())).not.toMatch(/not a confirmed site/i);
  });
  it('with no finds there is nothing to export, so both buttons wait', () => {
    const root = document.createElement('div');
    const store = createStore<AppState>({ ...initialState(), sheet: 'export', finds: [], account: { email: 'c@x' } } as AppState);
    mountExportSheet(root, store, fakeFinds({}, []));
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.acct-row button')];
    expect(buttons.length).toBe(2);
    expect(buttons.every((b) => b.disabled)).toBe(true);
    store.set({ finds: [A] });
    expect(buttons.every((b) => !b.disabled)).toBe(true);
  });
});
