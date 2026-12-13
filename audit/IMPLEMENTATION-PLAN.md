# Implementation roadmap

Ordered by severity. Each phase is one branch and one pull request, per the repository rules, and each fix starts with a failing test. Sizes: S under an hour, M a few hours.

## Phase 1: critical defects and security

| Issue | Change | Size |
| --- | --- | --- |
| KL-001 | Sheet and toast z-index above pages | S |
| KL-002 | Delete `api/proxy.ts` and the unused proxy branch | S |
| KL-012 | Security headers and CSP in `vercel.json` | M |
| KL-011 | Make the older migrations match the fixed functions | S |
| KL-033 | http(s)-only source links | S |

Dependency: KL-012 needs the full list of hosts the app talks to; test on a preview before merging.

## Phase 2: functional reliability

| Issue | Change | Size |
| --- | --- | --- |
| KL-003 | Scan ids and single-flight scans | M |
| KL-005, KL-006 | Timeouts, per-tile error isolation, one retry | M |
| KL-008 | Guarded storage; `saveArea` cleanup | S |
| KL-004 | Hunts load on cold start | S |
| KL-009 | Known-site save guard and delete confirm | S |
| KL-023, KL-024, KL-027 | Stale dock, dismissed finds, find-sheet rollback and guards | M |
| KL-029 | "Unavailable" distinct from "offline" | S |
| KL-034 | Hunt retry cap and server-side size limit (migration) | M |
| KL-007 | Neighbouring UTM zone tiles | M, needs a real-data check |

KL-003 should land before KL-005 because both touch `src/scan/client.ts`.

## Phase 3: user experience and workflow

KL-021 (Enter signs in), KL-022 (coordinate feedback), KL-040 (privacy copy), KL-028 (Back behaviour), KL-026 and KL-025 (hunts), KL-047 (units: finish or remove), KL-041 (Maps button: Colin's decision).

## Phase 4: visual design and design system

Quick wins: KL-017 (card width), KL-036 (button alignment), KL-037 (attribution), KL-038 (opaque sheets), KL-042 (small defects).
Larger: KL-035 (selected state), KL-018 (pager), KL-039 (Layers restructure), KL-043 (tokens), KL-019 and KL-020 (landscape and wide screens).

KL-035 and KL-043 should be done together, before KL-039, so the Layers rebuild uses the new states and tokens. KL-039 and the dock rebuild change approved layouts and need Colin's sign-off on a mock-up first.

## Phase 5: performance and accessibility

KL-013, KL-014, KL-015, KL-016, KL-049 (dialogs, focus, states, hit areas), then KL-044 (code splitting), KL-031, KL-032 (wasted work), KL-010 (worker memory), KL-030 (3D disposal), KL-048.

KL-015 depends on the state layer from Phase 4.

## Phase 6: regression and production verification

- Re-run every script in `TEST-RESULTS.md` and compare with this baseline: 648 tests, Lighthouse 71 / TBT 2,160 ms, axe results, the 11-size matrix.
- Add one Playwright smoke test to CI; add `noUnusedLocals`; resolve or accept the dev-only advisories (KL-045, KL-046).
- Check the live items this audit could not: deployment protection, sign-up setting, live headers, schema match, 3D and hunts on a preview, and an iPhone pass.
- Fresh audit and updated scorecard.

## Targets

| Measure | Now | Target |
| --- | --- | --- |
| Open P1 / P2 | 2 / 18 | 0 / 0 |
| Lighthouse performance | 71 | 85 or more |
| Total Blocking Time | 2,160 ms | under 600 ms |
| axe serious violations | 2 | 0 |
| Overall score | 68 | 85 or more |
