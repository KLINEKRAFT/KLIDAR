# Scorecard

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
