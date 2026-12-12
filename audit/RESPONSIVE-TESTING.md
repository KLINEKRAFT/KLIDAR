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

## After the fixes (2026-12-12, merged build)

The same script was run again at the same 11 sizes (`screenshots/after/r-<width>x<height>-*.jpg`).

| Viewport | Before | After |
| --- | --- | --- |
| 320 x 568 | Usable | Usable. Rail in two columns, lowest button ends at 298 px. Known limit: with a candidate card open, Scan view and Profile overlap by about 23 px. |
| 375 x 667 | Rail ended close to Scan view | Rail in two columns, lowest button ends at 298 px |
| 390 x 844 | Candidate card 412 px wide, clipped (KL-017) | Card 250 to 360 px, fully on screen |
| 430 x 932 | Good | Good |
| 768 x 1024 | Sheet 768 px wide | Sheet 520 px, centred |
| 1024 x 768 | Sheet 1,024 px wide | Sheet 520 px, centred |
| 1280 x 800 | Sheet 1,280 px wide | Sheet 520 px, centred |
| 1440 x 900 | Sheet 1,440 px wide | Sheet 520 px, centred |
| 1920 x 1080 | Sheet 1,920 px wide | Sheet 520 px, centred |
| 2560 x 1440 | Sheet 2,560 px wide | Sheet 520 px, centred |
| 844 x 390 | 2 of 6 rail buttons below the screen (KL-019) | All 6 on screen in three columns, lowest ends at 246 px |

- Horizontal scroll: none at any size, before or after.
- Controls off screen: 2 before (landscape rail), 0 after.
- Map markers: 24 to 36 px touch area before, 44 px after (19 of 19 respond 20 px off-centre).
- Long-press menu (added on main during this work): checked at 390, 320 and 1280 wide; nothing covered, no sideways scroll.
- Map status line: overlapped the map credit after the merge (KL-051); now clear of every control at 390 x 844, 320 x 568, 844 x 390 and 1280 x 800.
- Still flagged, as at baseline: inline source links on site pages (19 to 41 px tall), which WCAG 2.5.8 exempts.

Still not tested: the on-screen keyboard, iOS safe areas on a real device, Dynamic Type.

## Second round (2026-12-12)

Sweep of the ten audit viewports (320 x 568 to 2560 x 1440) on the final build: no horizontal scroll on the map or the Sites list, no overlapping fixed controls, no console errors, and the Notebook and Hunts pages take focus on their heading at every size. First-launch notice: the "I understand" button is in view on load at 320 x 568 (500 to 544 px), 375 x 667 (599 to 643) and 390 x 844 (776 to 820). Settings Cache row at 320 and 390 wide: text and button do not touch.
