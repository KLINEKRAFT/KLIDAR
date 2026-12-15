# Remove In-App Safeguards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Take out the gates, popups and banners Colin no longer wants, and keep the sign-in and data protections.

**Architecture:** Delete the first-launch screen and the field notice sheet outright; delete banner paragraphs from five screens and the export sheet; leave `src/ui/legal.ts` and the Laws sheet as an opt-in Settings reference. Then rewrite the rules docs. Each task is test first: change or delete the test that asserts the notice, watch it fail, remove the code.

**Tech Stack:** TypeScript 5.9, plain DOM (`el()`), Vitest 3 with jsdom.

**Spec:** `docs/superpowers/specs/2026-12-15-remove-safeguards-design.md`

## Global Constraints

- Branch `claude/serene-ritchie-xsq2ka`; one PR, opened as a draft. Do not merge.
- Commit author `Colin Kline <colin.ikline@gmail.com>`, committer `Claude <noreply@anthropic.com>` (set `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL`). End messages with the trailers `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_017645LXuSMQSPA4TWrop2ij`.
- No emojis in code, copy or commits.
- Keep: sign-in, RLS, private `find-snapshots` bucket, 1-hour signed URLs, no automatic sending, the Laws sheet (`src/ui/lawsSheet.ts`, `src/ui/legal.ts`) and the Settings entry that opens it.
- Add no copy that encourages digging, visiting a site or sharing a location.
- Leave scan-engine evidence text (for example "could also be a pond dam") and the Layers sheet explanations unchanged.
- `npm test` green and `npm run build` (tsc first) clean before every commit.

## Review Focus

- Someone with `ack: true` already in `klidar.prefs`, and someone with `ack` missing: both open straight to the map. Pinned in Task 1.
- My location with the old `klidar.fieldNotice` key present or absent: first tap starts GPS, second tap stops it. Pinned in Task 2.
- Export still builds a KMZ and ZIP and still reports the count after the warning is gone. Pinned in Task 3.
- The Laws and reporting sheet still opens from Settings with the OAS number, since it is the one reference kept. Pinned in Task 5.
- Tab focus and background-inert lists no longer reference the removed first-launch root. Pinned in Task 1.

---

### Task 1: Remove the first-launch screen

**Files:**
- Delete: `src/ui/firstLaunch.ts`
- Modify: `src/main.ts` (remove the import at line 40, and `firstRoot` creation, append and `mountFirstLaunch(firstRoot, store)` near line 154; remove `firstRoot` from the `mountBackgroundInert` list near line 161)
- Modify: `src/styles/base.css` (remove `.first-launch`, `.first-inner`, `.first-launch h1`, `.first-ok`, `.first-foot` rules, about lines 337 to 343)
- Modify: `src/state/prefs.ts` (leave the `ack` field and its parsing as is; it is simply no longer read)
- Test: `tests/ui/m2.test.ts`, `tests/ui/dialogFocus.test.ts`, `tests/ui/visualDefects.test.ts`, `tests/ui/stacking.test.ts`, `tests/state/prefs.test.ts`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: no `mountFirstLaunch` export; `mountBackgroundInert(store, mapEl, ui, roots)` takes a roots list without `firstRoot`.

