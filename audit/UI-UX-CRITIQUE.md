# UI and UX critique

Benchmarked against the craft level of Linear, Apple, Stripe, Vercel and Figma. Items marked (opinion) are judgement, not defects.

## What is good

- A clear identity that does not look like a template: chamfered panels, mono labels, a restrained palette.
- The map is the home screen and the core loop is short: search, Scan view, open a candidate. Two taps to a result.
- Candidate detail is the strongest screen: four sun angles, two cross-sections and evidence bars, with honest "possibility" wording throughout.
- Empty and signed-out states exist and say what to do next.

## The twelve questions

**1. What looks amateur?** The Scan view icon sitting above its label with no gap (KL-036). The candidate card running off the right edge (KL-017). The browser's blue clear button in the search field and "All cultural period:" cut off in its select (KL-042).

**2. What feels unfinished?** Tapping a find in the notebook and nothing appearing (KL-001). A Feet/Meters switch that changes almost nothing (KL-047). Buttons with no pressed, focus or disabled look (KL-015). Sheets you cannot dismiss with Escape (KL-013).

**3. What looks generic?** Very little. The stock MapLibre attribution pill is the one element that plainly came from a library default (KL-037). The Settings colour-scheme tiles are closer to a generic settings grid than the rest of the app (opinion).

**4. What would a senior designer change first?** Stop using the accent fill for selection. Settings shows five filled controls at once, so nothing reads as the primary action (KL-035).

**5. What would confuse a first-time user?**
- "Relief 15m" is the filled chip on the home screen; it looks like the main button, but it opens Layers.
- Six unlabeled rail icons. The profile and 3D glyphs are not self-explanatory.
- "Known sites", "Public sites", "Saved finds" and "Candidates" are four kinds of marker with similar looks.
- After a scan in a town, 20 overlapping labels with scores and no explanation of what a score means until a card is opened.

**6. What could be removed?**
- Three of the four explanatory paragraphs in Layers; put them behind one "About these views" row (KL-039).
- The Hide half of every Show/Hide pair: one toggle per layer.
- The coordinate chip's second line ("3DEP · Best available") duplicates the Layers header.
- The Units control, until it works.

**7. Where is it inconsistent?** Selected state is a fill in segments but a brighter outline on the Water chip. Sheets are translucent while pages are opaque. Marker hit areas are 24, 26, 28 and 36 px. Raw colours ignore three of the four themes (KL-043).

**8. What stops it feeling premium?** Missing interaction states, the 2-second blocked start (KL-044), content clipping at the target size, and long instructional copy where a control and a short label would do.

**9. Which screens need redesign rather than polish?**
- **Layers sheet:** 1,763 px of content. Needs restructuring into views, adjustments, detail area and context layers.
- **Expanded dock:** card sizing, pager and the floating Scan view button need rethinking together (KL-017, KL-018).
Everything else needs refinement only.

**10. Five highest-impact improvements**
1. Fix sheet stacking so the notebook works (KL-001).
2. One state layer and real dialog behaviour for sheets (KL-013, KL-015).
3. Reserve the accent for one action per screen (KL-035).
4. Rebuild the expanded dock: full-width card, counter instead of squares, Scan view docked (KL-017, KL-018, KL-036).
5. Restructure Layers and cut its copy (KL-039).

## Workflow notes

| Workflow | Steps | Friction |
| --- | --- | --- |
| Find a place and scan | Search, Enter, Scan view | 36 s wait with a percentage; good Cancel. |
| Review a candidate | Tap bar, tap card | Card clipped; Scan view overlaps the map above it. |
| Save a find | Save | Signed out: toast points to Settings but does not open it. |
| Sign in | Menu, type, tap Sign in | Enter does nothing (KL-021). |
| Review the notebook | Menu, Notebook, tap find | Broken (KL-001). |
| Change terrain view | Chip, pick | Fine; the sheet covers the map so the result cannot be seen until closed (opinion). |
| Undo a mistake | Dismiss has no undo; site Delete has no confirm (KL-009) | |

## Hard-rule check

- Wording: every candidate and find screen says "possibility". Pass.
- Law: laws and the OAS number appear on first launch, Laws, the field notice and exports. Pass.
- Privacy copy overstates local-only storage (KL-040). The Maps button needs a decision (KL-041).
- No emojis found.
