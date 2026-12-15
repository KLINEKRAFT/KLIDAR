# Desktop Map Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the map usable on a laptop: an aerial opacity slider, zoom buttons, keyboard shortcuts, a scale bar, hover labels and a docked side panel.

**Architecture:** Small focused modules that talk through the store and `klidar:*` window events (the existing `klidar:north` pattern). The aerial slider only changes the opacity of the existing NAIP context layer. Wide-screen behaviour is gated by one helper, `isWide()`, and CSS media queries. Nothing new is fetched.

**Tech Stack:** TypeScript 5.9, plain DOM (`el()`), MapLibre GL 5, Vitest 3 with jsdom.

**Spec:** `docs/superpowers/specs/2026-12-15-desktop-controls-design.md`

## Global Constraints

- Branch `claude/desktop-controls` (stacked on #49); draft PR #50. Do not merge.
- Commit author `Colin Kline <colin.ikline@gmail.com>`, committer `Claude <noreply@anthropic.com>` (`GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`). End messages with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_017645LXuSMQSPA4TWrop2ij`.
- No emojis. No new imagery source, no CSP change, no new network call, no change to auth, RLS or storage.
- Desktop means `(min-width: 768px) and (pointer: fine)`; the docked panel means `(min-width: 1100px) and (pointer: fine)`. The phone layout below 768 px must not change, except the slider also appearing in Layers.
- Look: Gunmetal theme, chamfered corners (9 px on buttons), hairline outlines, Geist Mono for numbers, accent fill only for the one primary action per screen. The slider is not primary.
- Shortcuts ignore any key with Ctrl, Meta or Alt held, and any key typed in an input, textarea, select or contenteditable element.
- `npm test` green and `npm run build` (tsc first) clean before every commit.

## Review Focus

- Typing `a`, `s`, `l`, `n`, `+` or `-` in the search box or any field never triggers a shortcut. Pinned in Task 3.
- Browser combinations such as Ctrl+L, Ctrl+N and Cmd+Plus are never hijacked. Pinned in Task 3.
- A slider at 0 removes the aerial layer and the remembered opacity survives for the `A` key and the next visit. Pinned in Task 1.
- A browser with no `matchMedia` (jsdom, old Safari) behaves as not wide. Pinned in Task 5.
- With the docked panel open the map still pans and zooms, and Escape still closes the panel. Pinned in Task 5.
- Shortcuts do nothing while a sheet or a page is open, except Escape. Pinned in Task 3.

---

### Task 1: Aerial opacity

**Files:**
- Create: `src/map/aerialOpacity.ts`
- Modify: `src/state/prefs.ts`, `src/state/store.ts`, `src/main.ts` (initial state from prefs), `src/map/contextLayers.ts`, `src/ui/layersSheet.ts`
- Test: `tests/map/aerialOpacity.test.ts`, `tests/map/contextLayers.test.ts`, `tests/state/prefs.test.ts`, `tests/ui/layersSheet` tests where Layers rows are asserted (find with `grep -rn "Aerial photos" tests`)

**Interfaces:**
- Produces: `Prefs.aerialOpacity: number` (integer 1 to 100, default 85); `AppState.aerialOpacity: number` (same range, default 85); `setAerialOpacity(store: Store<AppState>, pct: number): void` (0 turns the aerial layer off and leaves the remembered value; 1 to 100 sets the value, turns the layer on, and saves it with `savePrefs`); `toggleAerial(store: Store<AppState>): void` (on becomes off; off becomes on at the remembered value).
- Consumes: `savePrefs`, `loadPrefs` from `src/state/prefs.ts`; `ContextLayer` state `context.aerial`.

- [ ] **Step 1: Write failing tests.** `tests/map/aerialOpacity.test.ts` with an in-memory storage: `setAerialOpacity(store, 40)` gives `aerialOpacity` 40 and `context.aerial` true and saves 40 to prefs; `setAerialOpacity(store, 0)` gives `context.aerial` false and leaves `aerialOpacity` 40; `toggleAerial` from off turns on at 40, from on turns off; values clamp to 1..100 and non-finite input is ignored. In `tests/state/prefs.test.ts`: default `aerialOpacity` is 85, and a stored 250 or `'x'` falls back to 85. In `tests/map/contextLayers.test.ts` (extend `fakeMap` with `setPaintProperty` recording calls): with aerial on at 85 the layer is added with `'raster-opacity': 0.85`, then `store.set({ aerialOpacity: 30 })` calls `setPaintProperty('ctx-aerial', 'raster-opacity', 0.3)` and does not remove or re-add the layer. In the Layers sheet test: an "Aerial opacity" range input exists, shows `0%` when aerial is off and the value when on, and moving it calls `setAerialOpacity`.
- [ ] **Step 2: Run** `npx vitest run tests/map tests/state/prefs.test.ts` (plus the Layers test file). Expected: FAIL, the new exports and fields are missing.
- [ ] **Step 3: Implement.** `Prefs` gains `aerialOpacity` parsed as an integer in 1..100 else 85. `initialState()` gets `aerialOpacity: 85` and `main.ts` passes `prefs.aerialOpacity`. In `contextLayers.ts` use `s.aerialOpacity / 100` for the aerial paint instead of the fixed 0.85, and in `apply` update an existing aerial layer with `map.setPaintProperty` when only the opacity changed (the other layers keep their fixed values). In `layersSheet.ts` add `slider('Aerial opacity', 0, 100, ...)` under the Aerial row, readout `NN%`, showing 0 while `context.aerial` is false; its handler calls `setAerialOpacity`. The Show and Hide segment keeps working and Show uses the remembered value.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: all pass.
- [ ] **Step 5: Commit** `Add an aerial opacity slider to the existing aerial layer`.

### Task 2: Zoom buttons

**Files:**
- Create: `src/map/controls.ts`
- Modify: `src/ui/icons.ts` (add `plus` and `minus` Tabler paths), `src/ui/rail.ts`, `src/main.ts`, `src/styles/base.css`
- Test: `tests/map/controls.test.ts`, `tests/ui/rail.test.ts` (or the existing rail test file; `grep -rn "mountRail" tests`), `tests/ui/visualDefects.test.ts`

**Interfaces:**
- Produces: `mountMapControls(map: Pick<maplibregl.Map, 'getZoom' | 'zoomTo' | 'panBy'>, win?: Window): () => void`; it handles window events `klidar:zoom` (`CustomEvent<number>`, detail is `+1` or `-1`, calls `zoomTo(getZoom() + detail, { duration: 200 })`) and `klidar:pan` (`CustomEvent<{ dx: number; dy: number }>`, calls `panBy([dx, dy], { duration: 150 })`) and returns an unmount function.
- Consumes: nothing from Task 1.

- [ ] **Step 1: Write failing tests.** `tests/map/controls.test.ts` with a fake map: a `klidar:zoom` event with detail 1 calls `zoomTo(15, ...)` when `getZoom()` is 14, detail -1 calls `zoomTo(13, ...)`; a `klidar:pan` event with `{ dx: 100, dy: 0 }` calls `panBy([100, 0], ...)`; the returned function stops both. In the rail test: the rail root contains buttons labelled `Zoom in` and `Zoom out` inside an element with class `zoom-ctl`, and clicking each dispatches `klidar:zoom` with detail `1` and `-1`. In `visualDefects.test.ts`: the CSS hides `.zoom-ctl` by default and shows it inside `@media (min-width: 768px) and (pointer: fine)`.
- [ ] **Step 2: Run** `npx vitest run tests/map/controls.test.ts tests/ui`. Expected: FAIL, module and buttons missing.
- [ ] **Step 3: Implement** `src/map/controls.ts`; add `plus` and `minus` icons; in `rail.ts` build a second group `div.zoom-ctl` (own 44 px buttons using the same `btn()` helper, appended to the same root, not counted in `RAIL_COUNT`, so phone layout tests are unaffected) placed under the rail with `top: calc(var(--safe-top) + 470px)`; CSS `display: none` by default and `display: flex; flex-direction: column; gap: 8px` in the desktop media query. Call `mountMapControls(map)` in `main.ts` next to the `klidar:north` handler.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: pass; existing `layoutBoxes` tests unchanged.
- [ ] **Step 5: Commit** `Add zoom buttons and map control events for desktop`.

### Task 3: Keyboard shortcuts

**Files:**
- Create: `src/ui/shortcuts.ts`
- Modify: `src/main.ts` (mount it once after the store and rail exist)
- Test: `tests/ui/shortcuts.test.ts`

**Interfaces:**
- Consumes: `toggleAerial(store)` from Task 1; the `klidar:zoom` and `klidar:pan` events from Task 2; the scan button element with class `scan-btn`.
- Produces: `mountShortcuts(store: Store<AppState>, doc?: Document): () => void`.

- [ ] **Step 1: Write failing tests.** Dispatch `KeyboardEvent('keydown', { key })` on `document` and assert: `+` or `=` fires `klidar:zoom` 1, `-` fires -1; ArrowLeft, ArrowRight, ArrowUp and ArrowDown fire `klidar:pan` with 120 px steps (`{ dx: -120, dy: 0 }` for left, `{ dx: 0, dy: -120 }` for up); `a` calls `toggleAerial` (state `context.aerial` flips); `l` sets `sheet: 'layers'`; `n` sets `page: { name: 'notebook' }`; `s` clicks the `.scan-btn` element. Negative cases, each as its own test: the same keys do nothing when the event target is an `input`, `textarea`, `select` or a `contenteditable` element; with `ctrlKey`, `metaKey` or `altKey` true; when `store.get().sheet !== 'none'`; and when `store.get().page.name !== 'map'`. The returned function removes the listener.
- [ ] **Step 2: Run** `npx vitest run tests/ui/shortcuts.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement** `mountShortcuts` as one `keydown` listener with a single guard function that applies all the exclusions above before looking at the key. Letters match case-insensitively. Escape is left to `src/ui/sheet.ts`.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `Add keyboard shortcuts for the map`.

### Task 4: Scale bar and hover labels

**Files:**
- Create: `src/map/scale.ts`
- Modify: `src/map/map.ts`, `src/ui/rail.ts` (title attribute in `btn()`), `src/styles/base.css`
- Test: `tests/map/scale.test.ts`, the rail test file from Task 2, `tests/ui/visualDefects.test.ts`

**Interfaces:**
- Produces: `scaleControls(): maplibregl.ScaleControl[]` (two controls: `unit: 'metric'` and `unit: 'imperial'`, both `maxWidth: 120`).
- Consumes: nothing from earlier tasks.

- [ ] **Step 1: Write failing tests.** `scale.test.ts`: `scaleControls()` returns two items whose `options.unit` values are `metric` and `imperial`. Rail test: every rail and zoom button has a `title` equal to its `aria-label`. CSS test: `.maplibregl-ctrl-scale` is hidden by default and shown inside the desktop media query, with Geist Mono and the theme text colour.
- [ ] **Step 2: Run** `npx vitest run tests/map/scale.test.ts tests/ui`. Expected: FAIL.
- [ ] **Step 3: Implement.** `createMap` adds both controls at `bottom-right` after the existing attribution control. The `btn()` helper sets `title` to its label. CSS styles the scale bar as a hairline outline in `--dim` text, bottom-right above the safe area, and stacks the two bars with a 4 px gap.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `Add a scale bar and hover labels for desktop`.

### Task 5: Docked side panel on wide screens

**Files:**
- Create: `src/ui/wide.ts`
- Modify: `src/ui/sheet.ts`, `src/ui/inert.ts`, `src/styles/base.css`
- Test: `tests/ui/wide.test.ts`, `tests/ui/inert.test.ts`, `tests/ui/sheetDialog.test.ts`

**Interfaces:**
- Produces: `isWide(win?: Window): boolean` (true only when `win.matchMedia('(min-width: 1100px) and (pointer: fine)').matches`; false when `matchMedia` is missing) and `onWideChange(fn: (wide: boolean) => void, win?: Window): () => void`.
- Consumes: `mountSheet` and `mountBackgroundInert` as they are.

- [ ] **Step 1: Write failing tests.** `wide.test.ts`: with a stubbed `matchMedia` returning matches true, `isWide` is true; with it returning false, or with `matchMedia` undefined, it is false; `onWideChange` fires when the stub's `change` listener runs and the returned function removes it. `inert.test.ts`: when wide, opening a sheet does not make the map `inert`, while opening a page still does; when not wide, the existing behaviour holds. `sheetDialog.test.ts`: when wide, the sheet dialog has `aria-modal="false"` and Tab at the last control is not trapped back to the first; when not wide, both stay as they are today. Escape closes the sheet in both cases.
- [ ] **Step 2: Run** `npx vitest run tests/ui/wide.test.ts tests/ui/inert.test.ts tests/ui/sheetDialog.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `wide.ts` as specified. `inert.ts` uses `page || (sheet && !isWide())` and re-renders on `onWideChange`. `sheet.ts` sets `aria-modal` from `isWide()` and skips the Tab trap while wide. CSS inside `@media (min-width: 1100px) and (pointer: fine)`: `.sheet { top: 0; bottom: 0; left: auto; right: 0; width: 420px; max-height: none; clip-path: none; border-left: 1px solid var(--line); animation: none }` and `.backdrop { display: none }`. Keep the 768 px centred rule for widths between 768 and 1099.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `Dock sheets as a side panel on wide screens`.

### Task 6: Docs, browser check and PR

**Files:**
- Modify: `docs/ROADMAP.md` (a dated section "Desktop controls (2026-12-15)" listing what was added and the shortcuts), `docs/superpowers/specs/2026-12-15-desktop-controls-design.md` only if a call changed

- [ ] **Step 1:** Update `docs/ROADMAP.md`.
- [ ] **Step 2:** `npm run build`, serve with `npx vite preview --port 4173`, and with Playwright check at 1440 x 900 (device scale 1): zoom buttons visible and clicking them changes the map zoom, `+` and `-` zoom, `A` changes `context.aerial`, the Layers sheet docks to the right and the map still pans while it is open, the scale bar shows, rail buttons have hover titles. Then at 390 x 844 at 2x: no zoom buttons, no scale bar, Layers sheet unchanged apart from the opacity slider. Save screenshots in the scratchpad and stop the server afterwards.
- [ ] **Step 3:** `npm test && npm run build`, commit `Document the desktop controls`, push `claude/desktop-controls`, and update the body of PR #50 (draft, not merged) with the summary and test plan.
