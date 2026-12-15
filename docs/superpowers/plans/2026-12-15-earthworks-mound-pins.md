# Earthworks Mound Pins Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the Earthworks section, a park with mound pins shows those pins instead of its town pin, and its page lists every mound with one tap to its 3D point cloud.

**Architecture:** Mound pins are already known sites with a park prefix (`US-nnn:<suffix>`), owner-only in Supabase. This plan only changes what reads them: the public map layer drops a park's town marker when the park has any known-site row, the park page gains a Mounds section built from the same rows, and the 3D page learns to go back to the park it was opened from. No schema change, no migration, nothing new in `data/earthworks`.

**Tech Stack:** TypeScript 5.9, plain DOM (`el()`), MapLibre GL 5, Vitest 3 with jsdom.

**Spec:** `docs/superpowers/specs/2026-12-15-earthworks-mound-pins-design.md`

## Global Constraints

- Mound and known-site positions are never committed: not in fixtures, tests, docs, commit messages or the PR text. Tests use made-up coordinates. `CLAUDE.md` rule 4 stands.
- `known_sites` stays owner-only. Signed out, the Earthworks map and pages are exactly as today.
- Accent fill only on the one primary action on a screen. In the Mounds section that is `Mounds on the map`; everything else is outline or plain.
- Geist Mono (`mono` class) for every number. Chamfered panels, no rounded corners.
- No copy that encourages visiting, digging or sharing a location. No emojis.
- Tests first. `npm test` and `npx tsc --noEmit` clean before each commit. Check UI at 390 x 844 at 2x.
- Commits: `git commit --author="Colin Kline <colin.ikline@gmail.com>" -m "<msg>" -m "Co-Authored-By: Claude <noreply@anthropic.com>"`.
- Branch `claude/earthworks-mound-pins`. One PR. Merge only when Colin says so.
- Values this plan fixes where the spec left them open: the list folds after 12 rows; the Mounds section is the first section on the page; an exact row is itself the 3D button; back from 3D returns to the park page; a minimal profile needs no new data shape.

## Review Focus

1. **Known sites arrive after the park page is already open** (the app opened cold on a park address). The Mounds section appears without reopening the page. Test: Task 5.
2. **A park with far more mounds than a screen holds** (Cahokia, Effigy Mounds). The list shows 12 and a `Show all N` button; nothing is dropped. Test: Task 4.
3. **A mound row with no name, no size, no engine result, or a town-level position.** It still lists; a town-level row has no 3D. Test: Task 4.
4. **Names with letters, numbers and suffixes** (Mound B, Mound B1, Mound 2, Mound 10, mixed case). They sort the way a person reads them. Test: Task 1.
5. **3D opened from a park page versus from anywhere else.** Back returns to the park in the first case and to the map in every other, as today. Test: Task 3.

---

### Task 1: Park helpers for known sites

**Files:**
- Modify: `src/data/knownSites.ts`
- Test: `tests/data/knownSites.test.ts`

**Interfaces:**
- Produces:
  - `naturalCompare(a: string, b: string): number` (`localeCompare` with `'en'`, `{ numeric: true, sensitivity: 'base' }`)
  - `hasParkRow(sites: Pick<KnownSite, 'ext_id'>[], park: string): boolean`: true when any row's `parkId(ext_id)` equals `park` in upper case (the bare park row or a suffixed one)
  - `parkMounds(sites: KnownSite[], park: string): KnownSite[]`: the rows whose `ext_id` contains `':'` and whose `parkId` equals `park` in upper case, sorted by `naturalCompare` on `name`, ties by `ext_id`
  - `engineShort(s: Pick<KnownSite, 'engine_score' | 'engine_version'>): string | null`: `null` with no version, `'missed'` with a version and no score, otherwise `found <rounded score>`

- [ ] **Step 1: Write the failing tests**

