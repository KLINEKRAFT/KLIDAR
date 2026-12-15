# Earthworks pins on the mounds: short design

2026-12-15. Approved by Colin on 2026-12-15. Plan: `docs/superpowers/plans/2026-12-15-earthworks-mound-pins.md`. Builds on "Mound pins with 3D" (PR #60, merged), spec `docs/superpowers/specs/2026-12-15-mound-pins-3d-design.md`.

## Why

Colin wants the Earthworks section to show a pin on each individual mound, named the way researchers name it, and to open any of them as a 3D point cloud from Earthworks. Today the section still draws one pin per park at the nearest town, and the park page only offers a "Mounds on the map" button. The aim (my reading) is a reference set of real mounds to train his eye against.

## What Colin sees

- **Map.** Once a park has mound pins, its town pin is gone and the mound pins stand for the park. A park with no mound pins yet keeps its town pin.
- **Park page.** A "Mounds" section lists every mound pin for that park. Tapping a row opens that mound in 3D. "Mounds on the map" becomes the main button; the "marker is a nearby town" line and "Show on map" are left out when the park has mound pins. Layout only, values are placeholders:

```
MOUNDS                                   <n> pins
<mound name>     <kind> · <size> m     found <score>   [ 3D ]
<mound name>     <kind> · <size> m     missed          [ 3D ]
...
[ Mounds on the map ]
```

- **Signed out.** Nothing changes: town pins and the page as today.

## Goals

- In Earthworks, the pins sit on the mounds and each mound is one tap from its 3D view.
- A park and its mounds read as one thing: no leftover town pin beside the real ones.

## Non-goals

- Exact positions for someone who is not signed in.
- Saved point clouds for offline use.
- Rich profiles (history, images, sources at length) for newly added parks. They get a minimal profile only (below).

## Anti-goals

- Mound positions in git or built into the app. `CLAUDE.md` rule 4 stands; Colin chose to keep it (2026-12-15).
- A pin for a mound whose location is not already published by a park, NPS, a state agency or the published research.
- Copy that encourages visiting, digging or sharing a location.

## Approaches

1. **Feed Earthworks from the signed-in mound pins (picked by Colin).** The mound rows already exist as known sites with a park prefix (`US-nnn:<suffix>`). The Earthworks map layer and the park page read them. Same result on his phone, the safeguard stays, and the list can later include sites whose positions should not be public.
2. **Remove the safeguard.** Exact positions in `data/earthworks`, shown to anyone and published in the repo. No sign-in or import needed. Not picked: the app address and the repo are open, and it would cap the list at parks that publish their own mound maps.
3. **Leave it as built.** The "Mounds on the map" button only. Not picked: the town pin stays beside the mound pins, and there is no per-mound list or 3D from Earthworks.

## How it works

Decided by Colin: approach 1. The rest are my calls.

- **Town pin.** The public layer leaves out a park when any known site carries that park's id, exactly or as a prefix. Today it only matches the exact id.
- **Mound list.** The park page lists the same rows the "Mounds on the map" button already counts, sorted naturally by name (Mound A, B, B1, C). Each row shows name, kind, size and the engine result, and opens the 3D page with the mound's name as the label and the box sized from its size, exactly as the known-site sheet does. Only rows with a position good to 15 m open in 3D.
- **Buttons.** With mound pins, "Mounds on the map" is the one accent button on the section.
- **New parks.** A park added by the research has no profile today, so it would not appear in Earthworks at all. Each new park gets a minimal public profile: id, name, town, state, type, period and one or two source links, with the usual town-level marker. Its mounds then list and pin the same way.
- **The mound list itself** is data, made in the chat app with the Mac and imported in Settings, as in `docs/mound-list.md`. It grows from the 24 parks to about 50, with every named or lettered mound at each.
- **Settled in the plan (my calls):** the Mounds section is the first section on the park page; an exact row is itself the 3D button; the list folds after 12 rows with a "Show all" button; back from a 3D view opened on a park page returns to that park; a park page already open picks up mound pins that load late; a minimal profile uses the existing data shape, so no new file is needed.

## Left to the builder

- The exact row layout at 390 x 844.
- Anything the plan's tests do not pin, in the style of the surrounding code.