- [ ] **Step 1: Write the failing test.** In `tests/ui/m2.test.ts`, replace the test "blocks the map with the legal ground rules until acknowledged, once" with `test('the app opens straight to the map with no first-launch screen')`: build the app shell the way `src/main.ts` does (or import the module list), and assert `document.querySelector('.first-launch')` is null both with empty storage and with `{ ack: true }` stored under `klidar.prefs`. Add `test('src/ui/firstLaunch no longer exists')` asserting `import('../../src/ui/firstLaunch')` rejects.
- [ ] **Step 2: Run** `npx vitest run tests/ui/m2.test.ts`. Expected: FAIL, the module still exists.
- [ ] **Step 3: Delete** `src/ui/firstLaunch.ts`, remove its import, root, mount call and inert-list entry from `src/main.ts`, and remove the CSS rules.
- [ ] **Step 4: Delete the tests that cover only the removed screen:** the first-launch test in `tests/ui/dialogFocus.test.ts`, the `.first-foot` test in `tests/ui/visualDefects.test.ts` (lines 72 to 76), the `.first-launch` z-index line in `tests/ui/stacking.test.ts` (line 23), and any `ack` assertion in `tests/state/prefs.test.ts` that depends on the screen (keep the one that proves `loadPrefs` still parses).
- [ ] **Step 5: Run** `npm test && npm run build`. Expected: all pass, no tsc errors.
- [ ] **Step 6: Commit** `git add -A && git commit -m "Remove the first-launch screen"` with the author and committer from Global Constraints.

### Task 2: Remove the field notice before My location

**Files:**
- Delete: `src/field/fieldSheet.ts`
- Modify: `src/ui/rail.ts` (the `locate` handler near line 44: drop the `FIELD_NOTICE_KEY` check and the `safeLocal` import if now unused)
- Modify: `src/field/gps.ts` (remove `FIELD_NOTICE_KEY`)
- Modify: `src/state/store.ts` (remove `'field'` from the `sheet` union at line 53)
- Modify: `src/main.ts` (remove the `mountFieldSheet` import at line 54 and call at line 124)
- Test: `tests/field/ui.test.ts`

**Interfaces:**
- Consumes: `startGps(store)` and `stopGps(store)` from `src/field/gps.ts` unchanged.
- Produces: `AppState['sheet']` without `'field'`.

- [ ] **Step 1: Write the failing test.** In `tests/field/ui.test.ts` replace "the field notice covers permission, ..." with `test('the first tap on My location turns location on with no notice sheet')`: render the rail with a fresh store and no `klidar.fieldNotice` key, click My location, assert `store.get().sheet` is `'none'` and `startGps` ran (`gps.on` becomes true via the existing geolocation stub). Add `test('a second tap turns it off')` mirroring the existing toggle test, and `test('an old klidar.fieldNotice key changes nothing')` setting the key first and asserting the same result.
- [ ] **Step 2: Run** `npx vitest run tests/field/ui.test.ts`. Expected: FAIL, the first tap still opens the `field` sheet.
- [ ] **Step 3: Implement** the changes listed under Files. The rail handler becomes: if `gps.on` then `stopGps(store)` else `void startGps(store)`.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: pass; tsc confirms nothing else referenced `'field'` or `FIELD_NOTICE_KEY`.
- [ ] **Step 5: Commit** `Remove the field notice before My location`.

### Task 3: Remove the export privacy warning

**Files:**
- Modify: `src/notebook/exportSheet.ts` (delete the `warn-box` paragraph in `mountExportSheet`)
- Modify: `src/styles/base.css` (remove `.warn-box` at line 308 if nothing else uses it; grep first)
- Test: `tests/notebook/export.test.ts`

**Interfaces:**
- Consumes: `FindsService`, `buildKmz`, `buildZip` unchanged.
- Produces: export sheet with title, find count and two buttons only.

- [ ] **Step 1: Write the failing test.** `test('the export sheet has no privacy warning and still shows the find count and both buttons')`: mount with two fake finds from `tests/notebook/fakeFinds.ts`; assert `.warn-box` is null, text does not match `/Oklahoma Archeological Survey|crime|Keep them private/`, text contains `2 finds, with snapshots`, and both `Google Earth (KMZ)` and `ZIP (CSV, GeoJSON, images)` buttons exist.
- [ ] **Step 2: Run** `npx vitest run tests/notebook/export.test.ts`. Expected: FAIL on the warning text.
- [ ] **Step 3: Implement** the deletion. Also delete the per-find footer line `'A possibility, not a confirmed site.'` from `findsKml` in `src/notebook/export.ts` (line 59) and update any export test that asserts it.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `Remove the export privacy warning`.