```ts
test('names sort the way a person reads them', () => {
  expect(['Mound C', 'Mound B1', 'Mound 10', 'Mound B', 'Mound 2', 'mound a'].sort(naturalCompare))
    .toEqual(['Mound 2', 'Mound 10', 'mound a', 'Mound B', 'Mound B1', 'Mound C']);
});
test('hasParkRow matches the bare park row and suffixed rows, in any case', () => {
  expect(hasParkRow([{ ext_id: 'US-001' }], 'US-001')).toBe(true);
  expect(hasParkRow([{ ext_id: 'us-001:x' }], 'us-001')).toBe(true);
  expect(hasParkRow([{ ext_id: 'US-002:a' }, { ext_id: null }, { ext_id: 'K-7' }], 'US-001')).toBe(false);
});
test('parkMounds keeps only the suffixed rows of one park, sorted by name', () => {
  const row = (ext_id: string | null, name: string) => ({ id: name, ext_id, name, kind: 'other' as const, lat: 1, lng: 2, precision_m: 15, is_test: true });
  const out = parkMounds([row('US-001:b', 'Mound B'), row('US-001', 'Park'), row('US-002:a', 'Other'), row(null, 'Loose'), row('US-001:a', 'Mound A')], 'us-001');
  expect(out.map((s) => s.name)).toEqual(['Mound A', 'Mound B']);
});
test('engineShort', () => {
  expect(engineShort({ engine_version: '0.10.1', engine_score: 66.6 })).toBe('found 67');
  expect(engineShort({ engine_version: '0.10.1', engine_score: null })).toBe('missed');
  expect(engineShort({ engine_version: null, engine_score: 67 })).toBeNull();
  expect(engineShort({})).toBeNull();
});
```

- [ ] **Step 2:** Run `npx vitest run tests/data/knownSites.test.ts`. Expected: FAIL, `naturalCompare is not a function`.
- [ ] **Step 3:** Implement the four functions in `src/data/knownSites.ts`.
- [ ] **Step 4:** Run the test and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Add park helpers for known sites".

### Task 2: A park with mound pins has no town pin

**Files:**
- Modify: `src/sites/publicLayer.ts`
- Test: `tests/sites/map.test.ts`

**Interfaces:**
- Consumes: `hasParkRow` (Task 1).
- Rule: `publicSites(sites, known)` leaves a site out when `hasParkRow(known, site.id)`. Today it only matches the exact id. `mountPublicLayer` already redraws when the known `ext_id`s change; do not touch it.

- [ ] **Step 1: Write the failing tests** (the file already has `reg` and `known(ext_id)`)

```ts
test('a park with a mound pin draws no town marker', () => {
  const shown = publicSites(reg.sites, [known('US-001:example-a')]);
  expect(shown).toHaveLength(18);
  expect(shown.some((s) => s.id === 'US-001')).toBe(false);
});
test('the prefix match ignores case and leaves other parks alone', () => {
  expect(publicSites(reg.sites, [known('us-002:a')]).some((s) => s.id === 'US-002')).toBe(false);
  expect(publicSites(reg.sites, [known('K-7')])).toHaveLength(19);
});
```

- [ ] **Step 2:** Run `npx vitest run tests/sites/map.test.ts`. Expected: FAIL, 19 where 18 is expected.
- [ ] **Step 3:** Implement the rule. The existing exact-id test must still pass.
- [ ] **Step 4:** Run the test and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Drop a park's town marker once it has mound pins".

### Task 3: Back from 3D returns to the park it was opened from

**Files:**
- Modify: `src/state/store.ts`, `src/pointcloud/page.ts`
- Test: `tests/pointcloud/page.test.ts`

**Interfaces:**
- Produces: the `Page` points variant gains `fromSite?: string` (a profile slug):
  `{ name: 'points'; lat: number; lng: number; label: string; sizeM?: number; fromSite?: string }`
- Rules:
  - With `fromSite`, the back button's label is `Back to site` and a tap sets `page` to `{ name: 'site', slug: fromSite }`. Without it, label and behaviour are as today (`Back to map`, `{ name: 'map' }`).
  - `fromSite` is not part of the page's open key: the same spot and size with or without it does not reload the points.
  - The router needs no change: it already steps back in history when the target is the page this one was opened from.

