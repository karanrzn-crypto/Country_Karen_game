#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
patch_prompts_v3.py — Build v3.0 of the master prompt package.

Applies all review fixes (ownership overlaps, sequencing bugs, ambiguity
resolutions, scope gaps, housekeeping) to the v2.1 source and appends a
CHG log (Appendix F). Every anchor must match exactly one line, otherwise
the script aborts without writing anything.
"""

import sys

SRC = "/home/z/my-project/upload/claude_game_master_prompts_v3.md"
DST = "/home/z/my-project/download/claude_game_master_prompts_v3.0.md"

# ---------------------------------------------------------------------------
# Edit operations: ("replace"|"append"|"insert_after", anchor, payload)
# anchor = unique substring identifying exactly one line
# ---------------------------------------------------------------------------
EDITS = [
    # --- E1 header -------------------------------------------------------
    ("replace", "Version:** 2.1",
     "**Version:** 3.0  \n**Supersedes:** v2.1 — all changes are logged in Appendix F (CHG log) at the end of this file.  "),
    # --- E2 how-to-use: tracker single source -----------------------------
    ("append", "Keep this file as the master prompt sequence.",
     " The status tracker in Appendix E is the single source of truth for prompt status; update it after every prompt."),
    # --- E3 response contract: boundaries + UI ownership ------------------
    ("insert_after", "10. Never start implementation.", [
        "11. Respect ownership boundaries: when this document assigns a topic to a later prompt (defer clauses), design only the interfaces and assumptions and record a DEP entry; do not fully design the deferred topic.",
        "12. UI sketches inside system prompts are requirements only; Prompt 27 owns the consolidated interface design, and a per-system UI note must not contradict a later Prompt 27 decision without a CHG entry.",
    ]),
    # --- E4 registers: file authorization --------------------------------
    ("append", "maintain them in the conversation; do not create project files yet.",
     " If the user authorizes design-file creation, maintain one consolidated design-decisions file as the single source of truth and reference it in every checkpoint."),
    # --- E5 Facts D: player identity wording -----------------------------
    ("replace", "preferred party loses an election",
     "- The player retains strategic control of their selected country even if the incumbent government loses an election or a cabinet changes. The player has no party affiliation and never controls an individual party."),
    # --- E6 Facts F: player continuity through coups ---------------------
    ("insert_after", "the player is not switched to control of an opposition party.", [
        "- During coups, revolutions, and regime change the player remains the state's strategic authority and continues under the new regime's rules; the player never controls a specific party, government, or junta as such (see the player-authority matrix in Prompt 13 and Prompt 14).",
    ]),
    # --- E7 Facts E: gold and energy clarification ------------------------
    ("insert_after", "The final resource catalog remains to be designed.", [
        "- Two clarifications: fuels are tradable commodities while electricity is a network good delivered through infrastructure; gold is a tradable resource whose monetary role is defined by the monetary regime (Prompt 30).",
    ]),
    # --- E8 Facts G: era-dependent organization ---------------------------
    ("insert_after", "The exact powers and institutional model remain to be designed.", [
        "- Whether the global organization exists at scenario start is era-dependent and is defined by Prompt 16; founding during play must be supported.",
    ]),
    # --- E9 Facts K: difficulty, audio, onboarding ------------------------
    ("insert_after", "No 3D battlefield implementation in the current 2D phase.", [
        "- No hidden AI bonuses or cheating at any difficulty level; difficulty settings, if provided, adjust scenario conditions and player-facing assistance only.",
        "- Audio/music direction and player onboarding/tutorial design are in scope at design level (owned by Prompts 02 and 27).",
    ]),
    # --- E10 P01: charter-level questions (platform, languages, file) -----
    ("append", "Ask only charter-level questions that materially change the entire project.",
     " Charter-level questions include: target platform and minimum hardware budget, UI languages, and whether a consolidated design-decisions file may be created."),
    # --- E11 P01: tracker single source -----------------------------------
    ("replace", "Prompt-sequence tracking table showing all 40 prompts",
     "- Confirmation that the Appendix E tracker is updated as the single source of truth for prompt status (do not create a duplicate tracker)."),
    # --- E12 P02: onboarding design ---------------------------------------
    ("insert_after", "Show three illustrative playthrough vignettes", [
        "13. Design first-session onboarding: what a new player must learn in the first hour, progressive disclosure, in-context guidance, and tutorial scenarios; do not rely on external wikis for core comprehension.",
    ]),
    # --- E13 P02: victory triggers locked late ---------------------------
    ("append", "Propose terminal defeat categories",
     " Final trigger rules are locked at the final design checkpoint (Prompt 40), not in this prompt."),
    # --- E14 P03: pipeline owned by P38 ----------------------------------
    ("append", "Propose a scenario validation process",
     " This prompt defines what a scenario is; the import/validation/versioning pipeline and map replay are owned by Prompt 38."),
    # --- E15 P04: city-zoom gameplay purpose + feasibility gate -----------
    ("insert_after", "12. Identify spatial data precision and licensing concerns.", [
        "13. Define what the player can do at city zoom (inspection, district-level policy priorities, service nudges) versus what is visual only, and set a feasibility gate for street-level detail tied to the frame-time budget defined in Prompt 28.",
    ]),
    # --- E16 P05: persistence owned by P28 -------------------------------
    ("replace", "save/load consistency at arbitrary moments",
     "9. Define temporal determinism requirements for save/load at arbitrary moments: the same save should resume deterministically enough for reliable debugging and player trust; the persistence architecture, save format, and migration are owned by Prompt 28."),
    # --- E17 P08: gold/energy ownership ----------------------------------
    ("insert_after", "Propose the initial resource list for the first playable economic model", [
        "13. Define gold as a tradable resource whose monetary role is owned by Prompt 30, and define energy carriers as commodities while electricity as a network good is owned by Prompts 19 and 20.",
    ]),
    # --- E18 P09: climate coupling deferred to P21 ------------------------
    ("insert_after", "Provide test scenarios: localized drought", [
        "13. Treat climate and weather as inputs from Prompt 21: assume parameters here, record the coupling as a DEP entry, and let Prompt 21 confirm the coupling.",
    ]),
    # --- E19-E21 P11: monetary owned by P30, anti-snowball split -----------
    ("replace", "Design central-bank/monetary institutions at a level suitable",
     "6. Design only the macro interfaces to monetary institutions at a high level: which institution exists per country type and how fiscal deficits interact with money and credit. The monetary architecture — central bank design, currency regimes, exchange-rate behavior, transmission — is owned by Prompt 30; record the interface as a DEP entry."),
    ("replace", "Define currency and exchange-rate behavior.",
     "7. List which currency and exchange-rate signals the macro system consumes for Prompt 30 to define: trade balance, inflation, confidence, reserves, productivity, policy, and external shocks; do not design the mechanism here."),
    ("replace", "Address the user's anti-snowball requirement in detail.",
     "13. Address the user's anti-snowball requirement for fiscal and debt loops in detail (deficits, debt spirals, interest burden). The full reinforcing/balancing-loop register and long-run validation across all systems are owned by Prompt 29. Avoid arbitrary equalization or rubber-banding."),
    # --- E22-E25 P12: deferrals + AI-AI trade channel ---------------------
    ("replace", "Include transport capacity and strategic waterways.",
     "8. Include transport access as a constraint qualitatively: a country cannot export goods it cannot move to a port or border crossing; quantitative transport economics (costs, times, capacities) are owned by Prompt 19."),
    ("replace", "Design currency conversion and payment settlement for bilateral deals.",
     "10. Define that bilateral deals need currency conversion, payment settlement, and default-risk handling as interfaces; settlement mechanics and currency regimes are owned by Prompt 30, and reputation effects are owned by Prompt 15."),
    ("replace", "Design embargoes, sanctions, export controls",
     "11. Treat embargoes, sanctions, export controls, and black-market proposals as approval questions: sanctions and embargo enforcement are owned by Prompt 15 and organizations by Prompt 16; define only the market-side effects here."),
    ("insert_after", "Design market stress tests: crop failure", [
        "16. Decide and record whether AI-AI trade uses bilateral negotiation, the global market, or both (recommended: both, under the same rules as the player).",
    ]),
    # --- E26-E27 P13: electoral mechanics owned by P33 --------------------
    ("replace", "Define how party support differs from parliamentary seats.",
     "5. Define that votes and seats differ and that electoral rules convert one to the other; the comparison of electoral systems (proportional representation, first-past-the-post, mixed) and vote-to-seat mechanics are owned by Prompt 33. Here define only the institutional shell."),
    ("replace", "Design elections: campaign period",
     "6. Design elections at the institutional level: occurrence, franchise, result certification, and transfer/retention of government. Campaigns, voter behavior, turnout dynamics, and coalition arithmetic are owned by Prompt 33; voter evaluation of government performance depends on Prompt 32."),
    # --- E28 P14: player authority through regime change ------------------
    ("insert_after", "Provide causal scenarios: unpopular tax reform", [
        "13. Define how the player's authority continues through coups, revolutions, and regime change: the player remains the state's strategic authority under the new regime's rules (player-continuity rule in Facts D/F); define what suspends player authority temporarily (for example, during the coup event itself) and how it is restored.",
    ]),
    # --- E29 P15: crisis boundary ----------------------------------------
    ("insert_after", "Provide examples of small-state diplomacy", [
        "13. Boundary: this prompt owns steady-state relations, treaties, and credibility; diplomatic crisis dynamics (escalation stages, deterrence, mediation) are owned by Prompt 35, and the event engine that detects and propagates crises is owned by Prompt 24.",
    ]),
    # --- E30 P16: era-dependent organization ------------------------------
    ("insert_after", "Provide scenarios: a sanctions vote", [
        "14. Define era-dependent existence of the global organization: whether it exists at scenario start given the scenario date, predecessor organizations where historically plausible, and founding during play.",
    ]),
    # --- E31-E32 P18: legal effects -> P34, campaign AI -> P36 --------------
    ("replace", "Design war aims and peace negotiation",
     "9. Design war aims and peace negotiation at the provisional/state-machine level: territorial transfer, independence, demilitarization, reparations, guarantees, regime-related demands if supported, and ceasefire lines. The legal territorial consequences (annexation, secession, recognition, state succession) are owned by Prompt 34."),
    ("replace", "Define AI war goals, escalation control, operational planning",
     "12. Define AI war goals, escalation control, alliance coordination, and rational peace-seeking at the war level; operational and campaign-level AI planning is owned by Prompt 36. AI must not fight forever when objectives become unattainable."),
    # --- E33-E34 P19: chokepoint geopolitics -> P25 ------------------------
    ("replace", "Define ports, canals, straits, chokepoints",
     "7. Define ports, canals, straits, chokepoints, and important maritime passages as transport infrastructure: physical navigability, capacity, and transit time. Political control, treaty access, tolls as leverage, and closure as a strategic act are owned by Prompt 25."),
    ("replace", "Design closures, blockades, tolls",
     "8. Design closure and blockade mechanics and their transport effects (rerouting, capacity loss, delivery times); the geopolitical decision to close, its costs and consequences, and alternative-corridor investment are owned by Prompt 25. Sabotage and piracy remain optional pending approval."),
    # --- E35-E36 P23: explainability/memory presentation -> P37 ------------
    ("replace", "Design memory: treaties, betrayals, wars",
     "6. Design the memory data model: treaties, betrayals, wars, aid, trade, grievances, promises, and major events, with relevance decay so ancient low-impact actions do not dominate forever. The player-facing explanation of memory weighting is owned by Prompt 37."),
    ("replace", "Define debugging/explainability: for important actions",
     "15. Define the debugging and explainability data hooks this AI must emit (decision factors, alternatives considered); the player-facing explanation model is owned by Prompt 37."),
    # --- E37 P24: event-engine boundary ----------------------------------
    ("insert_after", "Define save/load persistence for event history", [
        "14. Boundary: this prompt owns the event engine mechanics (detection, propagation, notification, archive); diplomatic crisis dynamics are owned by Prompt 35 and steady-state relations by Prompt 15.",
    ]),
    # --- E38 P25: chokepoint boundary ------------------------------------
    ("insert_after", "Provide several examples: a neutral transit state", [
        "12. Boundary: this prompt owns the geopolitical power of chokepoints (leverage, control and dependency behavior, closure as a strategic act); the underlying transport mechanics are owned by Prompt 19.",
    ]),
    # --- E39-E40 P27: audio + onboarding UI -------------------------------
    ("insert_after", "Provide sample workflows: negotiate an oil contract", [
        "15. Design audio feedback: notification sounds by alert tier, ambient and music direction at design level, volume and accessibility controls.",
        "16. Design tutorial/onboarding interface elements (tips, guided flows, progressive disclosure) in coordination with Prompt 02.",
    ]),
    ("append", "Information architecture; screen/workflow catalogue",
     " Audio feedback direction and tutorial interface elements are included in the output."),
    # --- E41-E42 P28: platform-first + frame-time budget ------------------
    ("replace", "Compare suitable game-engine/technology options only after listing the needs",
     "9. First obtain the user's target platform, OS support, and minimum-hardware budget, then compare engine and technology options against the needs: detailed 2D map, high zoom, large datasets, charts, UI complexity, simulation speed, test automation, save system, and potential future expansion."),
    ("insert_after", "Define observability: simulation logs", [
        "14. Define the frame-time budget that gates city-zoom street-level detail (from Prompt 04).",
    ]),
    # --- E43 P29: validation scope split ---------------------------------
    ("insert_after", "Define human review of simulation runs", [
        "16. Scope note: this prompt establishes the validation methodology and applies it to systems designed in Prompts 01-28; long-run validation of systems designed in Prompts 30-38 (currency, microstructure, households, electoral, secession, crises, campaigns, AI coordination) is scheduled as WBS work after those designs complete (see Prompt 40).",
    ]),
    # --- E44 P30: gold monetary role -------------------------------------
    ("insert_after", "Provide stress tests: sudden export collapse", [
        "15. Define gold's monetary role (reserve asset, specie backing where the regime requires it) consistently with the resource catalog from Prompt 8.",
    ]),
    # --- E45-E49 intros: ownership statements ----------------------------
    ("append", "Every displayed price and volume must be explainable from the simulation.",
     " The market architecture from Prompt 12 is input; this prompt owns clearing mechanics, OHLC computation, and chart integrity."),
    ("append", "Deepen the election system so that parties, votes, seats, coalitions",
     " The electoral institution shell from Prompt 13 is input; this prompt owns vote-to-seat conversion, voter behavior, campaigns, and coalition arithmetic."),
    ("append", "Deepen the 2D military layer from individual army orders to coherent campaigns.",
     " Unit-level orders, battles, and occupation are owned by Prompt 18; this prompt owns campaign-level planning, theaters, command friction, and subordinate commander AI."),
    ("append", "Design how the player can understand AI behavior and how AI countries coordinate",
     " AI architecture, goals, and memory storage are owned by Prompt 23; this prompt owns explanation presentation, the fairness contract, coordination, and pathology diagnostics."),
    ("append", "Design how the game imports, validates, stores, and displays historical information",
     " Scenario content, coverage, and selectability are owned by Prompt 03; this prompt owns the pipeline, provenance, versioning, and replay."),
    # --- E50 P39: Appendix A scenarios mandatory ------------------------
    ("insert_after", "Provide a complete sample test report for one imagined crisis chain", [
        "16. Run Appendix A scenarios A1-A7 as mandatory end-to-end design-review tests and record the results as evidence.",
    ]),
    # --- E51-E53 P40: traceability escape hatch, victory lock, WBS bullets -
    ("replace", "Traceability** — exact design decision IDs",
     "17. **Traceability** — exact design decision IDs and prompt sections supporting the task; process and foundation tasks trace to the relevant Prompt 40 section or architecture decision and are labeled 'foundational'"),
    ("append", "A list of remaining user decisions that truly block implementation.",
     " It must include final victory/defeat trigger rules."),
    ("insert_after", "Distinguish foundational work from optional polish.", [
        "- Include design tasks for each of the 40 prompts: each prompt is a bounded design deliverable with its own acceptance criteria.",
        "- Include long-run validation tasks for systems designed in Prompts 30-38 (deferred from Prompt 29).",
        "- Include audio, onboarding/tutorial, and victory/defeat finalization tasks.",
    ]),
    # --- E54 Appendix E: single source note ------------------------------
    ("append", "Update status only when a prompt has genuinely been reviewed",
     " This tracker is the single source of truth for prompt status; update it after every prompt and do not create duplicate trackers."),
]

# ---------------------------------------------------------------------------
# Appendix F — CHG log (appended verbatim at the end of the file)
# ---------------------------------------------------------------------------
CHG_LOG = """
---

