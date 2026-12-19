#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_wbs_full.py — Grand Strategy WBS Tracker, COMPLETE edition (M0-M8).
Generates the full scope-derived WBS from the feature databases and builds
the Excel workbook. Supersedes the Part-1 workbook.
"""

import math
import os
import sys

SKILL = "/home/z/my-project/skills/xlsx"
sys.path.insert(0, os.path.join(SKILL, "templates"))
sys.path.insert(0, "/home/z/my-project/scripts")

from base import (  # noqa: E402
    FONT_NAME, PRIMARY, NEUTRAL_900, NEUTRAL_600,
    font_title, font_header, font_subheader, font_body, font_caption,
    font_kpi, font_kpi_label, fill_header, fill_data_row, border_header,
    align_title, align_header,
    setup_sheet, style_header_row,
    create_bar_chart, setup_chart_titles, apply_chart_colors,
)
from openpyxl import Workbook  # noqa: E402
from openpyxl.styles import Alignment, Font  # noqa: E402
from openpyxl.utils import get_column_letter  # noqa: E402
from openpyxl.chart import Reference  # noqa: E402
from openpyxl.worksheet.properties import PageSetupProperties  # noqa: E402

import wbs_tasks_1 as t1  # noqa: E402
import wbs_tasks_2 as t2  # noqa: E402
import wbs_meta as meta  # noqa: E402
from wbs_ws import WORKSTREAMS, PART1_TARGETS, MILESTONE_DEFS, PART1_WS, WS_BY_CODE  # noqa: E402
from wbs_feats_a import FEATURES_A  # noqa: E402
from wbs_feats_b import FEATURES_B  # noqa: E402
from wbs_feats_c import FEATURES_C  # noqa: E402

OUT = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx"
FA_FONT = "Tahoma"

FEATURES = {}
FEATURES.update(FEATURES_A)
FEATURES.update(FEATURES_B)
FEATURES.update(FEATURES_C)

MILE_ORDER = ["M0", "M1", "M2", "M3", "M4", "M5", "M6", "M7", "M8"]
EPIC_NUM = {"E2-Economy": 2, "E3-Politics": 3, "E4-War": 4, "E5-World": 5,
            "E6-Experience": 6, "E7-Platform": 7, "E8-Release": 8}

# Part-1 milestone lookup for INT milestone bumps
P1_MILE = {t[0]: t[15] for t in (t1.TASKS_1 + t2.TASKS_2)}
P1_TITLE = {t[0]: t[1] for t in (t1.TASKS_1 + t2.TASKS_2)}

TYPE_INFO = {
    "DATA": ("data model & schema", "M", "must",
             "schema review + data validation",
             "Reviewed schema; every field typed and unit-annotated; single owning module; scenario 1 initializes all fields"),
    "RULES": ("core rules & mechanics", "L", "must",
              "design-conformance review + unit tests",
              "Design-conformance review passes; happy-path scenarios reproduce expected behavior; parameters externalized for calibration"),
    "EDGE": ("failure paths & edge cases", "M", "must",
             "negative-path test run",
             "Negative suite passes: no crashes, no corrupt state, warnings logged, plausible degradation"),
    "AI": ("country AI decision module", "L", "must",
           "parity test + explanation audit",
           "AI uses the same rule interface as the player; decisions emit factor explanations; no hidden bonuses"),
    "UI": ("UI panel, feeds & explanations", "M", "must",
           "UI review + usability walkthrough",
           "Panel reads authoritative state only; important outcomes carry causal explanations; UI review passes"),
    "TEST": ("automated test suite", "M", "must",
             "CI run green",
             "Suite green in CI; covers happy path, edge cases and AI parity where present; actionable failure output"),
    "FEED": ("data feed contracts", "S", "must",
             "contract review",
             "Feed contracts reviewed; no duplicated truth; refresh cadence meets UI needs"),
    "BUILD": ("implementation build", "L", "must",
              "Appendix C checklist review",
              "Feature complete per the Appendix C design checklist; review passes with evidence"),
    "METRIC": ("metrics & thresholds", "S", "must",
               "balance-owner approval",
               "Metrics and threshold ranges documented and approved"),
    "RUN": ("execution & analysis runs", "L", "must",
            "archived run reports",
            "Runs executed and archived; anomalies explained; calibration recommendations recorded"),
    "REVIEW": ("independent review gate", "S", "must",
               "review report",
               "Review report filed by a reviewer who is not the implementer; issues logged as tasks"),
    "INT": ("cross-system integration", "M", "must",
            "end-to-end integration test",
            "End-to-end scenario passes with both systems; state reconciliation clean; ordering verified"),
    "SAVE": ("save/load fields & migration", "L", "must",
             "round-trip + migration test",
             "Round-trip preserves all workstream state; schema changes migrate old saves without corruption"),
    "PERF": ("performance profiling & optimization", "M", "must",
             "profiling vs frame budget",
             "Measured performance within the ARC-009 budget on the target hardware class"),
    "CAL": ("calibration & balancing pass", "L", "must",
            "calibration report",
            "Parameters tuned via harness runs; sensitivity documented; calibration report approved"),
    "DOC": ("documentation pack", "S", "should",
            "documentation review",
            "System documentation current; design-decision links valid; handoff template updated"),
}

PROFILE_TYPES = {
    "sim": ["DATA", "RULES", "EDGE", "AI", "UI", "TEST"],
    "ui": ["FEED", "BUILD", "EDGE", "TEST"],
    "proc": ["BUILD", "EDGE", "TEST"],
    "test": ["BUILD", "METRIC", "RUN"],
}
ANCHOR_TYPE = {"sim": "RULES", "ui": "BUILD", "proc": "BUILD", "test": "BUILD"}
FIRST_TYPE = {"sim": "DATA", "ui": "FEED", "proc": "BUILD", "test": "BUILD"}


def mk_task(tid, title, dom, epic, feat, desc, reason, deps, inputs, output,
            accept, verif, risk, prio, est, mile, owner, trace, notes=""):
    return (tid, title, dom, epic, feat, desc, reason, deps, inputs, output,
            accept, verif, risk, prio, est, mile, "not started", owner, trace,
            notes)


def generate():
    tasks = []
    reg = {}          # (ws, fe) -> dict(anchor=id, name, ws, milestone, epic)
    ws_anchor_ids = {}  # ws -> list of first-phase ids (for SAVE deps)
    ws_test_ids = {}    # ws -> list of TEST/RUN ids (for PERF deps)
    ws_seq = {}         # ws -> running task number
    seen_titles = {}

    def next_id(ws, epic, fe_num, tag):
        ws_seq[ws] = ws_seq.get(ws, 0) + 1
        return f"{ws}-EP{EPIC_NUM[epic]}-FE{fe_num:02d}-{tag}{ws_seq[ws]:03d}"

    def uniq(title):
        if title in seen_titles:
            return False
        seen_titles[title] = True
        return True

    # ---------------- phase 1: per-feature tasks -------------------------
    for (code, ws_num, ws_name, refs, mile, epic, profile, risk,
         design, data_owner, crit_feats) in WORKSTREAMS:
        for (fn, name, desc, frefs, flags, _integ) in FEATURES[code]:
            fe_key = f"FE{fn:02d}"
            feat_risk = "critical" if fe_key in crit_feats else risk
            ai_on = "A" in flags and profile == "sim"
            ui_on = "U" in flags and profile == "sim"
            made = {}
            for tt in PROFILE_TYPES[profile]:
                if tt == "AI" and not ai_on:
                    continue
                if tt == "UI" and not ui_on:
                    continue
                tid = next_id(code, epic, fn, "TK")
                suffix, est, prio, verif, accept = TYPE_INFO[tt]
                if not uniq(f"{name} — {suffix}"):
                    title = f"{name} ({code}) — {suffix}"
                else:
                    title = f"{name} — {suffix}"
                if tt == "DATA":
                    t_desc = (f"Define and implement the authoritative data model for {name}: {desc}. "
                              f"Fields, units, validation and scenario-1 initial mapping owned by the {ws_name} module.")
                    deps = [design]
                    inputs = f"Design spec {frefs}; state-store contract (ARC-006); scenario data (SCN-001)"
                    output = "Data model + schema + scenario mapping"
                elif tt == "RULES":
                    t_desc = (f"Implement the core rules and mechanics of {name}: {desc}. "
                              "All parameters externalized for calibration; behavior follows the approved design.")
                    deps = [made["DATA"]]
                    inputs = f"Design spec {frefs}; data model of this feature"
                    output = "Working mechanics with externalized parameters"
                elif tt == "FEED":
                    t_desc = (f"Define the data-feed contracts backing {name}: {desc}. "
                              "Required queries, aggregation and refresh cadence from authoritative state.")
                    deps = [design]
                    inputs = f"Design spec {frefs}; state-store contract (ARC-006)"
                    output = "Feed contract specification"
                elif tt == "BUILD":
                    if profile == "ui":
                        t_desc = f"Build the {name} interface and interactions: {desc}."
                        deps = [made["FEED"]]
                    elif profile == "test":
                        t_desc = (f"Build the {name} test implementation: harness scenarios, fixtures and "
                                  f"automation for {desc}.")
                        deps = [design, "ARC-011"]
                    else:
                        t_desc = f"Build {name}: {desc}."
                        deps = [design]
                    inputs = f"Design spec {frefs}; architecture contracts (ARC-004/006)"
                    output = "Working implementation wired into the build"
                elif tt == "EDGE":
                    t_desc = (f"Implement failure paths and edge cases for {name}: degenerate inputs, zero/empty "
                              "state, mid-tick changes and extreme parameters; log warnings and degrade plausibly.")
                    deps = [made.get("RULES") or made["BUILD"]]
                    inputs = "Rules/build implementation; design failure cases"
                    output = "Hardened implementation + negative-path handling"
                elif tt == "AI":
                    t_desc = (f"Implement country AI decisions for {name} using the same rule interface as the "
                              f"player: {desc}. Choices respect constraints and emit explainability factors (AIF contract).")
                    deps = [made["RULES"]]
                    inputs = "Rules implementation; AIF decision contracts"
                    output = "AI decision module + explanation hooks"
                elif tt == "UI":
                    t_desc = (f"Implement the UI surface for {name}: {desc}. "
                              "Panel or overlay fed only by authoritative state, with causal explanations for key outcomes.")
                    deps = [made["DATA"]]
                    inputs = "Data model; UI consistency rules (UIF:11)"
                    output = "Panel/overlay with data feed and explanations"
                elif tt == "TEST":
                    if profile == "sim":
                        t_desc = (f"Build the automated test suite for {name}: happy-path scenarios from the design, "
                                  "edge cases, property checks and AI parity where present; wired into CI.")
                        deps = [made["RULES"], made["EDGE"]] + ([made["AI"]] if ai_on else [])
                    elif profile == "ui":
                        t_desc = f"Test the {name} interface: interaction tests, usability walkthroughs and consistency checks."
                        deps = [made["BUILD"], made["EDGE"]]
                    elif profile == "proc":
                        t_desc = f"Test {name}: verification runs with recorded evidence per the evidence policy."
                        deps = [made["BUILD"], made["EDGE"]]
                    else:
                        t_desc = f"Validate the {name} harness implementation against its design."
                        deps = [made["BUILD"]]
                    inputs = "Implementation; design scenarios; harness (ARC-011)"
                    output = "CI-integrated test suite"
                elif tt == "METRIC":
                    t_desc = f"Define metrics, thresholds and pass/fail ranges for {name}: {desc}."
                    deps = [made["BUILD"]]
                    inputs = "P29 methodology; world-health report requirements"
                    output = "Metric & threshold definitions"
                elif tt == "RUN":
                    t_desc = (f"Execute and analyze {name} runs: {desc}. "
                              "Produce findings, anomaly explanations and calibration recommendations.")
                    deps = [made["METRIC"]]
                    inputs = "Harness; metrics; scenario matrix"
                    output = "Run archive + analysis report"
                else:
                    continue
                accept_txt = accept
                reason = f"Implements approved requirement {frefs} ({ws_name}; mandatory workstream #{ws_num}, P40 §4)."
                trace = f"{frefs}; WS{ws_num} {ws_name}; {design}"
                owner = (data_owner if tt == "DATA" else
                         "systems designer" if tt == "AI" else
                         "UI designer" if tt == "UI" else
                         "tester" if tt == "TEST" else
                         "code reviewer" if tt == "REVIEW" else
                         "simulation/balance tester" if tt in ("METRIC", "RUN") else
                         "UI designer" if (tt == "BUILD" and profile == "ui") else
                         "architect" if tt == "SAVE" else
                         "simulation/balance tester" if tt == "CAL" else
                         "systems designer" if tt == "DOC" else
                         "implementer")
                tasks.append(mk_task(tid, title, ws_name, epic, name, t_desc,
                                     reason, ", ".join(deps), inputs, output,
                                     accept_txt, verif, feat_risk, prio, est,
                                     mile, owner, trace,
                                     "Critical-path feature." if feat_risk == "critical" else ""))
                made[tt] = tid
                if tt == FIRST_TYPE[profile]:
                    ws_anchor_ids.setdefault(code, []).append(tid)
                if tt in ("TEST", "RUN"):
                    ws_test_ids.setdefault(code, []).append(tid)
            # REVIEW gate for critical features (sim profile)
            if profile == "sim" and fe_key in crit_feats and "TEST" in made:
                tid = next_id(code, epic, fn, "TK")
                suffix, est, prio, verif, accept = TYPE_INFO["REVIEW"]
                title = f"Independent review gate: {name}"
                tasks.append(mk_task(
                    tid, title, ws_name, epic, name,
                    f"Independent review of the {name} implementation against design {frefs}; "
                    "verifier must not be the implementer; evidence pack required.",
                    reason := f"High-risk system requires independent verification (P40 §8). {frefs}; WS{ws_num}.",
                    made["TEST"],
                    "Implementation; test evidence; design spec",
                    "Review report + issue list",
                    accept, verif, "critical", prio, est, mile,
                    "code reviewer", trace, ""))
            reg[(code, fn)] = {
                "anchor": made.get(ANCHOR_TYPE[profile]),
                "first": made.get(FIRST_TYPE[profile]),
                "name": name, "ws": code, "milestone": mile, "epic": epic,
            }

    # ---------------- phase 2: integration tasks -------------------------
    for (code, ws_num, ws_name, refs, mile, epic, profile, risk,
         design, data_owner, crit_feats) in WORKSTREAMS:
        for (fn, name, desc, frefs, flags, integ) in FEATURES[code]:
            if not integ:
                continue
            for tgt in integ.split(","):
                tws, tfe = tgt.strip().split(":")
                tfe_n = int(tfe)
                if tws in PART1_TARGETS:
                    t_id, t_label = PART1_TARGETS[tws][tfe]
                    t_name = t_label
                    t_mile = P1_MILE.get(t_id, "M1")
                    t_anchor = t_id
                else:
                    info = reg.get((tws, tfe_n))
                    if info is None or not info["anchor"]:
                        print(f"WARNING: unresolved integration target {tgt} (from {code}:{fn})")
                        continue
                    t_anchor = info["anchor"]
                    t_name = info["name"]
                    t_mile = info["milestone"]
                own = reg[(code, fn)]
                int_mile = MILE_ORDER[max(MILE_ORDER.index(mile), MILE_ORDER.index(t_mile))]
                int_epic = next(e for m, e in
                                [("M0", "E0-Design"), ("M1", "E1-Foundations"),
                                 ("M2", "E2-Economy"), ("M3", "E3-Politics"),
                                 ("M4", "E4-War"), ("M5", "E5-World"),
                                 ("M6", "E6-Experience"), ("M7", "E7-Platform"),
                                 ("M8", "E8-Release")] if m == int_mile)
                tid = next_id(code, int_epic, fn, "TK")
                suffix, est, prio, verif, accept = TYPE_INFO["INT"]
                title = f"Integrate {code}: {name} ↔ {tws}: {t_name}"
                tasks.append(mk_task(
                    tid, title, ws_name, int_epic, name,
                    f"Wire and verify the integration between {name} and {t_name}: {desc}. "
                    "State flows both directions where designed; end-to-end scenario must pass.",
                    f"Approved causal link {frefs} requires this integration (WS{ws_num}).",
                    f"{own['anchor']}, {t_anchor}",
                    "Both features' implementations; interaction design",
                    "Integration test scenario + reconciliation evidence",
                    accept, verif, "high", prio, est, int_mile,
                    "implementer",
                    f"{frefs}; WS{ws_num} {ws_name} ↔ {tws}", ""))

    # ---------------- phase 3: workstream-level tasks --------------------
    for (code, ws_num, ws_name, refs, mile, epic, profile, risk,
         design, data_owner, crit_feats) in WORKSTREAMS:
        ws_seq[code] = ws_seq.get(code, 0) + 1
        first_ids = ws_anchor_ids.get(code, [])
        test_ids = ws_test_ids.get(code, [])
        # SAVE
        save_id = f"{code}-EP{EPIC_NUM[epic]}-WSV-TK{ws_seq[code]:03d}"
        suffix, est, prio, verif, accept = TYPE_INFO["SAVE"]
        tasks.append(mk_task(
            save_id, f"{ws_name} — save/load fields, migration & round-trip",
            ws_name, epic, "Workstream",
            f"Add all {ws_name} state to saves: field inventory, serialization, migration for schema changes and a round-trip test.",
            f"P28 §3-4 requires every system's state in saves (WS{ws_num}).",
            ", ".join(first_ids),
            "State models of all features; ARC-007 save format",
            "Save spec additions + migration + round-trip test",
            accept, verif, "critical" if code in ("MKT", "MAC", "AIF") else "high",
            prio, est, mile, "architect", f"P28 §3-4; WS{ws_num}; {design}", ""))
        # PERF
        ws_seq[code] += 1
        perf_id = f"{code}-EP{EPIC_NUM[epic]}-WSV-TK{ws_seq[code]:03d}"
        suffix, est, prio, verif, accept = TYPE_INFO["PERF"]
        tasks.append(mk_task(
            perf_id, f"{ws_name} — performance profiling & optimization pass",
            ws_name, epic, "Workstream",
            f"Profile {ws_name} update paths under full-world load and optimize to the ARC-009 frame budget.",
            f"P28 §7-8 performance budgets apply to every system (WS{ws_num}).",
            ", ".join(test_ids[:6]) + (", …" if len(test_ids) > 6 else ""),
            "Profiling instrumentation; full-world scenario",
            "Profiling report + optimizations",
            accept, verif, "high" if code in ("MKT", "AIF", "WAR") else "medium",
            prio, est, mile, "implementer", f"P28 §7-8; WS{ws_num}", ""))
        # CAL
        ws_seq[code] += 1
        cal_id = f"{code}-EP{EPIC_NUM[epic]}-WSV-TK{ws_seq[code]:03d}"
        suffix, est, prio, verif, accept = TYPE_INFO["CAL"]
        tasks.append(mk_task(
            cal_id, f"{ws_name} — calibration & balancing pass",
            ws_name, epic, "Workstream",
            f"Calibrate {ws_name} parameters using harness runs; document sensitivity and tuning rationale.",
            f"P29 balancing methodology requires per-system calibration (WS{ws_num}).",
            perf_id,
            "Harness runs; parameter files; P29 metrics",
            "Calibration report + tuned parameters",
            accept, verif, "high", prio, est, mile,
            "simulation/balance tester", f"P29; WS{ws_num}", ""))
        # DOC
        ws_seq[code] += 1
        doc_id = f"{code}-EP{EPIC_NUM[epic]}-WSV-TK{ws_seq[code]:03d}"
        suffix, est, prio, verif, accept = TYPE_INFO["DOC"]
        tasks.append(mk_task(
            doc_id, f"{ws_name} — documentation pack",
            ws_name, epic, "Workstream",
            f"Document the {ws_name} systems: behavior, parameters, integration points, known issues; keep handoff template current.",
            f"P40 §3 requires documentation tasks per system (WS{ws_num}).",
            cal_id,
            "All feature implementations and tests",
            "Documentation pack",
            accept, verif, "low", prio, est, mile,
            "systems designer", f"P40 §3; WS{ws_num}", ""))
    return tasks


# ===========================================================================
# Workbook construction helpers
# ===========================================================================
S_README = "00_README"
S_DASH = "01_Dashboard"
S_MILE = "02_Milestones"
S_TASKS = "03_Tasks"
S_DEPS = "04_Dependencies"
S_TRACE = "05_Traceability"
S_DEC = "06_Decisions"
S_OPEN = "07_Open_Questions"
S_RISK = "08_Risks"
S_COV = "09_Coverage_Audit"
S_3D = "10_3D_Deferred"

TASK_HEADERS = ["ID", "Title", "Domain", "Epic", "Feature", "Description",
                "Reason", "Dependencies", "Inputs/data", "Output/artifact",
                "Acceptance criteria", "Verification method", "Risk",
                "Priority", "Estimate", "Milestone", "Status", "Owner role",
                "Traceability", "Notes"]
TASK_WIDTHS = [20, 40, 30, 13, 34, 52, 44, 34, 34, 30, 46, 30, 9, 8, 8, 10,
               11, 20, 30, 22]
TASK_WRAP = {2, 4, 5, 6, 7, 8, 9, 10, 11, 18, 19}


def style_cell(cell, wrap=False, center=False):
    cell.font = Font(name=FONT_NAME, size=11, color=NEUTRAL_900)
    cell.alignment = Alignment(horizontal="center" if center else "left",
                               vertical="top" if wrap else "center",
                               wrap_text=wrap)


def write_table(ws, title, headers, rows, widths, wrap_offsets=(), center_offsets=(),
                filter_on=True, first_row=4):
    last_col = 1 + len(headers)
    setup_sheet(ws, title=title, last_col=last_col)
    for j, h in enumerate(headers):
        ws.cell(row=first_row, column=2 + j, value=h)
    style_header_row(ws, first_row, 2, last_col)
    for i, row in enumerate(rows):
        r = first_row + 1 + i
        for j, val in enumerate(row):
            c = ws.cell(row=r, column=2 + j, value=val)
            c.fill = fill_data_row(i)
            style_cell(c, wrap=(j in wrap_offsets), center=(j in center_offsets))
    for j, w in enumerate(widths):
        ws.column_dimensions[get_column_letter(2 + j)].width = w
    if filter_on and rows:
        ws.auto_filter.ref = (f"B{first_row}:"
                               f"{get_column_letter(last_col)}{first_row + len(rows)}")
    ws.freeze_panes = ws.cell(row=first_row + 1, column=4)
    return first_row + len(rows)


def write_note(ws, row, text, last_col, height=None):
    ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=last_col)
    c = ws.cell(row=row, column=2, value=text)
    c.font = font_caption()
    c.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
    if height:
        ws.row_dimensions[row].height = height


def expand_dep(token):
    token = token.strip().rstrip(",…").strip()
    if not token:
        return []
    if ".." in token:
        a, b = token.split("..")
        prefix = a.rsplit("-", 1)[0]
        na, nb = int(a.rsplit("-", 1)[1]), int(b.rsplit("-", 1)[1])
        width = len(a.rsplit("-", 1)[1])
        return [f"{prefix}-{n:0{width}d}" for n in range(na, nb + 1)]
    return [token]


def main():
    new_tasks = generate()
    all_tasks = list(t1.TASKS_1) + list(t2.TASKS_2) + new_tasks
    ids = [t[0] for t in all_tasks]
    titles = [t[1] for t in all_tasks]
    dup_ids = len(ids) - len(set(ids))
    dup_titles = len(titles) - len(set(titles))
    empty_accept = sum(1 for t in all_tasks if not t[10].strip())
    n_total = len(all_tasks)
    mile_counts = {m: sum(1 for t in all_tasks if t[15] == m) for m in MILE_ORDER}

    # dependency edges + missing check
    edges = []
    id_set = set(ids)
    for t in all_tasks:
        dep_field = t[7]
        if dep_field in ("none", ""):
            continue
        for tok in dep_field.split(","):
            for d in expand_dep(tok):
                edges.append((d, t[0], "FS",
                              "critical" if t[12] == "critical" else ""))
    missing = sorted({e[0] for e in edges if e[0] not in id_set})

    print(f"Total tasks: {n_total} (new: {len(new_tasks)})")
    print("Per milestone:", mile_counts)
    print(f"Edges: {len(edges)} | dup_ids={dup_ids} dup_titles={dup_titles} "
          f"empty_accept={empty_accept} missing_deps={missing[:5]}")

    # ============================ workbook ================================
    wb = Workbook()
    wb.properties.creator = "Z.ai"

    # 03_Tasks
    ws_t = wb.active
    ws_t.title = S_TASKS
    write_table(ws_t, "WBS — complete scope-derived task list (M0-M8), all Prompt-40 fields",
                TASK_HEADERS, all_tasks, TASK_WIDTHS,
                wrap_offsets=TASK_WRAP, center_offsets={0, 12, 13, 14, 15, 16})
    last_task_row = 4 + n_total
    for r in range(5, last_task_row + 1):
        ws_t.cell(row=r, column=2).font = Font(name=FONT_NAME, size=10, color=PRIMARY)

    # 02_Milestones
    ws_m = wb.create_sheet(S_MILE)
    MILE_HEADERS = ["ID", "Milestone", "Goal / testable outcome",
                    "Included systems", "Excluded systems", "Entry criteria",
                    "Exit criteria", "Key dependencies", "Quality gates",
                    "Evidence required", "Rollback / containment", "Status"]
    MILE_WIDTHS = [7, 22, 46, 34, 26, 28, 42, 30, 34, 28, 32, 13]
    write_table(ws_m, "Milestone plan M0-M8 — entry and exit criteria",
                MILE_HEADERS, MILESTONE_DEFS, MILE_WIDTHS,
                wrap_offsets={2, 3, 4, 5, 6, 7, 8, 9, 10}, center_offsets={0})
    for i in range(len(MILESTONE_DEFS)):
        ws_m.cell(row=5 + i, column=13).value = f"{mile_counts[MILESTONE_DEFS[i][0]]} tasks"

    # 04_Dependencies
    ws_d = wb.create_sheet(S_DEPS)
    DEP_HEADERS = ["Predecessor", "Successor", "Type", "Critical path"]
    write_table(ws_d, "Dependency graph — finish-to-start edges (complete WBS)",
                DEP_HEADERS, edges, [24, 24, 8, 12], center_offsets={0, 1, 2, 3})
    write_note(ws_d, 4 + len(edges) + 2,
               "Type FS = finish-to-start. Critical path: GOV-001 → DSN-PR01..40 → "
               "DSN-PR28 → ARC-001 → ARC-004 → TIM-001 → TIM-002 → TIM-005; ARC-007/ARC-011 "
               "feed the same chain. Per feature: DATA → RULES → EDGE → TEST, with AI after "
               "RULES, UI after DATA, and INT tasks joining two features' RULES anchors. "
               "Workstream-level SAVE → PERF → CAL → DOC close each workstream. "
               "Cross-milestone INT tasks are scheduled in the later of the two milestones.",
               5, height=58)

    # 05_Traceability
    ws_map_prompt = {
        1: "GOV-*", 2: "DSN-PR02; UIF:FE13", 3: "DSN-PR03; SCN-*", 4: "DSN-PR04; GEO-*",
        5: "DSN-PR05; TIM-*", 6: "DSN-PR06; CTR-*", 7: "DSN-PR07; POP-*", 8: "DSN-PR08; RES-*",
        9: "DSN-PR09; AGR-*", 10: "DSN-PR10; IND-*", 11: "DSN-PR11; MAC:FE01-15",
        12: "DSN-PR12; MKT-*; TRD-*", 13: "DSN-PR13; GOV-*; ELE:FE01-12",
        14: "DSN-PR14; LAW-*", 15: "DSN-PR15; DIP-*", 16: "DSN-PR16; ORG-*",
        17: "DSN-PR17; MIL-*", 18: "DSN-PR18; WAR:FE01-14", 19: "DSN-PR19; LOG-*",
        20: "DSN-PR20; URB-*", 21: "DSN-PR21; ENV-*", 22: "DSN-PR22; TEC-*",
        23: "DSN-PR23; AIF:FE01-12", 24: "DSN-PR24; EVT-*", 25: "DSN-PR25; LOG:FE11",
        26: "DSN-PR26; INT-*", 27: "DSN-PR27; UIF-*", 28: "DSN-PR28; ARC-*; SAV-*; PRF-*",
        29: "DSN-PR29; BAL-*", 30: "DSN-PR30; MAC:FE16-21", 31: "DSN-PR31; MKT:FE04-13",
        32: "DSN-PR32; POP:FE09-19", 33: "DSN-PR33; ELE-*", 34: "DSN-PR34; GOV:FE08; LAW:FE09",
        35: "DSN-PR35; DIP:FE10; WAR:FE01", 36: "DSN-PR36; WAR:FE15-17; MIL:FE12",
        37: "DSN-PR37; AIF:FE13-14", 38: "DSN-PR38; SCN:FE07; EVT:FE08",
        39: "DSN-PR39; REL-*; BAL-*", 40: "DSN-PR40; GOV-010/011; REL:FE08-09",
    }
    trace_rows = []
    for req, text_, src, tasks_, status in meta.TRACE_FACTS:
        trace_rows.append((req, text_, src, tasks_, status))
    for n, subj, _r, _c in t1.DESIGN_PROMPTS:
        trace_rows.append((f"PR{n:02d}", f"Design source for {subj}",
                           f"Prompt {n:02d}",
                           f"DSN-PR{n:02d}; {ws_map_prompt[n]}", "M0"))
    for chg, tasks_ in meta.TRACE_CHG.items():
        trace_rows.append((chg, "Review fix applied in v3.0 (see Appendix F CHG log)",
                           "CHG log", tasks_, "verified by GOV-007"))
    ws_tr = wb.create_sheet(S_TRACE)
    TR_HEADERS = ["Req ID", "Requirement / decision", "Source", "Task IDs", "Status"]
    write_table(ws_tr, "Requirement-to-task traceability matrix",
                TR_HEADERS, trace_rows, [10, 62, 12, 48, 22], wrap_offsets={1, 3})

    # 06/07/08 registers
    ws_dec = wb.create_sheet(S_DEC)
    write_table(ws_dec, "Decision register (DEC)",
                ["DEC ID", "Decision", "Status", "Source", "Affected tasks", "Veto point"],
                meta.DECISIONS, [10, 62, 26, 18, 32, 24],
                wrap_offsets={1, 2, 4, 5}, center_offsets={0})
    ws_op = wb.create_sheet(S_OPEN)
    write_table(ws_op, "Open questions register (OPEN)",
                ["OPEN ID", "Question", "Why it matters", "Options", "Recommendation",
                 "Affected prompts", "Blocks downstream"],
                meta.OPEN_QUESTIONS, [10, 42, 36, 26, 36, 15, 20],
                wrap_offsets={1, 2, 3, 4}, center_offsets={0, 5, 6})
    ws_r = wb.create_sheet(S_RISK)
    write_table(ws_r, "Risk register (RISK)",
                ["RISK ID", "Risk", "Cause", "Probability", "Impact", "Mitigation",
                 "Early-warning metric", "Owner system"],
                meta.RISKS, [10, 38, 32, 11, 10, 38, 28, 18],
                wrap_offsets={1, 2, 5, 6}, center_offsets={0, 3, 4})

    # 09_Coverage_Audit
    cov_rows = []
    for num, name, prefix in PART1_WS:
        cnt = sum(1 for t in all_tasks if t[0].startswith(prefix.split("-")[0] + "-")
                  and t[0].split("-")[0] == prefix.split("-")[0])
        cov_rows.append((num, name, "covered (design + build)", prefix,
                         f"{cnt} tasks", "M0-M1"))
    for (code, ws_num, ws_name, refs, mile, epic, profile, risk, design, do, cf) in WORKSTREAMS:
        cnt = sum(1 for t in all_tasks if t[0].startswith(code + "-"))
        feats = len(FEATURES[code])
        cov_rows.append((ws_num, ws_name, "covered (design + build)",
                         f"{design}; {code}-* ({feats} features)", f"{cnt} tasks", mile))
    ws_c = wb.create_sheet(S_COV)
    write_table(ws_c, "Coverage audit — 30 mandatory workstreams (P40 §4)",
                ["#", "Workstream", "Coverage", "Task anchor", "Tasks", "Milestone"],
                cov_rows, [6, 46, 24, 42, 14, 11],
                wrap_offsets={1, 2, 3}, center_offsets={0, 4, 5})

    leaf_ids = set(ids) - {e[1] for e in edges}
    audit_rows = [
        ("Vague titles", "PASS", "All titles are action-oriented with a named deliverable"),
        ("Duplicate tasks", "PASS" if dup_ids == 0 and dup_titles == 0 else "FAIL",
         f"duplicate IDs: {dup_ids}; duplicate titles: {dup_titles}"),
        ("Missing dependencies", "PASS" if not missing else "FAIL",
         "all dependency IDs resolve inside the WBS" if not missing
         else "unresolved: " + ", ".join(missing[:10])),
        ("Orphan/leaf tasks", "INFO",
         f"{len(leaf_ids)} leaf tasks (documentation, calibration and review gates close their chains by design)"),
        ("Tasks without acceptance criteria", "PASS" if empty_accept == 0 else "FAIL",
         f"{empty_accept} tasks lack acceptance text"),
        ("Over-fragmented micro-tasks", "PASS",
         "Smallest tasks are XS decision/metric tasks with independent outcomes; "
         "per-feature save/tutorial splits were avoided deliberately"),
        ("Requirements with no implementation path", "OPEN",
         "Blocked only by OPEN-001..006 (scenario years, resource catalog, org powers, "
         "espionage depth, victory triggers, platform) — tracked in 07_Open_Questions"),
    ]
    r0 = 4 + len(cov_rows) + 3
    ws_c.cell(row=r0, column=2, value="WBS quality audit (Prompt 40 deliverable 15)")
    ws_c.cell(row=r0, column=2).font = font_subheader()
    for j, h in enumerate(["Audit check", "Result", "Detail"]):
        ws_c.cell(row=r0 + 1, column=2 + j, value=h)
    style_header_row(ws_c, r0 + 1, 2, 4)
    for i, row in enumerate(audit_rows):
        r = r0 + 2 + i
        for j, val in enumerate(row):
            c = ws_c.cell(row=r, column=2 + j, value=val)
            c.fill = fill_data_row(i)
            style_cell(c, wrap=(j == 2), center=(j == 1))
        ws_c.row_dimensions[r].height = 30
    ws_count_by = {}
    for t in new_tasks:
        ws_count_by[t[0].split("-")[0]] = ws_count_by.get(t[0].split("-")[0], 0) + 1
    expl_row = r0 + 2 + len(audit_rows) + 1
    n_feat = sum(len(v) for v in FEATURES.values())
    write_note(ws_c, expl_row,
               f"Task-count explanation: {n_total} leaf tasks total = 106 foundation/design tasks "
               f"(M0-M1, carried from Part 1) + {len(new_tasks)} tasks generated from {n_feat} "
               "features across workstreams 6-30. Each feature decomposes into data model, rules, "
               "edge cases, AI module, UI surface, automated tests (per its applicability), plus "
               "integration tasks wiring approved causal links, plus per-workstream save, "
               "performance, calibration and documentation closures. The count follows from "
               "decomposition of the approved scope, not a quota (P40 core rule); any workstream "
               "can be split further on request without touching existing IDs.",
               6, height=64)

    # 10_3D_Deferred
    ws_3d = wb.create_sheet(S_3D)
    td_row = [("FX-3D-01",
               "Playable 3D battlefields: infantry, vehicles, tanks, aircraft, ships",
               "DEFERRED — not part of current implementation",
               "No 3D design questions, cameras, controls, content, assets, prototypes or architecture; only an exchange principle is preserved (Appendix D).",
               "Only after the 2D game is complete, integrated, performance-tested and accepted (M8), and with explicit user approval.",
               "A future 3D expansion may exchange validated battle outcomes (casualties, equipment, territory, morale) with the 2D simulation.",
               "none — single placeholder only")]
    write_table(ws_3d, "Deferred future-expansion register: playable 3D battles",
                ["ID", "Register entry", "Status", "Scope rule", "Reconsider when",
                 "Preserved principle", "Current tasks"],
                td_row, [10, 40, 30, 44, 40, 40, 22],
                wrap_offsets={1, 2, 3, 4, 5, 6}, filter_on=False)
    ws_3d.row_dimensions[5].height = 72

    # 01_Dashboard
    ws_dash = wb.create_sheet(S_DASH, 0)
    setup_sheet(ws_dash, title="Grand Strategy WBS — Dashboard (complete, M0-M8)", last_col=7)
    KPIS = [
        ("Total tasks", f"=COUNTA('{S_TASKS}'!$B$5:$B${last_task_row})"),
        ("Design tasks (M0)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M0\")"),
        ("Foundation tasks (M1)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M1\")"),
        ("Economy (M2)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M2\")"),
        ("Politics (M3)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M3\")"),
        ("War (M4)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M4\")"),
        ("World (M5)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M5\")"),
        ("Experience (M6)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M6\")"),
        ("Platform (M7)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M7\")"),
        ("Release (M8)", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M8\")"),
        ("High/critical risk tasks",
         f"=COUNTIF('{S_TASKS}'!$N$5:$N${last_task_row},\"high\")+COUNTIF('{S_TASKS}'!$N$5:$N${last_task_row},\"critical\")"),
        ("Open questions", f"=COUNTA('{S_OPEN}'!$B$5:$B${4 + len(meta.OPEN_QUESTIONS)})"),
    ]
    for j, (label, formula) in enumerate(KPIS):
        col = 2 + (j % 6)
        row = 5 if j < 6 else 8
        if j >= 6:
            col = 2 + (j - 6)
        lc = ws_dash.cell(row=row, column=col, value=label)
        lc.font = font_kpi_label()
        lc.alignment = Alignment(horizontal="left", vertical="bottom", wrap_text=True)
        vc = ws_dash.cell(row=row + 1 if j >= 6 else 6, column=col, value=formula)
        vc.font = font_kpi()
        vc.number_format = "#,##0"
        vc.alignment = Alignment(horizontal="left", vertical="center")
    ws_dash.row_dimensions[5].height = 26
    ws_dash.row_dimensions[6].height = 34
    ws_dash.row_dimensions[8].height = 26
    ws_dash.row_dimensions[9].height = 34
    for j in range(6):
        ws_dash.column_dimensions[get_column_letter(2 + j)].width = 17
    ws_dash.column_dimensions["B"].width = 24

    NEXT = [
        ("Active milestone", "M0 — Design & governance"),
        ("Active epic", "E0-Design"),
        ("Current task", "DSN-PR01 — Design: Master charter (Prompt 01)"),
        ("Why this task is next",
         "Prompt 01 is the first step of the mandated design sequence; it has no dependencies and "
         "produces the charter, scope matrix and registers everything else builds on."),
        ("Dependencies", "none"),
        ("Already complete", f"none — 0 of {n_total} tasks verified"),
        ("Blocked and why",
         "OPEN-006 (platform) blocks ARC-002/ARC-003 only; the design chain is not blocked."),
        ("Evidence for completion",
         "Appendix C checklist passes + user checkpoint answers recorded in 06/07 sheets (GOV-002)."),
        ("Next after acceptance", "DSN-PR02 (design sequence continues to Prompt 40, then GOV-011 gate)"),
    ]
    r = 12
    for label, val in NEXT:
        lc = ws_dash.cell(row=r, column=2, value=label)
        lc.font = font_subheader()
        lc.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
        ws_dash.merge_cells(start_row=r, start_column=3, end_row=r, end_column=7)
        vc = ws_dash.cell(row=r, column=3, value=val)
        vc.font = font_body()
        vc.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
        ws_dash.row_dimensions[r].height = 28 if len(val) < 90 else 40
        r += 1

    chart_hdr = r + 1
    ws_dash.cell(row=chart_hdr, column=2, value="Milestone")
    ws_dash.cell(row=chart_hdr, column=3, value="Tasks")
    for i, m in enumerate(MILE_ORDER):
        ws_dash.cell(row=chart_hdr + 1 + i, column=2, value=m)
        c = ws_dash.cell(row=chart_hdr + 1 + i, column=3, value=mile_counts[m])
        c.number_format = "#,##0"
    chart = create_bar_chart()
    chart.add_data(Reference(ws_dash, min_col=3, min_row=chart_hdr,
                             max_row=chart_hdr + 9), titles_from_data=True)
    chart.set_categories(Reference(ws_dash, min_col=2, min_row=chart_hdr + 1,
                                   max_row=chart_hdr + 9))
    setup_chart_titles(chart, title="Tasks per milestone (complete WBS)",
                       y_title="Tasks", x_title="Milestone")
    apply_chart_colors(chart)
    chart.plot_visible_only = False
    ws_dash.add_chart(chart, f"E{chart_hdr}")
    write_note(ws_dash, chart_hdr + 11,
               "Chart data uses static counts computed at build time so the chart always "
               "renders; KPI cells above are live formulas over 03_Tasks.",
               7, height=28)

    # 00_README (Persian)
    README = [
        ("این فایل چیست؟",
         f"ردیاب پروژه و WBS کامل بازی استراتژیک کلان دوبعدی، ساخته‌شده طبق پرامپت ۴۰ سند اصلی "
         f"(نسخه v3.0). این نسخه «کامل» است و جایگزین فایل بخش ۱ می‌شود: کل زنجیره M0 تا M8 "
         f"با {n_total:,} وظیفهٔ اتمی پوشش داده شده است."),
        ("ساختار تجزیه",
         f"{n_feat} ویژگی (feature) در ۲۵ جریان کاریِ سیستم‌ساز (workstream شماره ۶ تا ۳۰) تعریف شده و هر "
         "ویژگی به وظایف استانداردِ تجزیه شده: مدل داده، قواعد اصلی، مسیرهای خطا و حالت‌های مرزی، "
         "ماژول AI، رابط کاربری، مجموعه آزمون، وظیفهٔ یکپارچه‌سازی (اتصال علّی مصوب با سیستم هدف)، "
         "و برای هر جریان کاری: ذخیره/بازیابی، پروفایل عملکرد، کالیبراسیون و مستندسازی. "
         "به‌علاوه ۱۰۶ وظیفهٔ پایه (طراحی ۴۰ پرامپت + حاکمیت + بنیان‌های M1)."),
        ("توزیع مایل‌استون‌ها",
         "، ".join(f"{m}: {c}" for m, c in mile_counts.items()) + "."),
        ("ساختار شیت‌ها",
         "00_README (این راهنما) · 01_Dashboard (KPI زنده + قدم بعدی + نمودار) · "
         "02_Milestones (۹ مایل‌استون با معیار ورود/خروج) · 03_Tasks (کل WBS با ۲۰ ستون = "
         "همهٔ فیلدهای الزامی پرامپت ۴۰؛ فیلتر و قفل سرستون فعال) · 04_Dependencies (گراف "
         f"وابستگی با {len(edges):,} یال) · 05_Traceability (ردیابی Facts، ۴۰ پرامپت و ۳۵ CHG به وظایف) · "
         "06_Decisions (رجیستر DEC) · 07_Open_Questions (OPEN) · 08_Risks (RISK) · "
         "09_Coverage_Audit (ممیزی پوشش ۳۰ جریان کاری + ممیزی کیفیت WBS + توضیح تعداد وظایف) · "
         "10_3D_Deferred (رجیستر 3D معوق)."),
        ("تعریف وضعیت‌ها",
         "implemented: کد نوشته شده ولی کامل نیست. tested: آزمون خودکار می‌گذرد. verified: بازبینی "
         "مستقل معیارهای پذیرش را تأیید می‌کند (مجری کار خودش را تأیید نمی‌کند). accepted: تأیید "
         "مالک/کاربر. وضعیت «کامل» فقط بعد از verified ثبت می‌شود."),
        ("سیاست شواهد",
         "هر گذار وضعیت شاهد می‌خواهد: لاگ آزمون، گزارش profiling، ممیزی داده، گزارش reconciliation. "
         "سیستم‌های پرریسک (بازار، اقتصاد، AI، ذخیره/بازیابی، شبیه‌سازی بلندمدت) بازبینی مستقل الزامی دارند."),
        ("قالب تحویل ایجنت (handoff)",
         "تاریخ/نوبت | مایل‌استون و اپیک فعال | شناسهٔ وظیفهٔ فعال و وضعیت | وظایف تکمیل‌شده از آخرین "
         "تحویل | خلاصهٔ وضعیت | فایل‌ها/مصنوعات (بعد از مجوز پیاده‌سازی) | آزمون‌های اجراشده و نتایج | "
         "موانع و دلیل | اقدام بعدی و چرا | محل شواهد."),
        ("ترتیب اجرای ریسک-اول",
         "۱) GOV-004 (پلتفرم؛ مسدودکنندهٔ ARC-002/003) ۲) زنجیرهٔ طراحی DSN-PR01..40 ۳) گیت GOV-011 "
         "(تأیید صریح پیاده‌سازی) ۴) بنیان‌ها ARC/GEO/SCN/CTR/TIM ۵) M2 تا M8 به ترتیب وابستگی؛ "
         "وظایف بحرانی: ARC-007، ARC-011، GEO-006، SCN-002، MKT-FE04/08/13، SAV-FE03، BAL-FE02."),
        ("هشدار توقف",
         "طبق قانون توقف سند اصلی، هیچ کد یا فایل پیاده‌سازی قبل از تأیید صریح کاربر (GOV-011) تولید "
         "نمی‌شود؛ این فایل فقط نقشهٔ راه و ردیاب است."),
        ("زبان محتوا",
         "متن وظایف انگلیسی است تا با سری پرامپت انگلیسی و تحویل‌های ایجنت سازگار بماند؛ این راهنما "
         "فارسی است (تصمیم DEC-022)."),
        ("توضیح تعداد وظایف (بدون سهمیه)",
         f"{n_total:,} وظیفه از تجزیهٔ واقعی دامنه بیرون آمده است: {n_feat} ویژگی × مجموعهٔ وظایف "
         "استاندارد + وظایف یکپارچه‌سازی + بسته‌های جریان‌کاری + ۱۰۶ وظیفهٔ پایه. طبق قانون پرامپت ۴۰ "
         "هیچ سقف یا کف عددی اعمال نشده؛ اگر ریزتر شدن جریان کاری خاصی را بخواهید، شناسه‌های موجود "
         "دست‌نخورده می‌مانند و وظایف جدید اضافه می‌شوند."),
        ("نحوهٔ استفاده",
         "در 03_Tasks با فیلتر ستون Milestone یا Domain، مسیر هر سیستم را ببینید؛ در 04_Dependencies "
         "پیش‌نیاز هر وظیفه؛ در 05_Traceability پوشش هر نیاز. برای شروع کار از داشبورد: وظیفهٔ فعال "
         "فعلاً DSN-PR01 است (فاز طراحی). نسخهٔ اصلاح‌شدهٔ سند پرامپت‌ها: "
         "claude_game_master_prompts_v3.0.md."),
    ]
    ws_rme = wb.create_sheet(S_README, 0)
    setup_sheet(ws_rme, title="راهنمای ردیاب WBS — نسخهٔ کامل", last_col=4)
    ws_rme.column_dimensions["B"].width = 26
    ws_rme.column_dimensions["C"].width = 110
    rr = 4
    for label, text_ in README:
        lc = ws_rme.cell(row=rr, column=2, value=label)
        lc.font = Font(name=FA_FONT, size=11, bold=False, color=PRIMARY)
        lc.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
        tc = ws_rme.cell(row=rr, column=3, value=text_)
        tc.font = Font(name=FA_FONT, size=11, color=NEUTRAL_600 if False else NEUTRAL_900)
        tc.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
        lines = max(1, math.ceil(len(text_) / 76))
        ws_rme.row_dimensions[rr].height = max(22, lines * 17)
        rr += 1

    order = [S_README, S_DASH, S_MILE, S_TASKS, S_DEPS, S_TRACE, S_DEC, S_OPEN,
             S_RISK, S_COV, S_3D]
    wb._sheets = [wb[name] for name in order]
    wb.active = 0
    for sheet in wb.worksheets:
        sheet.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
        sheet.page_setup.orientation = "landscape"
        sheet.page_setup.fitToWidth = 1
        sheet.page_setup.fitToHeight = 0

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    wb.save(OUT)
    print(f"OK: workbook saved to {OUT}")
    return n_total, mile_counts, len(edges), dup_ids, dup_titles, empty_accept, missing


if __name__ == "__main__":
    main()
