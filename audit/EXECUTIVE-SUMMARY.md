# KLIDAR audit: executive summary

> **Update, 2026-12-12, after the fixes:** score 67.7 to 76.4, then 77.9 after a second round. 54 of 72 issues resolved and 5 partly (22 were added by a fresh audit, by merging main and by the live scan check). The re-score, the measured before and after, and what is still unverified are in `SCORECARD.md`; each fix is in `FIX-LOG.md`. The rest of this page is the original audit.

Audited 2026-12-12 at commit `e94f543` (branch `claude/youthful-meitner-t9scwb`, clean working tree). No application source was changed.

**Overall score: 68 / 100 (prototype quality, at the top of that band).** The scan engine, privacy model and database rules are sound and well tested. What holds the score down is one broken notebook path, an unused proxy that is a real security risk, weak keyboard and screen-reader support, and a start-up bundle that blocks the phone for about two seconds.

## What was done

- Baseline: `npm test` 648 of 648 passing, `npm run build` clean, `npm audit` 3 advisories (dev toolchain only).
- Three independent code reviews covering security and database, UI and state, and the scan engine.
- Real-browser testing with Playwright on the production build: 38 phone screenshots across every screen, 33 responsive screenshots at 11 viewport sizes, a mocked signed-in session for the notebook, keyboard-only and axe-core passes, Lighthouse, and offline and no-coverage runs.

## The five findings that matter most

| # | Issue | Why it matters |
| --- | --- | --- |
| KL-001 | Find and export sheets open behind the Notebook page | Tapping a find or Export in the notebook appears to do nothing. Reproduced. |
| KL-002 | `/api/proxy` can serve attacker HTML from the app's origin | Could expose the session and find coordinates. The proxy is unused, so it can simply be deleted. |
| KL-013 | Sheets are not usable dialogs | No focus move, no Escape, Tab walks the map behind the sheet. Reproduced. |
| KL-017 | Candidate card is cut off at 390 px | The score, evidence line and 3D button are clipped on the phone the app is built for. |
| KL-044 | 1.38 MB start-up script | Lighthouse mobile: 2,160 ms blocked, 7.0 s to interactive. |

50 issues in total: 0 critical, 2 high, 18 medium, 25 low, 5 enhancements. See `BUG-REPORT.md` and `issues.json`.

## What could not be verified

- **The live site and database.** Deployment protection, live response headers, whether Supabase sign-ups are disabled, and whether the live schema matches the migration files.
- **3D view, hunts, territories.** They need the Vercel functions, which do not run under the local preview.
- **Real notebook writes.** The notebook was tested against a mocked backend; no production data was touched.
- **iOS Safari.** All browser testing was in Chromium.
- **API failure inside the scan worker.** Request interception did not reach the worker, so timeout findings rest on code reading.

## Decision needed

The roadmap in `IMPLEMENTATION-PLAN.md` is ordered by severity. Nothing has been fixed yet: the audit rules say to present findings for approval first.
