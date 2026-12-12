# Responsive testing

Home, Settings and Sites were captured at each size (`screenshots/r-<width>x<height>-*.jpg`). A script also measured every control for horizontal overflow, off-screen position and size.

| Viewport | Horizontal scroll | Result |
| --- | --- | --- |
| 320 x 568 | None | Usable. Search placeholder truncates; Settings chips fit. |
| 375 x 667 | None | Usable. Rail (6 buttons) ends close to the Scan view button. |
| 390 x 844 | None | Target size. Expanded candidate card is clipped on the right (KL-017). |
| 430 x 932 | None | Good. |
| 768 x 1024 | None | Works, but it is the phone layout stretched: sheet 768 px wide. |
| 1024 x 768 | None | Same. |
| 1280 x 800 | None | Same; sheet 1,280 px wide. |
| 1440 x 900 | None | Same; segmented controls about 700 px per option. |
| 1920 x 1080 | None | Same. |
| 2560 x 1440 | None | Sheet 2,560 px wide; type is small against the canvas (KL-020). |
| 844 x 390 (landscape phone) | None | **Rail cut off**: Sites and 3D view are below the screen (KL-019). Scan view sits mid-map. |

## Findings

- **KL-017 (P2):** candidate card clipped at 390 px.
- **KL-019 (P2):** rail unreachable in landscape.
- **KL-020 (P2):** no maximum width on sheets or pages from 768 px up.
- **KL-016 (P2):** map markers 24 to 36 px.
- Inline source links on site pages are 19 to 41 px tall. These are text links inside paragraphs, which WCAG 2.5.8 exempts.

## Context

KLIDAR is a single-user iPhone home-screen app, so tablet and desktop are secondary. Landscape and the 390 px card are the two that affect real use.

## Not tested

The on-screen keyboard (Chromium emulation does not show one), iOS safe areas on a real device, and Dynamic Type.
