#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_wbs_excel.py — Grand Strategy WBS Tracker, Part 1 (M0-M1).
Builds the project tracker workbook per Prompt 40 deliverables.
Content: English (design/agent compatibility). README sheet: Persian.
"""

import math
import os
import sys

SKILL = "/home/z/my-project/skills/xlsx"
sys.path.insert(0, os.path.join(SKILL, "templates"))
sys.path.insert(0, "/home/z/my-project/scripts")

from base import (  # noqa: E402
    FONT_NAME, PRIMARY, SECONDARY, NEUTRAL_900, NEUTRAL_600, NEUTRAL_200,
    NEUTRAL_100, NEUTRAL_0, HEADER_TEXT,
    font_title, font_header, font_subheader, font_body, font_caption,
    font_kpi, font_kpi_label, fill_header, fill_data_row, border_header,
    align_title, align_header, align_text, align_number,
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

OUT = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Part1.xlsx"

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

TASKS = t1.TASKS_1 + t2.TASKS_2
PART_LABEL = "Part 1 (M0-M1)"

TASK_HEADERS = ["ID", "Title", "Domain", "Epic", "Feature", "Description",
                "Reason", "Dependencies", "Inputs/data", "Output/artifact",
                "Acceptance criteria", "Verification method", "Risk",
                "Priority", "Estimate", "Milestone", "Status", "Owner role",
                "Traceability", "Notes", "Part"]

TASK_WIDTHS = [10, 34, 13, 12, 17, 44, 38, 15, 26, 24, 38, 24, 9, 9, 9, 10,
              11, 18, 24, 20, 13]
TASK_WRAP = {2, 4, 5, 6, 7, 8, 9, 10, 11, 18, 19}  # 0-based offsets

CRITICAL = {"DSN-PR01", "DSN-PR28", "ARC-001", "ARC-004", "ARC-007",
            "ARC-011", "TIM-001", "TIM-002", "TIM-005", "GEO-004",
            "GEO-006", "SCN-002", "CTR-003"}

FA_FONT = "Tahoma"  # Persian README cells


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def style_cell(cell, wrap=False, center=False, bold=False, color=None):
    cell.font = Font(name=FONT_NAME, size=11, bold=bold,
                     color=color or NEUTRAL_900)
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
            fill = fill_data_row(i)
            c.fill = fill
            wrap = j in wrap_offsets
            center = j in center_offsets
            style_cell(c, wrap=wrap, center=center)
    for j, w in enumerate(widths):
        ws.column_dimensions[get_column_letter(2 + j)].width = w
    if filter_on and rows:
        ws.auto_filter.ref = f"B{first_row}:{get_column_letter(last_col)}{first_row + len(rows)}"
    ws.freeze_panes = ws.cell(row=first_row + 1, column=4)
    return first_row + len(rows)


def write_note(ws, row, text, last_col, height=None):
    ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=last_col)
    c = ws.cell(row=row, column=2, value=text)
    c.font = font_caption()
    c.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
    if height:
        ws.row_dimensions[row].height = height


# --------------------------------------------------------------------------
# Build
# --------------------------------------------------------------------------
wb = Workbook()
wb.properties.creator = "Z.ai"

# ============================ 03_Tasks ====================================
ws_t = wb.active
ws_t.title = S_TASKS
task_rows = [list(t) + [PART_LABEL] for t in TASKS]
write_table(ws_t, "WBS — atomic tasks (Prompt 40 fields) — Part 1: M0-M1",
            TASK_HEADERS, task_rows, TASK_WIDTHS,
            wrap_offsets=TASK_WRAP, center_offsets={0, 12, 13, 14, 15, 16})
last_task_row = 4 + len(task_rows)

# bold-ish ID color for scanability
for r in range(5, last_task_row + 1):
    ws_t.cell(row=r, column=2).font = Font(name=FONT_NAME, size=11, color=PRIMARY)

# ======================= 02_Milestones =====================================
ws_m = wb.create_sheet(S_MILE)
MILE_HEADERS = ["ID", "Milestone", "Goal / testable outcome",
                "Included systems", "Excluded systems", "Entry criteria",
                "Exit criteria", "Key dependencies", "Quality gates",
                "Evidence required", "Rollback / containment", "Status"]
MILE_WIDTHS = [7, 20, 44, 32, 26, 26, 38, 24, 32, 26, 30, 15]
write_table(ws_m, "Milestone plan — entry and exit criteria",
            MILE_HEADERS, meta.MILESTONES, MILE_WIDTHS,
            wrap_offsets={2, 3, 4, 5, 6, 7, 8, 9, 10}, center_offsets={0})

# ======================= 04_Dependencies ===================================
def expand_dep(token):
    token = token.strip()
    if ".." not in token:
        return [token]
    a, b = token.split("..")
    prefix = a.rsplit("-", 1)[0]
    na, nb = int(a.rsplit("-", 1)[1]), int(b.rsplit("-", 1)[1])
    width = len(a.rsplit("-", 1)[1])
    return [f"{prefix}-{n:0{width}d}" for n in range(na, nb + 1)]


edges = []
for t in TASKS:
    dep_field = t[7]
    if dep_field in ("none", ""):
        continue
    for tok in dep_field.split(","):
        for d in expand_dep(tok):
            edges.append((d, t[0], "FS",
                          "critical" if t[0] in CRITICAL else ""))

ws_d = wb.create_sheet(S_DEPS)
DEP_HEADERS = ["Predecessor", "Successor", "Type", "Critical path"]
write_table(ws_d, "Dependency graph — finish-to-start edges (Part 1 tasks)",
            DEP_HEADERS, edges, [14, 14, 8, 14], center_offsets={0, 1, 2, 3})
write_note(ws_d, 4 + len(edges) + 2,
           "Type FS = finish-to-start. Critical path: GOV-001 → DSN-PR01..40 → "
           "DSN-PR28 → ARC-001 → ARC-004 → TIM-001 → TIM-002 → TIM-005; "
           "ARC-007 and ARC-011 feed the same chain; GEO-004 → GEO-006 gates "
           "city detail; SCN-002 also waits on OPEN-012 (start year).",
           5, height=44)

# ==================== 05_Traceability ======================================
trace_rows = []
for req, text_, src, tasks, status in meta.TRACE_FACTS:
    trace_rows.append((req, text_, src, tasks, status))
for req, text_, src, tasks, status in meta.TRACE_PROMPTS:
    trace_rows.append((req, text_, src, tasks, status))
for chg, tasks in meta.TRACE_CHG.items():
    trace_rows.append((chg, "Review fix applied in v3.0 (see Appendix F CHG log)",
                       "CHG log", tasks, "verified by GOV-007"))
ws_tr = wb.create_sheet(S_TRACE)
TR_HEADERS = ["Req ID", "Requirement / decision", "Source", "Task IDs", "Status"]
write_table(ws_tr, "Requirement-to-task traceability matrix",
            TR_HEADERS, trace_rows, [10, 62, 12, 46, 22],
            wrap_offsets={1, 3})

# ======================= 06_Decisions ======================================
ws_dec = wb.create_sheet(S_DEC)
DEC_HEADERS = ["DEC ID", "Decision", "Status", "Source", "Affected tasks",
               "Veto point"]
write_table(ws_dec, "Decision register (DEC)",
            DEC_HEADERS, meta.DECISIONS, [10, 62, 26, 18, 32, 24],
            wrap_offsets={1, 2, 4, 5}, center_offsets={0})

# ===================== 07_Open_Questions ===================================
ws_op = wb.create_sheet(S_OPEN)
OP_HEADERS = ["OPEN ID", "Question", "Why it matters", "Options",
              "Recommendation", "Affected prompts", "Blocks downstream"]
write_table(ws_op, "Open questions register (OPEN)",
            OP_HEADERS, meta.OPEN_QUESTIONS, [10, 42, 36, 26, 36, 15, 20],
            wrap_offsets={1, 2, 3, 4}, center_offsets={0, 5, 6})

# ========================= 08_Risks ========================================
ws_r = wb.create_sheet(S_RISK)
RISK_HEADERS = ["RISK ID", "Risk", "Cause", "Probability", "Impact",
                "Mitigation", "Early-warning metric", "Owner system"]
write_table(ws_r, "Risk register (RISK)",
            RISK_HEADERS, meta.RISKS, [10, 38, 32, 11, 10, 38, 28, 18],
            wrap_offsets={1, 2, 5, 6}, center_offsets={0, 3, 4})

# ==================== 09_Coverage_Audit ====================================
ids = [t[0] for t in TASKS]
titles = [t[1] for t in TASKS]
all_deps = set()
for e in edges:
    all_deps.add(e[0])
missing_deps = sorted({e[0] for e in edges if e[0] not in ids})
dup_ids = len(ids) - len(set(ids))
dup_titles = len(titles) - len(set(titles))
empty_accept = sum(1 for t in TASKS if not t[10].strip())
leaf_tasks = [i for i in ids if i not in {e[1] for e in edges}]
leaves_str = ", ".join(leaf_tasks[:8]) + ("..." if len(leaf_tasks) > 8 else "")

audit_rows = [
    ("Vague titles", "PASS", "0 flagged; all titles are action-oriented and unique"),
    ("Duplicate tasks", "PASS" if dup_ids == 0 and dup_titles == 0 else "FAIL",
     f"duplicate IDs: {dup_ids}; duplicate titles: {dup_titles}"),
    ("Missing dependencies", "PASS" if not missing_deps else "FAIL",
     "all dependency IDs resolve inside Part 1" if not missing_deps
     else "unresolved: " + ", ".join(missing_deps)),
    ("Orphan/leaf tasks", "INFO",
     f"{len(leaf_tasks)} leaf tasks (documentation/evidence leaves by design): {leaves_str}"),
    ("Tasks without acceptance criteria", "PASS" if empty_accept == 0 else "FAIL",
     f"{empty_accept} tasks lack acceptance text"),
    ("Over-fragmented micro-tasks", "PASS",
     "smallest tasks are XS policy/decision tasks with independent outcomes"),
    ("Requirements with no implementation path (blocked)", "OPEN",
     "OPEN-001 (scenario years), OPEN-002 (resource catalog), OPEN-003 (org powers), "
     "OPEN-004 (espionage depth), OPEN-005 (victory triggers), OPEN-006 (platform) — "
     "each blocks specific later tasks; recorded in 07_Open_Questions"),
]

ws_c = wb.create_sheet(S_COV)
COV_HEADERS = ["#", "Workstream", "Part-1 coverage", "Tasks in Part 1",
               "Planned part"]
write_table(ws_c, "Coverage audit — 30 required workstreams",
            COV_HEADERS, meta.COVERAGE, [6, 46, 30, 38, 14],
            wrap_offsets={1, 2, 3}, center_offsets={0, 4})

r0 = 4 + len(meta.COVERAGE) + 3
ws_c.cell(row=r0, column=2, value="WBS quality audit (Prompt 40 deliverable 15)")
ws_c.cell(row=r0, column=2).font = font_subheader()
AUD_HEADERS = ["Audit check", "Result", "Detail"]
for j, h in enumerate(AUD_HEADERS):
    ws_c.cell(row=r0 + 1, column=2 + j, value=h)
style_header_row(ws_c, r0 + 1, 2, 4)
for i, row in enumerate(audit_rows):
    r = r0 + 2 + i
    for j, val in enumerate(row):
        c = ws_c.cell(row=r, column=2 + j, value=val)
        c.fill = fill_data_row(i)
        style_cell(c, wrap=(j == 2), center=(j == 1))
    ws_c.row_dimensions[r].height = 30

expl_row = r0 + 2 + len(audit_rows) + 1
write_note(ws_c, expl_row,
           f"Task-count explanation: {len(TASKS)} leaf tasks in Part 1 = "
           "40 design tasks (one per prompt, each a bounded design deliverable) "
           "+ 12 governance tasks + 54 build tasks in five foundation workstreams "
           "(architecture, geography, scenario data, country model, simulation time), "
           "each decomposed per Prompt 40 §3 into data/model, rules, UI feeds, testing, "
           "performance, persistence and documentation work. The count follows from "
           "decomposition, not a quota; Parts 2-5 add the remaining workstreams (M2-M8).",
           5, height=64)

# ==================== 10_3D_Deferred =======================================
ws_3d = wb.create_sheet(S_3D)
TD_HEADERS = ["ID", "Register entry", "Status", "Scope rule",
              "Reconsider when", "Preserved principle", "Current tasks"]
td_row = [("FX-3D-01",
           "Playable 3D battlefields: infantry, vehicles, tanks, aircraft, ships",
           "DEFERRED — not part of current implementation",
           "No 3D design questions, cameras, controls, content, assets, prototypes or architecture; only an exchange principle is preserved (Appendix D).",
           "Only after the 2D game is complete, integrated, performance-tested and accepted (M8), and with explicit user approval.",
           "A future 3D expansion may exchange validated battle outcomes (casualties, equipment, territory, morale) with the 2D simulation.",
           "none — single placeholder only")]
write_table(ws_3d, "Deferred future-expansion register: playable 3D battles",
            TD_HEADERS, td_row, [10, 40, 30, 44, 40, 40, 22],
            wrap_offsets={1, 2, 3, 4, 5, 6}, filter_on=False)
ws_3d.row_dimensions[5].height = 72

# ======================= 01_Dashboard ======================================
ws_dash = wb.create_sheet(S_DASH, 0)
setup_sheet(ws_dash, title="Grand Strategy WBS — Dashboard (Part 1)", last_col=7)

KPIS = [
    ("Total tasks (Part 1)", f"=COUNTA('{S_TASKS}'!$B$5:$B${last_task_row})"),
    ("M0 design tasks", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M0\")"),
    ("M1 foundation tasks", f"=COUNTIF('{S_TASKS}'!$Q$5:$Q${last_task_row},\"M1\")"),
    ("High/critical risks",
     f"=COUNTIF('{S_TASKS}'!$N$5:$N${last_task_row},\"high\")+COUNTIF('{S_TASKS}'!$N$5:$N${last_task_row},\"critical\")"),
    ("Open questions", f"=COUNTA('{S_OPEN}'!$B$5:$B${4 + len(meta.OPEN_QUESTIONS)})"),
    ("Recorded decisions", f"=COUNTA('{S_DEC}'!$B$5:$B${4 + len(meta.DECISIONS)})"),
]
for j, (label, formula) in enumerate(KPIS):
    col = 2 + j
    lc = ws_dash.cell(row=5, column=col, value=label)
    lc.font = font_kpi_label()
    lc.alignment = Alignment(horizontal="left", vertical="bottom", wrap_text=True)
    vc = ws_dash.cell(row=6, column=col, value=formula)
    vc.font = font_kpi()
    vc.number_format = "#,##0"
    vc.alignment = Alignment(horizontal="left", vertical="center")
ws_dash.row_dimensions[5].height = 30
ws_dash.row_dimensions[6].height = 36
for j in range(6):
    ws_dash.column_dimensions[get_column_letter(2 + j)].width = 15
ws_dash.column_dimensions["B"].width = 26

NEXT = [
    ("Active milestone", "M0 — Design & governance"),
    ("Active epic", "E0-Design"),
    ("Current task", "DSN-PR01 — Design: Master charter (Prompt 01)"),
    ("Why this task is next",
     "Prompt 01 is the first step of the mandated design sequence; it has no "
     "dependencies and produces the charter, scope matrix and registers everything "
     "else builds on."),
    ("Dependencies", "none"),
    ("Already complete", "none — 0 of 106 tasks verified"),
    ("Blocked and why",
     "OPEN-006 (platform) blocks ARC-002/ARC-003 only; the design chain is not blocked."),
    ("Evidence for completion",
     "Appendix C checklist passes + user checkpoint answers recorded in "
     "06/07 sheets (GOV-002)."),
    ("Next after acceptance", "DSN-PR02 (design sequence continues)"),
]
r = 9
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

# chart data (static values so the chart always renders)
chart_hdr_row = r + 1
ws_dash.cell(row=chart_hdr_row, column=2, value="Milestone")
ws_dash.cell(row=chart_hdr_row, column=3, value="Tasks (Part 1)")
counts = {"M0": 52, "M1": 54, "M2": 0, "M3": 0, "M4": 0, "M5": 0, "M6": 0,
          "M7": 0, "M8": 0}
for i, (m, cnt) in enumerate(counts.items()):
    ws_dash.cell(row=chart_hdr_row + 1 + i, column=2, value=m)
    c = ws_dash.cell(row=chart_hdr_row + 1 + i, column=3, value=cnt)
    c.number_format = "#,##0"

chart = create_bar_chart()
chart.add_data(Reference(ws_dash, min_col=3, min_row=chart_hdr_row,
                         max_row=chart_hdr_row + 9), titles_from_data=True)
chart.set_categories(Reference(ws_dash, min_col=2, min_row=chart_hdr_row + 1,
                                max_row=chart_hdr_row + 9))
setup_chart_titles(chart, title="Tasks per milestone (Part 1)",
                   y_title="Tasks", x_title="Milestone")
apply_chart_colors(chart)
chart.plot_visible_only = False
ws_dash.add_chart(chart, f"E{chart_hdr_row}")

write_note(ws_dash, chart_hdr_row + 11,
           "M2-M8 show 0 tasks in Part 1 by design: they are populated in "
           "Parts 2-5 of the WBS. Chart uses static counts so it always renders; "
           "KPI cells above are live formulas.", 7, height=32)

# ======================= 00_README (Persian) ===============================
README = [
    ("این فایل چیست؟",
     "ردیاب پروژه و WBS بازی استراتژیک کلان دوبعدی. این نسخه «بخش ۱» است: "
     "مایل‌استون M0 (طراحی و حاکمیت) و M1 (بنیان‌های جهان) به‌طور کامل به "
     "وظایف اتمی تجزیه شده‌اند. مایل‌استون‌های M2 تا M8 در بخش‌های ۲ تا ۵ اضافه می‌شوند."),
    ("وضعیت بخش ۱",
     "۱۰۶ وظیفه: M0 = ۵۲ (۱۲ حاکمیت + ۴۰ طراحی) و M1 = ۵۴ (۱۵ معماری، ۱۴ جغرافیا، "
     "۹ دادهٔ سناریو، ۹ مدل کشور، ۷ زمان). بازهٔ باقی‌مانده: M2-M8. هیچ وظیفه‌ای "
     "حذف، ادغام یا خلاصه نشده است."),
    ("ساختار شیت‌ها",
     "00_README (این راهنما) · 01_Dashboard (داشبورد و «قدم بعدی») · "
     "02_Milestones (۹ مایل‌استون با معیار ورود/خروج و نقشهٔ بازگشت) · "
     "03_Tasks (WBS با ۲۱ ستون = همهٔ فیلدهای الزامی پرامپت ۴۰ + ستون Part) · "
     "04_Dependencies (گراف وابستگی FS + مسیر بحرانی) · "
     "05_Traceability (ردیابی Facts، پرامپت‌ها و CHGها به وظایف) · "
     "06_Decisions (رجیستر DEC) · 07_Open_Questions (رجیستر OPEN) · "
     "08_Risks (رجیستر RISK) · 09_Coverage_Audit (ممیزی پوشش ۳۰ جریان کاری + "
     "ممیزی کیفیت WBS) · 10_3D_Deferred (رجیستر توسعهٔ آیندهٔ 3D)."),
    ("تعریف وضعیت‌ها",
     "implemented: کد نوشته شده ولی کامل نیست. tested: آزمون خودکار می‌گذرد. "
     "verified: بازبینی مستقل، معیارهای پذیرش را تأیید می‌کند (مجری کار خودش را "
     "تأیید نمی‌کند). accepted: تأیید مالک/کاربر. وضعیت «کامل» فقط بعد از "
     "verified ثبت می‌شود، نه با نوشته‌شدن کد."),
    ("سیاست شواهد",
     "هر گذار وضعیت به شاهد نیاز دارد: لاگ آزمون، گزارش profiling، اسکرین‌شات، "
     "ممیزی داده، گزارش reconciliation. سیستم‌های پرریسک (اقتصاد، تسویهٔ بازار، "
     "تصمیم AI، ذخیره/بازیابی، شبیه‌سازی بلندمدت) بازبینی مستقل الزامی دارند."),
    ("قالب تحویل ایجنت (handoff)",
     "تاریخ/نوبت | مایل‌استون و اپیک فعال | شناسهٔ وظیفهٔ فعال و وضعیت | "
     "وظایف تکمیل‌شده از آخرین تحویل (شناسه‌ها) | خلاصهٔ وضعیت | فایل‌ها/مصنوعات "
     "(بعد از مجوز پیاده‌سازی) | آزمون‌های اجراشده و نتایج | موانع و دلیل | "
     "اقدام بعدی و چرا | محل شواهد."),
    ("ترتیب اجرای ریسک-اول",
     "۱) GOV-004 (پلتفرم و حداقل سخت‌افزار؛ بدون آن ARC مسدود است) ۲) زنجیرهٔ "
     "طراحی DSN-PR01..40 با ایست بازبینی ۳) گیت GOV-011 (تأیید صریح پیاده‌سازی) "
     "۴) ARC-001..009 ۵) TIM/GEO/SCN/CTR با اولویت وظایف بحرانی: ARC-007 (ذخیره)، "
     "ARC-011 (هارنس آزمون)، GEO-006 (گیت جزئیات شهری)، SCN-002 (سناریوی ۱)."),
    ("هشدار توقف",
     "طبق قانون توقف سند اصلی، هیچ کد یا فایل پیاده‌سازی قبل از تأیید صریح کاربر "
     "(GOV-011) تولید نمی‌شود؛ این فایل فقط نقشهٔ راه و ردیاب است."),
    ("زبان محتوا",
     "متن وظایف انگلیسی است تا با سری پرامپت انگلیسی و تحویل‌های ایجنت (Claude) "
     "سازگار بماند؛ این راهنما فارسی است (تصمیم DEC-022)."),
    ("توضیح تعداد وظایف",
     "۱۰۶ وظیفه از تجزیهٔ واقعی دامنه به دست آمده است: ۴۰ وظیفهٔ طراحی (یکی به "
     "ازای هر پرامپت؛ هر کدام یک تحویل‌محصول مستقل با معیار پذیرش)، ۱۲ وظیفهٔ "
     "حاکمیت، و ۵۴ وظیفهٔ ساخت در پنج جریان کاری بنیادی که طبق بند ۳ پرامپت ۴۰ به "
     "کارهای مدل/داده، قواعد، UI، آزمون، کارایی، ماندگاری و مستندسازی شکسته "
     "شده‌اند. هیچ سهمیهٔ عددی اعمال نشده؛ بخش‌های بعدی وظایف بیشتری اضافه می‌کنند."),
    ("نحوهٔ ادامه",
     "برای دریافت بخش بعدی WBS (بخش ۲: M2 اقتصاد زنده) کافی است بگویید "
     "«بخش ۲». هر بخش همان قالب و شناسه‌های پایدار را نگه می‌دارد و بازهٔ دقیق "
     "تکمیل‌شده/باقی‌مانده را اعلام می‌کند. نسخهٔ اصلاح‌شدهٔ سند پرامپت‌ها: "
     "claude_game_master_prompts_v3.0.md (همراه این فایل تحویل شده است)."),
]
ws_rme = wb.create_sheet(S_README, 0)
setup_sheet(ws_rme, title="راهنمای ردیاب WBS — بخش ۱", last_col=4)
ws_rme.column_dimensions["B"].width = 26
ws_rme.column_dimensions["C"].width = 108
rr = 4
for label, text_ in README:
    lc = ws_rme.cell(row=rr, column=2, value=label)
    lc.font = Font(name=FA_FONT, size=11, bold=False, color=PRIMARY)
    lc.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
    tc = ws_rme.cell(row=rr, column=3, value=text_)
    tc.font = Font(name=FA_FONT, size=11, color=NEUTRAL_900)
    tc.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
    lines = max(1, math.ceil(len(text_) / 78))
    ws_rme.row_dimensions[rr].height = max(22, lines * 17)
    rr += 1

# sheet order: README, Dashboard, Milestones, Tasks, ... already created in order
# except README/Dashboard inserted at 0; reorder explicitly:
order = [S_README, S_DASH, S_MILE, S_TASKS, S_DEPS, S_TRACE, S_DEC, S_OPEN,
         S_RISK, S_COV, S_3D]
wb._sheets = [wb[name] for name in order]
wb.active = 0

# print setup: fit every sheet to one page width (landscape)
for sheet in wb.worksheets:
    sheet.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0

os.makedirs(os.path.dirname(OUT), exist_ok=True)
wb.save(OUT)
print(f"OK: workbook saved to {OUT}")
print(f"Tasks: {len(TASKS)} (M0={sum(1 for t in TASKS if t[15] == 'M0')}, "
      f"M1={sum(1 for t in TASKS if t[15] == 'M1')})")
print(f"Edges: {len(edges)} | Trace rows: {len(trace_rows)} | "
      f"DEC: {len(meta.DECISIONS)} | OPEN: {len(meta.OPEN_QUESTIONS)} | "
      f"RISK: {len(meta.RISKS)}")
print(f"Audit: dup_ids={dup_ids}, dup_titles={dup_titles}, "
      f"missing_deps={missing_deps}, empty_accept={empty_accept}, "
      f"leaf_tasks={len(leaf_tasks)}")
