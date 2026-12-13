# Design system review

## Verdict

There is a real system here, not a pile of one-off styles: four themes in `src/theme/themes.ts`, CSS variables for the core palette, one panel treatment (chamfered, 9 px on cards and buttons, 5 px on chips), two typefaces with clear roles, and shared helpers (`el`, `frame`, `tapTarget`, `segment`, `mountSheet`). It stops short in four places.

| Area | State | Gap |
| --- | --- | --- |
| Colour tokens | Core palette tokenised and themeable | Raw colours bypass it: `#E8D27A`, `#E8A87A`, `#F2B8A0`, `#E0B25C`, `#9AA3AD`, `#EDEFF2`, and `#D9E8FF` hard-coded in four JS files. `--warn` is used but never defined. Three of four themes therefore do not reach profile lines, hunt outlines, the position marker or wells (KL-043). |
| Type scale | Two families, consistent roles | Sizes run 9, 10, 11, 12, 13, 14, 15, 16, 18, 20 px with no named steps. 9 px labels are below a comfortable minimum. |
| Spacing | Visually regular | No tokens; values are typed per rule. |
| Corners | Consistent chamfers | The MapLibre attribution pill is the only rounded element (KL-037). |
| Shadows, blur | None, as specified | Sheets reuse the 90% translucent panel colour, so controls ghost through (KL-038). |
| Accent | One accent per theme | Used for selected state as well as the primary action, against the project rule (KL-035). |
| Component variants | `.accent`, `.outline`, `.btn`, `.chip`, `.seg` | No shared `:focus-visible`, `:active` or `:disabled` (KL-015). Icon plus label buttons are not a flex row (KL-036). |
| Icons | One stroke set, 24 px | Consistent. One unused icon. |
| Motion | Boot scramble, panel draw-in, sheet slide | Durations are literals (380, 450, 900 ms). Reduced motion is honoured in CSS only. |
| Breakpoints | None | Deliberate for a phone app; costs landscape and desktop (KL-019, KL-020). |
| Shared architecture | Good | The page shell is copied in three files and the lightbox in two (KL-046). |

## Recommended consolidation

1. Add tokens: `--known`, `--find`, `--warn`, `--well`; a five-step type scale (11, 13, 15, 18, 24); a 4 px spacing scale; three durations.
2. One state layer for every interactive class: focus ring, pressed tint, disabled opacity.
3. A "selected" treatment that is not the accent fill.
4. One `pageShell()` and one `lightbox()` helper.
5. Read theme colours from CSS variables in the map layers so every scheme applies everywhere.

The brand identity (Gunmetal, chamfers, Geist and Geist Mono, tactical tone) should stay as it is.
