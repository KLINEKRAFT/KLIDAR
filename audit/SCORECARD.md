# Scorecard

**Updated 2026-12-12 after the fixes: 67.7 to 76.4.** The re-score and its evidence are at the end of this file. The table directly below is the baseline and is unchanged.

Strict grading. Each score is tied to evidence in this folder.

| Category | Weight | Score | Weighted | Evidence |
| --- | --- | --- | --- | --- |
| Functional reliability | 15% | 68 | 10.2 | Scan, search, sites, profile and offline flows worked in the browser. KL-001 breaks find and export from the notebook; KL-003 to KL-008 are unguarded failure paths. |
| Visual design quality | 15% | 72 | 10.8 | Distinct, consistent identity. Clipped candidate card (KL-017), misaligned button icons (KL-036), stock rounded attribution pill (KL-037), ghosting through sheets (KL-038). |
| User experience | 15% | 66 | 9.9 | Core loop is 2 taps. Layers sheet is 2.7 screens long (KL-039); Enter does not sign in (KL-021); several silent failures (KL-022, KL-023). |
| Code quality | 10% | 78 | 7.8 | 648 tests, strict TypeScript, consistent Result pattern, no innerHTML anywhere. Duplication and dead code (KL-046); no lint; five untested files. |
| Responsive design | 10% | 62 | 6.2 | No horizontal scroll at any of 11 sizes. Card clipped at 390 (KL-017); rail cut off in landscape (KL-019); full-width sheets on desktop (KL-020). |
| Security | 10% | 74 | 7.4 | Row-level security, storage policies and definer functions reviewed and sound; no secrets in the repo. Proxy risk (KL-002); no CSP (KL-012). Live configuration unverified. |
| Performance | 10% | 62 | 6.2 | Lighthouse mobile 71; LCP 1.5 s; CLS 0.008; TBT 2,160 ms; TTI 7.0 s; 1,378 kB main script; scan took 36 s in the test container. |
| Accessibility | 5% | 55 | 2.75 | Lighthouse 100 and axe mostly clean on static markup, but keyboard and dialog behaviour fail (KL-013 to KL-016). |
| Design consistency | 5% | 68 | 3.4 | Chamfers, type roles and panels are consistent; accent rule broken (KL-035); raw colours bypass themes (KL-043). |
| Production readiness | 5% | 60 | 3.0 | CI runs tests and build. No lint, headers, error monitoring or browser test; 2 critical dev-dependency advisories. |
| **Overall** | 100% | | **67.7** | Prototype quality (60 to 69), close to "functional but noticeably unfinished". |

## Marked unverified

- Security of the live deployment (headers, deployment protection, sign-up setting).
- Database response times (no access to the live database was used).
- 3D view, hunts and territories behaviour.
- iOS Safari behaviour, including the home-screen app, safe areas and the keyboard.

## Re-score after the fixes (2026-12-12)

