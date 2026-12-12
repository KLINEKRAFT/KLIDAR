# Accessibility report (WCAG 2.2 AA)

## Automated

axe-core, rules for WCAG 2.0 to 2.2 A and AA plus best practice:

| Screen | Violations |
| --- | --- |
| First launch | `region` (moderate) x3 |
| Home | `region` (moderate) x3 |
| Settings sheet | `aria-dialog-name` (**serious**), `region` |
| Layers sheet | `aria-dialog-name` (**serious**), `region` |
| Sites list | `aria-allowed-role` x19 (listitem on buttons), nested `header` and `main` landmarks, `region` |
| Site detail | nested landmarks, `region` |

Lighthouse accessibility: 100, with one failed audit (`label-content-name-mismatch`). Automated tools did not report contrast failures, but they cannot judge text drawn over the map.

## Manual keyboard test (1280 x 800)

- **Tab order:** the map canvas, then 19 public-site markers, come before search and Menu (KL-014).
- **Focus visibility:** the first stop showed no focus style; most controls rely on a browser outline that `clip-path` cuts off (KL-015).
- **Sheet open:** six Tab presses all landed outside the sheet. Escape did not close it. Focus is not moved in or returned (KL-013).
- **Reduced motion:** two `prefers-reduced-motion` rules exist in the stylesheet; map fly-to, smooth scrolling and the direction arrow ignore the setting (KL-049).

## By criterion

| Criterion | Status | Issue |
| --- | --- | --- |
| 1.3.1 Info and relationships | Partial | KL-049 |
| 1.4.3 Contrast | Not conclusively measured over the map | |
| 2.1.1 Keyboard | Partial: search results respond to mouse-down only | KL-049 |
| 2.1.2 No keyboard trap / 2.4.3 Focus order | Fail | KL-013, KL-014 |
| 2.4.7 Focus visible | Fail | KL-015 |
| 2.4.11 Focus not obscured | Fail: focus can sit behind a sheet or page | KL-013 |
| 2.5.8 Target size (24 px minimum) | Pass at the minimum; below the project's own 44 px rule | KL-016 |
| 2.3.3 / reduced motion | Partial | KL-049 |
| 4.1.2 Name, role, value | Fail: dialogs unnamed; listitem on buttons | KL-013, KL-049 |
| 4.1.3 Status messages | Partial: toasts are `role=status`; the scramble effect announces glyph noise | KL-049 |

## Not tested

VoiceOver on iOS, text scaling to 200%, and the on-screen keyboard.

## After the fixes (2026-12-12, merged build)

axe-core, same rules:

| Screen | Before | After |
| --- | --- | --- |
| Home | `region` x3 | `region` (moderate) only |
| Settings sheet | `aria-dialog-name` (serious), `region` | `region` only |
| Layers sheet | `aria-dialog-name` (serious), `region` | `region` only |
| Sites list | `aria-allowed-role` x19, nested landmarks, `region` | No violations |
| Site detail | nested landmarks, `region` | No violations |
| Long-press menu (new on main) | not present | `region` x2 only |

Serious violations: 2 before, 0 after. Lighthouse `label-content-name-mismatch`: 2 elements before, 0 after.

Manual keyboard test, repeated:

- **Tab order from a fresh load:** Search, Menu, chips, rail, Scan view, then the map and its markers. Before: map and 19 markers first.
- **Focus visible:** a 2 px accent outline drawn inside the chamfer on every control; the search field's border turns accent.
- **Sheets:** focus moves in, Tab stays inside, Escape closes, focus returns to the opener, the map behind is inert.
- **Search results:** a recent spot can be picked with the keyboard.
- **Reduced motion:** dock scrolling and the direction arrow now follow the setting. The audit's claim that map fly-to ignores it was wrong: MapLibre already honours it.

| Criterion | Before | After |
| --- | --- | --- |
| 2.1.1 Keyboard | Partial | Pass in Chromium |
| 2.1.2 / 2.4.3 Focus order | Fail | Pass |
| 2.4.7 Focus visible | Fail | Pass |
| 2.4.11 Focus not obscured | Fail | Pass |
| 2.5.8 Target size | 24 to 36 px markers | 44 px |
| 4.1.2 Name, role, value | Fail | Pass (axe) |
| 4.1.3 Status messages | Partial | Scramble effect now announces the final text only |
| 1.4.3 Contrast over the map | Not measured | Still not measured |

Still not tested: VoiceOver on iOS, text scaling to 200%, the on-screen keyboard.

## Second round (2026-12-12)

- Off-screen map markers are out of the Tab order (KL-070): 19 public-site markers, 0 tabbable with none on screen, 3 of 3 tabbable with three on screen.
- Notebook and Hunts move focus to their heading on opening.
- Phone link tap area 130 x 46 (was 118 x 18); 3D colour picker rows at least 44 px tall (rule only, not measured in a browser).
- Still under 44 px: the map credit toggle (24 x 24).
- axe on the map, Notebook and Sites list at ten viewports: no WCAG A or AA violations. One best-practice note ("region", 3 nodes: search field, coordinate readout, maplibre's credit text).
