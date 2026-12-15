# Desktop map controls (design)

Proposed 2026-12-15 after Colin asked for better laptop use: zoom buttons, an aerial view slider, "basic stuff". One PR, tests with it.

## Intent and why

On a laptop the map is hard to zoom precisely (wheel only, no buttons) and it takes taps to see what is actually on the ground above a rise. Colin wants quick zoom controls and a fast way to blend lidar and aerial photos.

## Goals

- **Zoom buttons.** Plus and minus buttons in the tool rail on wide screens (width 768 px and up, with a fine pointer). The Compass button already resets north.
- **Aerial slider.** A 0 to 100% slider that fades the existing aerial layer over the lidar view. Moving it above 0 turns the aerial layer on; 0 turns it off. The `A` key toggles between 0% and the last non-zero value. The value is remembered between visits (local prefs).
- **Keyboard on the map** (ignored while typing in a field or when a sheet is open): `+` and `-` zoom, arrow keys pan, `S` scan, `L` layers, `N` notebook, `Esc` closes the open sheet (already built).
- **Scale bar** in a corner, in metres and feet.
- **Hover labels** on the rail buttons (title text).
- **Wide-screen panel.** At 1100 px and up the sheets dock to the right side as a panel, so the map stays visible while reading a candidate or find. Below that they stay bottom sheets.

## Non-goals

- No compare divider (a draggable split) in this PR; a possible second pass.
- No new imagery source, no CSP change, no new network call.
- No change to the phone layout below 768 px apart from the slider also being reachable in Layers.
- No change to auth, RLS, storage or any safeguard.

## What recon found

- Aerial already exists: `src/map/contextLayers.ts` draws USDA NAIP (`apps.geo.fpac.usda.gov`) as a context layer at a fixed 0.85 opacity, switched on and off from Layers or a rail chip. `vercel.json` already allows `https:` images and connections. So the slider only changes opacity; nothing new is fetched.
- The rail (`src/ui/rail.ts`) is one 44 px column of six buttons; layout constants live in `src/ui/layout.ts`, and sheets are centred at 520 px from 768 px up (`src/styles/base.css`).
- The only global key handling is Escape and Tab inside sheets (`src/ui/sheet.ts`).

## Approaches considered

1. **Extend the existing aerial layer with an opacity value (chosen).** Add `aerialOpacity` to state and prefs, wire it to `raster-opacity`, add the slider. Smallest change, reuses the loaded tiles and the year lookup.
2. A second, always-on aerial base map under the lidar view. Rejected: a second tile pipeline and a CSP review for no extra benefit.
3. Replace the lidar view with aerial using a toggle only. Rejected: Colin asked for a slider to blend the two.

## Parts left to the builder

Exact slider placement (rail on wide screens, Layers sheet everywhere), icon art for the zoom buttons, and the panel's width and transition.
