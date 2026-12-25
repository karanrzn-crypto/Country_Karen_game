# Farmandeh — 2D Grand-Strategy Geopolitical Simulation

Single-player 2D grand-strategy living-world simulation on the real Earth map.
Built strictly according to the WBS roadmap (`docs/plan/Game_Roadmap_latest.xlsx`,
2,705 tasks, 40 systems, 33 phases). Progress is tracked only in that workbook.

## Current phase
- **P01 — Design completion & spec freeze: COMPLETE (741/741 tasks, 2026-12-25).**
  All 40 system specs + the docs/release set are written, independently reviewed
  (RV-1…RV-10) and frozen; gate WBS-001023 recorded with the user's explicit
  approval. Real progress: 741 / 2,705 tasks = 27.4%.
- **Next: P02 — Architecture, tech selection & feasibility spikes** (48 tasks,
  55 ready to start). Workbook: `docs/plan/Game_Roadmap_latest.xlsx` (v1.1).

## Layout
- `docs/spec/` — system specifications (one `<SYS>.md` per system + `_template.md`)
- `docs/adr/` — architecture decision records (from P02)
- `docs/plan/` — the roadmap workbook (single source of truth) + parsed digests
- `scripts/` — verification tooling (spec validators, workbook updater)

## Spec conventions
- Every spec follows the 16-part template in `docs/spec/_template.md`.
- Task text is English; planning notes may be Persian (AUTO-065).
- Verification: `python3 scripts/verify_specs.py` must pass for every spec.
