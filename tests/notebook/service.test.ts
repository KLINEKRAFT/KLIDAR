import { createFindsService } from '../../src/notebook/service';
import { ENGINE_VERSION } from '../../src/scan/pipeline';
import { fakeClient } from './fakeClient';
import { CANDS } from '../ui/fakeCandidates';

test('signed out: nothing touches the database or storage', async () => {
  const { client, calls } = fakeClient({ signedIn: false });
  const svc = createFindsService(client);
  expect(await svc.list()).toEqual({ error: 'signed-out' });
  expect(await svc.save(CANDS[0], ENGINE_VERSION)).toEqual({ error: 'signed-out' });
  expect(await svc.addSnapshot('f1', new Blob(['x']), { view: 'relief-15', width: 10, height: 10 })).toEqual({ error: 'signed-out' });
  expect(calls).toEqual([]);
});

test('save numbers the find and stores the candidate with status new and a first sighting', async () => {
  const { client, calls } = fakeClient({ seq: 7 });
  const r = await createFindsService(client).save(CANDS[0], ENGINE_VERSION);
  expect('data' in r && r.data.seq).toBe(7);
  const ins = calls.find((c) => c.op === 'insert' && c.table === 'finds')!.args as { payload: Record<string, unknown> };
  expect(ins.payload).toMatchObject({ seq: 7, lat: CANDS[0].lat, lng: CANDS[0].lng, score: 82, status: 'new', diameter_m: 26, height_m: 1.6, alt: 'Unknown' });
  const sight = calls.find((c) => c.op === 'insert' && c.table === 'find_sightings')!.args as { payload: Record<string, unknown> };
  expect(sight.payload).toMatchObject({ find_id: 'finds-1', score: 82, engine_version: ENGINE_VERSION });
});

test('remove deletes every file in the find folder (orphans too) before the row', async () => {
  const { client, calls } = fakeClient({ files: ['1.jpg', '2.jpg'], rows: { find_snapshots: [{ id: 's1', path: 'uid-1/f1/1.jpg' }] } });
  await createFindsService(client).remove('f1');
  const ops = calls.map((c) => `${c.op}:${c.table}`);
  expect(ops.indexOf('remove:find-snapshots')).toBeLessThan(ops.indexOf('delete:finds'));
  expect(calls.find((c) => c.op === 'remove')!.args).toEqual(['uid-1/f1/1.jpg', 'uid-1/f1/2.jpg']);
});

test('addSnapshot uploads into the user folder and records it', async () => {
  const { client, calls } = fakeClient();
  const r = await createFindsService(client).addSnapshot('f1', new Blob(['x'], { type: 'image/jpeg' }), { view: 'slope', width: 780, height: 1688 });
  const up = calls.find((c) => c.op === 'upload')!;
  expect(up.table).toBe('find-snapshots');
  expect((up.args as { path: string }).path).toMatch(/^uid-1\/f1\/\d+\.jpg$/);
  expect('data' in r && r.data.view).toBe('slope');
});

test('addSnapshot removes the uploaded image when its row cannot be recorded', async () => {
  const { client, calls } = fakeClient({ failInsert: 'find_snapshots' });
  const r = await createFindsService(client).addSnapshot('f1', new Blob(['x']), { view: 'slope', width: 1, height: 1 });
  expect('error' in r).toBe(true);
  const up = (calls.find((c) => c.op === 'upload')!.args as { path: string }).path;
  expect(calls.find((c) => c.op === 'remove')!.args).toEqual([up]);
});

test('save returns the find even when its first sighting cannot be recorded', async () => {
  const { client } = fakeClient({ failInsert: 'find_sightings', seq: 4 });
  const r = await createFindsService(client).save(CANDS[0], ENGINE_VERSION);
  expect('data' in r && r.data.seq).toBe(4);
});

test('migration: child rows must point at a find the caller owns', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync('supabase/migrations/20261211_notebook.sql', 'utf8');
  expect(sql).toMatch(/exists \(select 1 from public\.finds f where f\.id = find_id and f\.owner = auth\.uid\(\)\)/);
});

test('snapshots come back with short-lived signed URLs', async () => {
  const { client, calls } = fakeClient({ rows: { find_snapshots: [{ id: 's1', find_id: 'f1', path: 'uid-1/f1/1.jpg' }] } });
  const r = await createFindsService(client).snapshots('f1');
  expect('data' in r && r.data[0].url).toBe('https://signed/uid-1/f1/1.jpg');
  expect((calls.find((c) => c.op === 'sign')!.args as { ttl: number }).ttl).toBe(3600);
});

test('markMissing updates only the given finds', async () => {
  const { client, calls } = fakeClient();
  await createFindsService(client).markMissing(['a', 'b'], true);
  expect(calls[0]).toMatchObject({ op: 'update', table: 'finds', args: { payload: { last_scan_missing: true }, filters: [['id', ['a', 'b']]] } });
});