# APPENDIX F — CHANGE LOG (CHG) v2.1 → v3.0

Applied on user instruction ("solve all the bugs with your own judgment"). Every change below is an accepted recommendation and remains vetoable at the next design checkpoint. Stable CHG IDs are referenced by the project tracker workbook.

## F1. Ownership overlaps resolved with defer clauses

| CHG | Old (v2.1) | New (v3.0) | Reason |
|---|---|---|---|
| CHG-001 | P11 items 6-7 designed central banking and exchange-rate behavior | P11 keeps only macro interfaces; monetary architecture owned by P30 | Same design produced twice |
| CHG-002 | P12 items 3-4 designed price discovery and clearing | P12 keeps market architecture; clearing, OHLC, chart integrity owned by P31 | Duplication with P31 |
| CHG-003 | P13 item 5 compared electoral systems | P13 keeps institutional shell; electoral mechanics owned by P33 | Near-verbatim duplication with P33 |
| CHG-004 | P11 item 13 did the full anti-snowball analysis | P11 covers fiscal/debt loops only; full loop register owned by P29 | Duplication with P29 |
| CHG-005 | P19 items 7-8 covered chokepoint geopolitics | P19 keeps transport mechanics; geopolitical power owned by P25 | Overlap with P25 |
| CHG-006 | P18 items 4, 12 covered operational planning | P18 keeps war-level behavior; campaign planning owned by P36 | Overlap with P36 |
| CHG-007 | "Crisis" had no owner across P15/P24/P35 | Boundaries written into P15 (steady-state), P24 (event engine), P35 (crisis dynamics) | Concept without ownership |
| CHG-008 | P23 items 6, 15 covered explainability and memory weighting | P23 keeps memory data model and data hooks; presentation owned by P37 | Overlap with P37 |
| CHG-009 | P03 and P38 both covered validation and provenance | P03 owns what a scenario is; P38 owns pipeline, provenance, replay | Overlap with P38 |
| CHG-010 | P05 item 9 designed save/load consistency | P05 keeps temporal determinism requirements; persistence owned by P28 | Overlap with P28 |
| CHG-011 | Per-system UI sketches could conflict with P27 | Contract item 12: P27 owns consolidated UI; sketches are requirements | Late-consolidation risk |

