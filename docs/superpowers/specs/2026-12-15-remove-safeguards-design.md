# Remove the in-app safeguards (design)

Approved by Colin, 2026-12-15. A small change: one PR, tests updated with it.

## Intent and why

KLIDAR is Colin's own phone and laptop tool behind his own sign-in. The warnings, gates and required wording slow him down and repeat what he already knows. He asked to take them out and rely on the password.

## Goals

- No gate or popup stands between Colin and the map, the export sheet or My location.
- No law or privacy banner is pushed at him on the candidate, find, export or field screens.
- The wording rule ("every candidate is a possibility") stops being a requirement. Copy may say "mound" or "candidate".
- `CLAUDE.md` is rewritten so its rules match what the app now does.

## Non-goals and kept on purpose

- The sign-in, owner-only RLS, the private `find-snapshots` bucket and signed URLs of at most 1 hour all stay. They are what the password protects.
- Nothing is ever sent or shared automatically; that is code behaviour, not a warning, and stays.
- The "Laws and reporting" sheet stays in Settings as a reference Colin opens himself. It no longer blocks or pops up.
- No new copy encourages digging, visiting a site or sharing a location.
- No app lock (idle passcode). Colin declined it.
- Known-site data is still never committed.

## Approaches considered

1. **Remove the friction, keep the protection (chosen).** Delete gates, popups and banners; keep auth and data rules.
2. Strip everything including auth and the private bucket. Rejected: it removes the password protection Colin asked for.
3. Hide the warnings behind a setting. Rejected: Colin wants them gone, and a setting keeps the code and tests.

## What changes

- `src/ui/firstLaunch.ts` and its mount in `src/main.ts`: removed; the `ack` pref is ignored.
- `src/notebook/exportSheet.ts`: the `warn-box` privacy warning removed.
- `src/field/fieldSheet.ts`: the first-use notice removed; My location starts on the first tap.
- Law and "possibility" banners on the candidate sheet, find sheet, hunts page, point cloud page, profile tool and layers sheet: removed or reworded where they are banners. Neutral evidence text from the scan engine is left alone.
- `src/ui/legal.ts` stays, used only by the Settings reference sheet.
- `CLAUDE.md` hard rules and `docs/ROADMAP.md` updated to say these were removed on 2026-12-15 and what remains.
- Tests that assert the removed notices are deleted or inverted; the rest of the suite stays green and `tsc` clean.

## Left to the builder

The exact banner lines in each file. The plan lists them by grep first and removes them one file at a time, test first.