### Task 4: Remove the law and "possibility" banners on five screens

**Files:**
- Modify: `src/ui/candidateSheet.ts` (hint paragraph at line 153)
- Modify: `src/notebook/findSheet.ts` (hint paragraph at line 181)
- Modify: `src/hunt/huntsPage.ts` (delete the `LAW` constant at line 13 and its two `<p>` uses at lines 121 and 180)
- Modify: `src/pointcloud/page.ts` (hint paragraph at line 126; keep a one-line source note "Public 3DEP lidar points." if the paragraph is the only source credit)
- Modify: `src/profile/profileTool.ts` (hint paragraph at line 128; keep the sentence describing what the profile is)
- Test: `tests/ui/candidateSheet.test.ts` (line 34), `tests/hunt/page.test.ts` (lines 46 to 48), `tests/profile/profileTool.test.ts` (line 60), plus any find sheet or point cloud test that asserts the removed text (find with `grep -rn "confirmed site\|325-7211\|never dig" tests`)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: no new interfaces.

- [ ] **Step 1: Write the failing tests.** In each of the test files above, invert the assertion to `expect(text).not.toMatch(/not a confirmed site|never dig|325-7211/i)` and keep the surrounding assertions about the real content (queue rows, measurements) so they still prove the screen rendered.
- [ ] **Step 2: Run** `npx vitest run tests/ui/candidateSheet.test.ts tests/hunt/page.test.ts tests/profile/profileTool.test.ts`. Expected: FAIL on the banner text.
- [ ] **Step 3: Remove** each paragraph listed under Files; delete the `LAW` constant.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `Remove law and possibility banners from candidate, find, hunts, point cloud and profile screens`.

### Task 5: Update the rules docs and confirm the Laws page

**Files:**
- Modify: `CLAUDE.md` (rewrite "Hard rules": rule 1 keeps auth, private bucket, signed URLs of at most 1 hour and no automatic sending, and drops the export warning; rules 2 and 3 become a single note that wording is free and the Laws sheet is an opt-in reference; rule 4 to 6 and 8 to 9 unchanged; rule 7 unchanged)
- Modify: `docs/ROADMAP.md` (add a dated entry "In-app safeguards removed (2026-12-15)" listing what went and what stayed; update the M2 first-launch line to "removed")
- Test: `tests/ui/m2.test.ts` (the Laws sheet test near line 75)

**Interfaces:**
- Consumes: nothing.
- Produces: docs only.

- [ ] **Step 1: Confirm the kept reference with a test.** `test('Laws and reporting still opens from Settings and lists the OAS number')`: open the `laws` sheet, assert text contains `(405) 325-7211`. It should already pass; this pins it.
- [ ] **Step 2: Run** `npx vitest run tests/ui/m2.test.ts`. Expected: PASS.
- [ ] **Step 3: Edit** `CLAUDE.md` and `docs/ROADMAP.md` as listed. Keep the design doc as the source of what was decided.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `Update the rules docs for the removed safeguards`.

### Task 6: Verify in the browser and open the PR

**Files:** none.

- [ ] **Step 1:** `npm run build`, serve `dist` with `npx vite preview`, and with Playwright at 390 x 844, deviceScaleFactor 2, confirm: no first-launch screen on a fresh profile, My location starts on the first tap, the export sheet shows only title, count and two buttons, Settings opens the Laws sheet. Save screenshots in the scratchpad.
- [ ] **Step 2:** `git push -u origin claude/serene-ritchie-xsq2ka`, retrying network errors up to 4 times with backoff.
- [ ] **Step 3:** Open a draft PR (`gh api repos/KLINEKRAFT/KLIDAR/pulls`, `draft: true`) titled "Remove in-app safeguards", body listing removed and kept items and ending with the PR attribution line from the session. Subscribe to its activity. Do not merge.