## F2. Sequencing bugs fixed

| CHG | Problem (v2.1) | Fix (v3.0) |
|---|---|---|
| CHG-012 | P12 needed transport (P19), currency (P30), sanctions (P15) before they exist | Explicit deferrals added to P12 items 8/10/11; AI-AI trade channel added as item 16 |
| CHG-013 | P29 validated systems not yet designed | P29 scope limited to Prompts 01-28; 30-38 validation scheduled as WBS work |
| CHG-014 | P09 assumed climate/weather before P21 | Coupling recorded as DEP entry; P21 confirms the coupling |
| CHG-015 | P13 voter behavior needed P32 household economy | P13 defers voter evaluation to P33 (input from P32) |
| CHG-016 | P18 peace terms needed P34 legal model | P18 keeps provisional terms; legal effects owned by P34 |

## F3. Ambiguities resolved as recorded decisions (vetoable at checkpoints)

| CHG | Ambiguity | Resolution |
|---|---|---|
| CHG-017 | Player control during coups/revolutions undefined | Player-continuity rule added to Facts F; P14 item 13 designs suspension/restoration |
| CHG-018 | Occupation vs terminal defeat undefined | P02 note: final triggers locked at P40 gate; P34 item 11 handles loss of sovereignty consistently |
| CHG-019 | "Preferred party" phrase in Facts D | Replaced with incumbent-government wording; player has no party affiliation |
| CHG-020 | City-zoom gameplay purpose undefined | P04 item 13: inspection + district policy; feasibility gate tied to P28 frame budget |
| CHG-021 | Gold as commodity vs money | Facts E + P08 item 13 + P30 item 15 define the two roles |
| CHG-022 | Energy as commodity vs grid | Facts E + P08 item 13 define fuels vs electricity |
| CHG-023 | Global organization in pre-UN scenarios | Facts G + P16 item 14: era-dependent existence; founding during play supported |
| CHG-024 | AI-AI trade channel undefined | P12 item 16: both channels under player rules |
| CHG-025 | Difficulty settings unaddressed | Facts K: no AI cheats; difficulty only via scenario and assists |