Same rubric and weights. Scored on the merged build (this branch plus PR #27 from main) after a fresh audit by a reviewer that had not seen this folder or the git history.

| Category | Weight | Before | After | Weighted after | What moved it, and what holds it back |
| --- | --- | --- | --- | --- | --- |
| Functional reliability | 15% | 68 | 78 | 11.7 | 17 functional, reliability and data-integrity defects fixed, each from a failing test, including the notebook sheets (KL-001) and the hunt worker that failed on every call in production (KL-053). Held back: a live scan could not be re-run at the end (USGS index down); the hunt worker fix is not yet confirmed on a deployment; profile tool has no failure state (KL-061). |
| Visual design quality | 15% | 72 | 80 | 12.0 | Card no longer clipped, button icons aligned, credit chip restyled, sheets opaque, status line clear of the credit. Held back: dock labels in dense areas (KL-018), layers sheet length (KL-039). |
| User experience | 15% | 66 | 74 | 11.1 | Enter signs in, bad coordinates get a message, Back behaves, silent failures now say what happened. Held back: first-launch button below the fold (KL-068), KL-018, KL-039. |
| Code quality | 10% | 78 | 82 | 8.2 | 805 tests (648 before), `tsc` clean, shared focus helper instead of copies. Held back: no lint, duplicate code (KL-046), tooling (KL-045). |
| Responsive design | 10% | 62 | 82 | 8.2 | 0 controls off screen at 11 sizes (2 before); sheets 520 px from 768 px up; card fits at 390. Held back: small secondary links (KL-069); 23 px overlap at 320 x 568 with a card open. |
| Security | 10% | 74 | 80 | 8.0 | Proxy removed, security headers and CSP added, coordinate-shaped text no longer sent to geocoders (KL-055), bucket limits migration. Held back: CSP allows any https host for connections (KL-064); privacy wording inaccurate (KL-060); live configuration still unverified. |
| Performance | 10% | 62 | 64 | 6.4 | Lighthouse median 71 to 72 (flat); water-mask peak memory 356 to 269 MB; replaced renders no longer computed. Held back: 1.39 MB start-up script (KL-044) untouched. |
| Accessibility | 5% | 55 | 78 | 3.9 | Serious axe violations 2 to 0; Tab order, focus ring, dialog behaviour on sheets, first-launch notice and image viewer; 44 px markers. Held back: off-screen markers in Tab order (KL-070); VoiceOver untested. |
| Design consistency | 5% | 68 | 72 | 3.6 | Law cards and credit chip now use the system's frame and type. Held back: accent rule (KL-035) and raw colours (KL-043) open. |
| Production readiness | 5% | 60 | 66 | 3.3 | Headers in `vercel.json`, CI green, hunt worker export fixed. Held back: two migrations not applied to the live database, no lint, no error monitoring, no browser test in CI, dev-only audit advisories remain. |
| **Overall** | | **67.7** | **76.4** | | Beta quality (70 to 79). |

### Measured before and after

| Measure | Before | After |
| --- | --- | --- |
| Unit tests passing | 648 | 805 |
| Issues resolved (tracker) | 0 of 50 | 45 of 71, plus 3 partly |
| P1 and P2 issues open | 20 of 20 | 3 open and 1 partly, of 27 (two of the open ones wait on Colin's decision) |
| Serious axe violations | 2 | 0 |
| axe violations on Sites list | 21 | 0 |
| Controls off screen, 11 viewports | 2 | 0 |
| Candidate card width at 390 px | 412 px | 250 to 360 px |
| Sheet width at 1280 px | 1,280 px | 520 px |
| Map marker tap area | 24 to 36 px | 44 px |
| Tab stops before Search on the home screen | 20 | 0 |
| Water-mask peak memory, 2048 x 2048 | 356 MB | 269 MB |
| Lighthouse performance, median of 5 | 71 | 72 |
| Total Blocking Time, median of 5 | 2,275 ms | 1,870 ms |
| `/api/hunt-work` | fails every call (production log) | exports fixed; not yet seen running |
| `npm audit --omit=dev` | 0 | 0 |

### The independent reviewer's own scores

The fresh audit scored the app out of 10 on its own scale, on a build made **before** KL-051 to KL-058 were fixed, and without being able to run a scan (USGS was down) or sign in: functional 6, visual 8, experience 6, code 7, responsive 8, security and privacy 6, performance 6, accessibility 5, consistency 7, readiness 5. Weighted the same way that is about 66. It is a stricter and coarser reading than the table above, and it is recorded here so the 76.4 is not the only number. Six of its findings are now fixed; the other thirteen are open as KL-059 to KL-071.

The baseline was also too generous in one respect: it did not find that the hunt worker was failing in production.

### Regressions

- **One regression from this work:** the Back-button fix (KL-028) could step back twice when the store was busy. Found by the fresh audit, fixed as KL-054.
- **Two defects from merging main:** status line over the map credit (KL-051) and 'Offline' wording for a service fault (KL-052). Both fixed.
- No other regression found: 805 tests pass, the responsive sweep and axe runs are equal or better on every screen, and Lighthouse is flat.

### Still unverified

Live deployment (headers, deployment protection, the hunt worker fix), the live database, signed-in flows against the real backend, the 3D view, iOS Safari and VoiceOver, and a full scan on the final build.
