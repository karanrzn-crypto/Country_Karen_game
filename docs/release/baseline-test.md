# Baseline test record — engineering baseline on a clean clone (WBS-001058)

| Field | Value |
|---|---|
| Task | WBS-001058 — Complete the engineering baseline system test with pnpm verify on a clean clone |
| Risk | M |
| Date | 2026-12-26 |
| Commit under test | `1f9ce2a` (branch `v2`) |
| Result | **PASS — 0 manual steps, verify exit 0, 0 broken links, 3/3 policy documents present** |

## Clean-clone procedure (exactly what ran)

```bash
git clone --branch v2 --depth 1 https://github.com/karanrzn-crypto/Country_Karen_game.git
pnpm install --frozen-lockfile     # exit 0 — 0 manual steps
node scripts/verify.mjs            # ALL 4 STAGES GREEN — exit 0
```

No environment variable, no local patch, no manual configuration was needed
between clone and green verify. The pnpm global package store is a machine-level
cache and does not affect the clone/install/verify semantics.

## Verify stages on the clean clone

| Stage | Result |
|---|---|
| type-check | PASS |
| lint | PASS |
| boundary (dependency-cruiser 27 edges + workspace check + doc link check) | PASS |
| unit | PASS |

Doc link check inside the boundary stage: **104 markdown files, 195 internal
references checked, 0 broken links** (4 known forward references tracked in
`scripts/doc-link-allowlist.json`).

## Policy documents present (FND.050–FND.052)

| Ref | Document | Present |
|---|---|---|
| FND.050 | `docs/LICENCE_AUDIT.md` — licence audit process | yes |
| FND.051 | `NOTICE` — generated attribution file (ADR-0010) | yes |
| FND.052 | `.github/workflows/security.yml` — dependency vulnerability audit stage | yes |

## Live CI on the same commit (green-path and red-path evidence)

| Workflow | Run | Conclusion |
|---|---|---|
| ci (lint + type-check + boundary; unit) | 51820896091 | success |
| perf-smoke (x3 + variance gate) | 51820896062 | success |
| security (audit gate + NOTICE reproducibility) | 51820896069 | success |
| ci — seeded lint + type errors on throwaway branch `ci-red-demo` (deleted after the run) | 51821130385 | **failure (expected)** |

The red-path run proves the CI actually fails on a seeded lint error
(`Math.random()` in sim-core, LINT-DET-RAND) and a seeded type error
(TS2322), satisfying the WBS-001047 acceptance on the live runner.

Note on scope: the **full** 8-stage CI baseline (adding property + golden
suites) completes with the TST tasks (WBS-006021…006039) and is recorded by
WBS-001057; this record is the engineering-baseline anchor for M02 with the
stages that exist today, all green.

## Perf-smoke estimator note

The first live perf run (51820627900) failed the variance gate on
`fnv1a64_8m_ms` (spread 30.8% — a single ~40 ms sample hit one scheduler
jitter spike on the shared runner). Fixed by switching the estimator to
median-of-5 samples after 1 warm-up pass (`PERF-SMOKE-v2`, commit `1f9ce2a`):
workload sizes, the 4 field names and the 15% gate are unchanged. Green run
51820896062 followed; local 3-run spreads 2.1 / 5.4 / 0.4 / 0.6 %.