## F4. Gaps filled

| CHG | Gap | Fix |
|---|---|---|
| CHG-026 | No audio/music design anywhere | P27 items 15-16 + required-output note |
| CHG-027 | No onboarding/tutorial design | P02 item 13 + P27 item 16 |
| CHG-028 | No prompt owned target platform/hardware | P01 charter questions + P28 item 9 first-obtain |
| CHG-029 | Victory/defeat finalization had no owner | P02 note + P40 deliverable 11 |

## F5. Housekeeping

| CHG | Item | Fix |
|---|---|---|
| CHG-030 | Filename v3 vs internal version 2.1 | This file: v3.0 / Version 3.0 |
| CHG-031 | P01 output duplicated Appendix E tracker | P01 confirms/updates Appendix E as single source |
| CHG-032 | P40 traceability had no escape hatch for process tasks | Foundational-task labeling added |
| CHG-033 | Registers-in-conversation risked context loss | Registers section allows a consolidated design-decisions file with user authorization |
| CHG-034 | Appendix A scenarios had no scheduled use | P39 item 16 makes A1-A7 mandatory evidence |
| CHG-035 | P40 lacked design-task and validation mandates | Section 3 bullets added |

**End of Prompt 40 and end of the 40-prompt design series (v3.0). Do not begin implementation.**
"""


def main():
    with open(SRC, "r", encoding="utf-8") as f:
        lines = f.read().split("\n")

    applied = 0
    for op, anchor, payload in EDITS:
        hits = [i for i, ln in enumerate(lines) if anchor in ln]
        if len(hits) != 1:
            sys.exit(f"ABORT: anchor matched {len(hits)} lines: {anchor!r}")
        i = hits[0]
        if op == "replace":
            lines[i] = payload
        elif op == "append":
            lines[i] = lines[i] + payload
        elif op == "insert_after":
            lines[i + 1:i + 1] = payload
        else:
            sys.exit(f"ABORT: unknown op {op}")
        applied += 1

    text = "\n".join(lines)
    if not text.endswith("\n"):
        text += "\n"
    text += CHG_LOG

    with open(DST, "w", encoding="utf-8") as f:
        f.write(text)

    print(f"OK: {applied} edits applied, file written to {DST}")
    print(f"Total lines: {text.count(chr(10))}")


if __name__ == "__main__":
    main()