- [ ] **Step 1: Write the failing tests** (use the file's existing mount helper)
  - With `page: { name: 'points', lat: 36.15, lng: -95.99, label: 'A', fromSite: 'spiro-mounds' }`, a button with `aria-label="Back to site"` exists, none with `Back to map`, and a tap leaves `page` equal to `{ name: 'site', slug: 'spiro-mounds' }`.
  - With no `fromSite`, the existing `Back to map` test still passes unchanged.
  - Setting the same `lat`, `lng` and `sizeM` again with a different `fromSite` does not call `load` a second time.
- [ ] **Step 2:** Run `npx vitest run tests/pointcloud/page.test.ts`. Expected: FAIL, no `Back to site` button.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run tests/pointcloud tests/sites` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Return from 3D to the park page it was opened from".

### Task 4: The mound list

**Files:**
- Create: `src/sites/moundList.ts`
- Modify: `src/styles/base.css`
- Test: `tests/sites/moundList.test.ts`

**Interfaces:**
- Consumes: `engineShort`, `EXACT_M`, `KnownSite` (Task 1 and existing).
- Produces:
  - `FOLD_AT = 12`
  - `moundList(mounds: KnownSite[], onOpen: (m: KnownSite) => void): HTMLElement`: a `div.mound-list` holding an `ol` with one `li` per mound, in the order given.
- Row rules:
  - Name: the mound's `name`, or `Known site` when empty (`span.mound-name`).
  - Meta (`span.mono.hint.mound-meta`): the kind with a capital first letter, then `<rounded size_m> m` when there is a size, then `engineShort` when it is not `null`, joined with `' · '`.
  - A row whose `precision_m` is `EXACT_M` or less is a `button.mound-row` with `aria-label="<name>, open in 3D"` and a trailing `span.cap.mound-go` reading `3D`; a tap calls `onOpen(m)`. Wrap it with `tapTarget`.
  - A coarser row is a `div.mound-row.coarse` with no `3D` and no click.
  - More than `FOLD_AT` mounds: only the first 12 `li` are in the list, followed by a `button.outline.cap` reading `Show all <n>`. A tap appends the rest, removes the button, and focuses the 13th row when it is a button.
- Style: hairline rule between rows (`var(--line)`), name left, `3D` right, meta under the name, no rounded corners, no fill. Rows at least 44 px tall.

- [ ] **Step 1: Write the failing tests**

```ts
const m = (over: Partial<KnownSite> = {}): KnownSite => ({ id: 'a', ext_id: 'US-001:a', name: 'Mound A', kind: 'platform', lat: 1.5, lng: 2.5, precision_m: 15, is_test: true, ...over });

test('a row shows name, kind, size and engine result, and opens the mound', () => {
  const opened: KnownSite[] = [];
  const site = m({ size_m: 33.6, engine_version: '0.10.1', engine_score: 67 });
  const root = moundList([site], (x) => opened.push(x));
  const row = root.querySelector<HTMLButtonElement>('button.mound-row')!;
  expect(row.getAttribute('aria-label')).toBe('Mound A, open in 3D');
  expect(row.querySelector('.mound-meta')!.textContent).toBe('Platform · 34 m · found 67');
  expect(row.querySelector('.mound-go')!.textContent).toBe('3D');
  row.click();
  expect(opened).toEqual([site]);
});
test('a bare row still lists', () => {
  const root = moundList([m({ name: '', kind: 'other' })], () => {});
  expect(root.querySelector('.mound-name')!.textContent).toBe('Known site');
  expect(root.querySelector('.mound-meta')!.textContent).toBe('Other');
});
test('a missed mound says so', () => {
  const root = moundList([m({ engine_version: '0.10.1', engine_score: null })], () => {});
  expect(root.querySelector('.mound-meta')!.textContent).toBe('Platform · missed');
});
test('a town-level row has no 3D', () => {
  const root = moundList([m({ precision_m: 5000 })], () => {});
  expect(root.querySelector('button.mound-row')).toBeNull();
  expect(root.querySelector('.mound-row.coarse')).not.toBeNull();
  expect(root.querySelector('.mound-go')).toBeNull();
});
test('a long list folds at 12 and opens in place', () => {
  const many = Array.from({ length: 30 }, (_, i) => m({ id: `m${i}`, name: `Mound ${i + 1}` }));
  const root = moundList(many, () => {});
  document.body.append(root);
  expect(root.querySelectorAll('li')).toHaveLength(12);
  const more = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Show all 30')!;
  more.click();
  expect(root.querySelectorAll('li')).toHaveLength(30);
  expect([...root.querySelectorAll('button')].some((b) => b.textContent === 'Show all 30')).toBe(false);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Mound 13, open in 3D');
});
test('exactly 12 rows show no fold button', () => {
  const root = moundList(Array.from({ length: 12 }, (_, i) => m({ id: `m${i}` })), () => {});
  expect(root.querySelectorAll('li')).toHaveLength(12);
  expect([...root.querySelectorAll('button')].some((b) => b.textContent?.startsWith('Show all'))).toBe(false);
});
```

- [ ] **Step 2:** Run `npx vitest run tests/sites/moundList.test.ts`. Expected: FAIL, cannot find module.
- [ ] **Step 3:** Implement `moundList` and the styles.
- [ ] **Step 4:** Run the test and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Add the mound list for park pages".

### Task 5: The Mounds section on a park page

**Files:**
- Modify: `src/sites/pages.ts`
- Test: `tests/sites/pages.test.ts`

**Interfaces:**
- Consumes: `parkMounds`, `boundsOf` (Task 1 and existing); `moundList` (Task 4); `boxSizeFor` from `src/pointcloud/read`; the `fromSite` page field (Task 3).
- Behaviour, signed in and `parkMounds(knownSites, s.id)` not empty:
  - A section `data-section="mounds"` titled `Mounds` is the first section on the page, before Overview. It holds, in order: the hint `N mound pins from your known sites.` (`1 mound pin` for one; copy unchanged), the `moundList`, and the `Mounds on the map` button, now `accent cap`, behaving as today.
  - Opening a mound sets `page` to `{ name: 'points', lat, lng, label: <name, or 'Known site'>, sizeM: boxSizeFor(size_m), fromSite: s.slug }`.
  - The `On the map` section (the town line and `Show on map`) is not rendered.
- Behaviour otherwise (signed out, or no mounds for the park): the page is exactly as today, with `On the map` when the profile has a town marker. Replace the inline mound filter in `profile()` with `parkMounds`.
- Re-render: `mountSitesPages` repaints an open profile when `knownSites` (by array identity) or signed-in state changes, not only when the page changes. A repaint caused by that carries the old page's `scrollTop` to the new one and does not move focus to the `h1`. Compare by identity so the 60-a-second store updates stay cheap.

- [ ] **Step 1: Write the failing tests** (the file already has `mound()`, `openSignedIn()`, `button()` and `heads()`)
  - Signed in with `mound('US-001:b', 3.5, 1.5)` and `mound('US-001:a', 1.5, 2.5)`: `heads(root)[0]` is `'Mounds'`; the two `.mound-name` texts are `['US-001:a', 'US-001:b']`; `[data-section="map"]` is `null`; no button reads `Show on map`; the `Mounds on the map` button has the class `accent`.
  - A tap on the first `button.mound-row` leaves `page` equal to `{ name: 'points', lat: 1.5, lng: 2.5, label: 'US-001:a', sizeM: 150, fromSite: 'spiro-mounds' }`.
  - Signed out with the same known sites: no `[data-section="mounds"]`, and `Show on map` is there.
  - Signed in with only `mound('US-001', 1.5, 2.5)` and `mound('US-002:a', 3.5, 1.5)`: no `[data-section="mounds"]`, and `Show on map` is there.
  - Late arrival: `openSignedIn([])` shows no Mounds section; after `store.set({ knownSites: [mound('US-001:a', 1.5, 2.5)] })` the section is there. Set `root.querySelector('.page')!.scrollTop = 40` before the `set`; after it, `root.querySelector('.page')!.scrollTop` is `40`.
  - An unrelated update (`store.set({ sunAzimuth: 123 })`) on an open profile does not replace the page element.
  - The four existing mound-button tests still pass unchanged.
- [ ] **Step 2:** Run `npx vitest run tests/sites/pages.test.ts`. Expected: FAIL, first heading is `Overview`.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run tests/sites` and `npx tsc --noEmit`. Expected: PASS. Check a park page with mound pins at 390 x 844 at 2x: rows do not clip, the fold button and `Mounds on the map` are reachable with a thumb.
- [ ] **Step 5:** Commit: "List a park's mounds on its page with one tap to 3D".

### Task 6: Minimal profiles, docs and the PR

**Files:**
- Modify: `data/earthworks/README.md`, `docs/mound-list.md`, `docs/ROADMAP.md`
- Test: `tests/sites/registry.test.ts`, `tests/sites/pages.test.ts`

A park added by the mound research has no profile, so it would not appear in Earthworks. It gets a minimal profile in the existing data shape. This task proves that shape already works and writes down how to add one. It adds no real park; those arrive later as data.

- [ ] **Step 1: Write the pinning tests.** Build a registry from `RAW` plus one made-up minimal park:

```ts
const MIN = {
  site_id: 'US-900', slug: 'example-mounds', name: 'Example Mounds',
  location: { locality: 'Exampleton', state: 'XX', country: 'US', precision: 'approximate municipal anchor; not archaeological coordinates' },
  classification: 'Example mound group', culture: 'Example culture', occupation_period: 'c. 1000 CE',
  timeline: [], lidar_research: [], media: { candidates: [] }, source_ids_for_overview: [],
  sources: [{ source_id: 'S1', title: 'Example park', url: 'https://example.org', category: 'official_site' }],
};
const raw = {
  ...RAW,
  profiles: { sites: [...RAW.profiles.sites, MIN] },
  geojson: { features: [...RAW.geojson.features, { id: 'US-900', geometry: { type: 'Point' as const, coordinates: [-98.8, 12.3] as [number, number] }, properties: { site_id: 'US-900' } }] },
  csvRows: [...RAW.csvRows, { site_id: 'US-900' }],
};
```

  - `validateRegistry(raw)` equals `validateRegistry(RAW)`.
  - `buildRegistry(raw).byId.get('US-900')!.marker` equals `[-98.8, 12.3]`.
  - Opening `{ name: 'site', slug: 'example-mounds' }` on that registry: the `h1` is `Example Mounds`, and `heads(root)` equals `['LiDAR research', 'Sources', 'On the map']`.
  - Signed in with a known site `US-900:a`: `heads(root)[0]` is `'Mounds'`.
- [ ] **Step 2:** Run `npx vitest run tests/sites`. Expected: PASS without code changes. If a test fails, the minimal shape has a gap: fix `registry.ts` or `pages.ts` so a profile with only these fields builds and renders, and say so in the PR.
- [ ] **Step 3:** Add a "Minimal profiles" section to `data/earthworks/README.md`: the fields in `MIN` are the whole requirement; the marker is the nearest town rounded to 0.1 degree, never the earthworks; ids continue from `US-020`; one park touches `site_profiles.json`, `sites.geojson` and `sites.csv`, and the counts in `tests/sites/registry.test.ts` and `tests/sites/map.test.ts`.
- [ ] **Step 4:** In `docs/mound-list.md`, add under `ext_id`: a mound at a park with no profile yet uses the `US-nnn` reserved for that park, and the park's minimal profile is added before the import so the pin, the list and View profile all connect.
- [ ] **Step 5:** Add an "Earthworks mound pins" entry to `docs/ROADMAP.md` in the style of the later entries: the town marker rule, the Mounds section, back to the park from 3D, minimal profiles, and "Not done: the mound list and the new parks' profiles (data, made in the chat app)".
- [ ] **Step 6:** Run `npm test`, `npx tsc --noEmit` and `npm run build`. Expected: all pass.
- [ ] **Step 7:** Commit: "Document minimal profiles and the Earthworks mound pins". Push, check that the Vercel preview built, and look at a park page and the map at 390 x 844 at 2x.
- [ ] **Step 8:** Open the PR "Earthworks mound pins" with the spec link and what was checked on the preview. No mound names with positions, no coordinates. Do not merge.
