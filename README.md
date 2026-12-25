# Farmandeh — 2D Grand-Strategy Geopolitical Simulation

Single-player 2D grand-strategy living-world simulation on the real Earth map.
Built strictly according to the WBS roadmap (`docs/plan/Game_Roadmap_latest.xlsx`,
2,705 tasks, 40 systems, 33 phases). Progress is tracked only in that workbook.

## Current phase
- **P01 — Design completion & spec freeze: COMPLETE (741/741 tasks, 2026-12-25).**
  All 40 system specs + the docs/release set are written, independently reviewed
  (RV-1…RV-10) and frozen; gate WBS-001023 recorded with the user's explicit
  approval.
- **P02 — Architecture, tech selection & feasibility spikes: IN PROGRESS
  (27/48 tasks, 2026-12-25).** Done: tech criteria, 10 ADRs (0001-0006,
  0008-0011), architecture map, benchmark harness (self-test 10/10) and 8
  headless spikes with real measurements — SoA 1.745 ms, worker messaging
  0.254/0.060 ms (SharedArrayBuffer NOT required), determinism 100/100 +
  libm divergence 2.17e-16, scheduler 1,343 days/s, save 2.36 s / load 1.00 s
  (GO, deflate-6), UIX messaging p95 0.275 ms, trace 0.35 µs/event.
  Remaining: GPU render gates (MapLibre/PixiJS 60 FPS) — need the reference
  machine; then ADR-0007/0012, review gate WBS-001040/041.
  Real progress: 768 / 2,705 tasks = 28.4%.
  Workbook: `docs/plan/Game_Roadmap_latest.xlsx` (v1.1, CHG-008).

## Layout
- `docs/spec/` — system specifications (one `<SYS>.md` per system + `_template.md`)
- `docs/adr/` — architecture decision records (from P02)
- `docs/plan/` — the roadmap workbook (single source of truth) + parsed digests
- `scripts/` — verification tooling (spec validators, workbook updater)

## Spec conventions
- Every spec follows the 16-part template in `docs/spec/_template.md`.
- Task text is English; planning notes may be Persian (AUTO-065).
- Verification: `python3 scripts/verify_specs.py` must pass for every spec.
