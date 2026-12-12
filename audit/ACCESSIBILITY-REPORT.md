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
