# Farmandeh — 2D Grand-Strategy Geopolitical Simulation

Single-player 2D grand-strategy living-world simulation on the real Earth map.
Built strictly according to the WBS roadmap (`docs/plan/Game_Roadmap_latest.xlsx`,
2,705 tasks, 40 systems, 33 phases). Progress is tracked only in that workbook.

## Current phase
- **P01 — Design completion & spec freeze** (741 tasks): authoring the frozen
  16-section specification for each of the 40 systems under `docs/spec/`.
- Implementation starts only after phase gate WBS-001023 (explicit user approval
  of the design), per the roadmap governance rules.

## Layout
- `docs/spec/` — system specifications (one `<SYS>.md` per system + `_template.md`)
- `docs/adr/` — architecture decision records (from P02)
- `docs/plan/` — the roadmap workbook (single source of truth) + parsed digests
- `scripts/` — verification tooling (spec validators, workbook updater)

## Spec conventions
- Every spec follows the 16-part template in `docs/spec/_template.md`.
- Task text is English; planning notes may be Persian (AUTO-065).
- Verification: `python3 scripts/verify_specs.py` must pass for every spec.
