# Farmandeh — 2D Grand-Strategy Geopolitical Simulation

[![ci](https://github.com/karanrzn-crypto/Country_Karen_game/actions/workflows/ci.yml/badge.svg?branch=v2)](https://github.com/karanrzn-crypto/Country_Karen_game/actions/workflows/ci.yml?query=branch%3Av2)
[![perf-smoke](https://github.com/karanrzn-crypto/Country_Karen_game/actions/workflows/perf.yml/badge.svg?branch=v2)](https://github.com/karanrzn-crypto/Country_Karen_game/actions/workflows/perf.yml?query=branch%3Av2)
[![security](https://github.com/karanrzn-crypto/Country_Karen_game/actions/workflows/security.yml/badge.svg?branch=v2)](https://github.com/karanrzn-crypto/Country_Karen_game/actions/workflows/security.yml?query=branch%3Av2)

Single-player 2D grand-strategy living-world simulation on the real Earth map.
Built strictly according to the WBS roadmap (`docs/plan/Game_Roadmap_latest.xlsx`,
2,705 tasks, 40 systems, 33 phases). Progress is tracked only in that workbook.

## Current phase
- **P01 — Design completion & spec freeze: COMPLETE (741/741 tasks, 2026-12-25).**
  All 40 system specs + the docs/release set are written, independently reviewed
  (RV-1…RV-10) and frozen; gate WBS-001023 recorded with the user's explicit
  approval.
- **P02 — Architecture, tech selection & feasibility spikes: 46/48 (2026-12-25)
  — only the two reference-machine UIX runs remain.** Done (wave 1): tech
  criteria, 10 ADRs, architecture map, benchmark harness and 8 headless
  spikes — SoA 1.745 ms, worker messaging 0.254/0.060 ms
  (SharedArrayBuffer NOT required), determinism 100/100, scheduler
  1,343 days/s, save 2.382 s / load 1.021 s (GO, deflate-6), trace
  0.18 µs/event. Done (wave 2): ADR-0007 (5 numeric gates + PixiJS fallback),
  ADR-0012 (9 budgets), harness public API, RenderMap interface, CRS
  decision, picking rules. Done (wave 3, this session): the FULL browser-gate
  suite on SwiftShader with pre-reference labels per PRF#gates — MapLibre
  world 0.82 FPS / recolour 0.6 ms / 45.2 MB; PixiJS world 60.0 FPS (vsync
  ceiling, single-draw-call mesh) / recolour 0.3 ms / 19.6 MB; city zoom
  MapLibre 3.2 vs PixiJS 60.0 FPS; symbols stub 22.3 FPS + isolation annex;
  uPlot 5.3 ms render / 0.4 ms hover (both PASS 38-40x under budget);
  lightweight-charts 50 markets 1,066 ms (recorded FAIL vs proposed 500 ms;
  attribution 50/50 visible) with the virtualisation fallback listed; shell
  spike React+Zustand 1.2 ms delta-apply median + 0 renderer errors over a
  10-minute soak. Decision records: engine switch WBS-008011 (3 numeric
  criteria), P02 feasibility + "SharedArrayBuffer not required" WBS-005014,
  5 UIX gates + 7 pinned versions (all >= 2 weeks old) WBS-038038. Review
  gate WBS-001040 (independent ARCH-RV-3: 14 rows — after in-session fixes
  0 fails open) and architecture-baseline approval WBS-001041 (ADR index,
  0 ADRs proposed at anchor).
  Remaining (2): WBS-038031/038032 — their verification requires the
  reference machine (Iris Xe class); run `npm install && npm run gates:all`
  on the target laptop to finish them and finalise the ADR-0007 gate table.
- **P03 — Engineering infrastructure & tooling: 15/36 counted (2026-12-26).**
  Waves A-E (2026-12-25): coding standards, docs system + link checker,
  licence audit process, diagnostics policy, issue conventions, design-review
  process, pnpm monorepo scaffold (7 ADR-0002 members), strict TS + ESLint
  determinism rules, 27 boundary rules, 4-stage verify script, perf-smoke,
  audit gate, NOTICE generator (205 entries).
  Wave F (2026-12-26): **CI is live and green on GitHub Actions** — ci
  (lint+type-check+boundary / unit), perf-smoke (x3 + variance gate),
  security (audit gate + nightly + NOTICE reproducibility); red-path proven
  on the live runner (run 51821130385); engineering-baseline clean-clone
  test PASS (`docs/release/baseline-test.md`). Perf estimator upgraded to
  median-of-5 + warm-up (PERF-SMOKE-v2) after a real jitter failure.
  Remaining in P03: TST test-utils suite (WBS-006021…006039, 19 tasks —
  unlocks WBS-001048/001057), plus WBS-006030…006039 tooling.
  Real progress: 802 / 2,705 tasks = 29.6%.
  Workbook: `docs/plan/Game_Roadmap_latest.xlsx` (v1.4, CHG-013).

## Layout
- `docs/spec/` — system specifications (one `<SYS>.md` per system + `_template.md`)
- `docs/adr/` — architecture decision records (from P02)
- `docs/plan/` — the roadmap workbook (single source of truth) + parsed digests
- `scripts/` — verification tooling (spec validators, workbook updater)

## Spec conventions
- Every spec follows the 16-part template in `docs/spec/_template.md`.
- Task text is English; planning notes may be Persian (AUTO-065).
- Verification: `python3 scripts/verify_specs.py` must pass for every spec.
