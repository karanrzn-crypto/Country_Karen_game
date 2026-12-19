# -*- coding: utf-8 -*-
"""Add a Persian checklist mode + live progress dashboard to the WBS workbook.

- New sheet 'چک لیست' (RTL): one row per task, dropdown status
  (⬜ شروع نشده / 🔶 در حال انجام / ✅ انجام شد), notes column, autofilter,
  conditional formatting (green=done, amber=in progress).
- Rebuilt '01_Dashboard' (Persian): overall progress %, per-milestone table,
  per-domain table, data bars, clustered bar chart — all live formulas.
- 03_Tasks Status column becomes a live formula mirroring the checklist.
- 00_README rebuilt in Persian RTL with a quick-start guide block.
"""
from openpyxl import load_workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.formatting.rule import FormulaRule, DataBarRule
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.chart import BarChart, Reference

PATH = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx"

CHK = "چک لیست"          # sheet name (regular space, no ZWNJ)
Q = f"'{CHK}'"

S_NOT = "⬜ شروع نشده"
S_PRO = "🔶 در حال انجام"
S_DONE = "✅ انجام شد"

MS_FA = {
    "M0": "طراحی و حاکمیت پروژه",
    "M1": "پایه‌های جهان (نقشه، کشور، زمان)",
    "M2": "اقتصاد زنده",
    "M3": "سیاست و دیپلماسی",
    "M4": "جنگ و لجستیک",
    "M5": "جهان زنده (اقلیم، فناوری، AI، رویداد)",
    "M6": "تجربهٔ بازیکن و رابط کاربری",
    "M7": "ذخیره/بارگذاری و کارایی",
    "M8": "توازن، اعتبارسنجی و انتشار",
}
MS_ORDER = [f"M{i}" for i in range(9)]

DOM_FA = {
    "DSN": "طراحی سیستم‌ها",
    "GOV": "حاکمیت و مدیریت پروژه",
    "ARC": "معماری فنی",
    "GEO": "جغرافیا و نقشهٔ واقعی",
    "SCN": "سناریوهای تاریخی",
    "CTR": "مدل کشور/استان/شهر",
    "TIM": "زمان و زمان‌بند شبیه‌سازی",
    "POP": "جمعیت و جامعه",
    "RES": "منابع و معادن",
    "AGR": "کشاورزی و امنیت غذایی",
    "IND": "صنعت و زنجیره‌های تولید",
    "MAC": "اقتصاد کلان، بودجه و بدهی",
    "MKT": "بازارهای جهانی و داخلی",
    "TRD": "تجارت و مذاکرهٔ دوجانبه",
    "ELE": "انتخابات، احزاب و پارلمان",
    "LAW": "قوانین، مشروعیت و آشوب",
    "DIP": "دیپلماسی و معاهدات",
    "ORG": "سازمان‌های بین‌المللی",
    "MIL": "ساختار و آمادگی نظامی",
    "WAR": "جنگ دوبعدی و اشغال",
    "LOG": "لجستیک و شبکهٔ حمل‌ونقل",
    "URB": "زیرساخت و شهرسازی",
    "ENV": "اقلیم، آب و بلایا",
    "TEC": "فناوری، تحقیق و آموزش",
    "AIF": "هوش مصنوعی کشورها",
    "EVT": "موتور رویداد، اخبار و تاریخ",
    "INT": "اطلاعات و جاسوسی",
    "UIF": "رابط کاربری و نمودارها",
    "SAV": "ذخیره و بارگذاری",
    "PRF": "کارایی و بهینه‌سازی",
    "BAL": "توازن و اعتبارسنجی بلندمدت",
    "REL": "یکپارچه‌سازی، انتشار و مستندات",
}
PRIO_FA = {"must": "ضروری", "should": "مهم", "could": "اختیاری"}

F = "Tahoma"
NAVY = "2F5597"
LIGHT = "DDEBF7"
GREEN_F = "C6EFCE"
GREEN_T = "006100"
AMBER_F = "FFF2CC"
AMBER_T = "7F6000"

thin = Side(style="thin", color="D9D9D9")
border_row = Border(bottom=thin)
border_hdr = Border(bottom=Side(style="medium", color=NAVY))


def main():
    wb = load_workbook(PATH)

    # ---------- read tasks ----------
    ws_t = wb["03_Tasks"]
    tasks = []  # (id, title, milestone, domain_fa, prio_fa, feature)
    for r in ws_t.iter_rows(min_row=5, values_only=True):
        if not r[1]:
            continue
        tid, title, ms, prio, feat = r[1], r[2], r[16], r[14], r[4]
        pref = str(tid).split("-")[0]
        dom = DOM_FA.get(pref, pref)
        tasks.append((tid, title, str(ms), dom, PRIO_FA.get(str(prio), str(prio)), feat or ""))
    n = len(tasks)
    assert n == 2038, f"expected 2038 tasks, got {n}"
    data_start, data_end = 4, 4 + n - 1  # checklist rows

    # domain order: canonical, then unknowns
    seen = {t[3] for t in tasks}
    dom_rows = [d for d in DOM_FA.values() if d in seen]
    for d in sorted(seen - set(DOM_FA.values())):
        dom_rows.append(d)

    # ---------- capture README ----------
    ws_r = wb["00_README"]
    readme_rows = []
    for r in ws_r.iter_rows(values_only=True):
        vals = [v for v in r if v is not None]
        if vals:
            readme_rows.append(vals)
    wb.remove(ws_r)

    # ---------- capture + drop old dashboard ----------
    wb.remove(wb["01_Dashboard"])

    # ================= CHECKLIST SHEET =================
    if CHK in wb.sheetnames:
        wb.remove(wb[CHK])
    ws = wb.create_sheet(CHK, 1)
    ws.sheet_view.rightToLeft = True
    ws.sheet_properties.tabColor = "27AE60"

    ws.merge_cells("A1:E1")
    c = ws["A1"]
    c.value = "✅ چک‌لیست وظایف پروژه — ۲٬۰۳۸ وظیفه"
    c.font = Font(name=F, bold=True, size=14, color="FFFFFF")
    c.fill = PatternFill("solid", fgColor=NAVY)
    c.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 26

    ws["F1"].value = "پیشرفت کل:"
    ws["F1"].font = Font(name=F, bold=True, size=11)
    ws["F1"].alignment = Alignment(horizontal="left")
    ws["G1"].value = (
        f'=TEXT(COUNTIF($A${data_start}:$A${data_end},"{S_DONE}")'
        f'/COUNTA($B${data_start}:$B${data_end}),"0%")'
    )
    ws["G1"].font = Font(name=F, bold=True, size=14, color=GREEN_T)
    ws["G1"].alignment = Alignment(horizontal="right")

    ws.merge_cells("A2:H2")
    c = ws["A2"]
    c.value = (
        "روش کار: در ستون «وضعیت» از منوی کشویی یکی را انتخاب کنید — "
        "✅ انجام شد · 🔶 در حال انجام · ⬜ شروع نشده. "
        "درصد پیشرفت (کل، هر فاز و هر حوزه) خودکار در شیت 01_Dashboard به‌روز می‌شود."
    )
    c.font = Font(name=F, size=9, color="555555")
    c.alignment = Alignment(horizontal="right", vertical="center", wrap_text=True)
    ws.row_dimensions[2].height = 30

    headers = ["وضعیت", "شناسه", "عنوان وظیفه", "فاز", "حوزه", "اولویت", "ویژگی", "یادداشت شما"]
    for j, h in enumerate(headers, start=1):
        c = ws.cell(row=3, column=j, value=h)
        c.font = Font(name=F, bold=True, size=10, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=NAVY)
        c.alignment = Alignment(horizontal="center", vertical="center")
        c.border = border_hdr
    ws.row_dimensions[3].height = 22

    for i, (tid, title, ms, dom, prio, feat) in enumerate(tasks):
        r = data_start + i
        ws.cell(row=r, column=1, value=S_NOT).font = Font(name=F, size=10)
        ws.cell(row=r, column=2, value=tid).font = Font(name=F, size=9)
        ws.cell(row=r, column=3, value=title).font = Font(name=F, size=9)
        ws.cell(row=r, column=4, value=ms).font = Font(name=F, size=9)
        ws.cell(row=r, column=5, value=dom).font = Font(name=F, size=9)
        ws.cell(row=r, column=6, value=prio).font = Font(name=F, size=9)
        ws.cell(row=r, column=7, value=feat).font = Font(name=F, size=9)

    dv = DataValidation(
        type="list",
        formula1=f'"{S_NOT},{S_PRO},{S_DONE}"',
        allow_blank=True,
        promptTitle="وضعیت وظیفه",
        prompt="یکی از سه حالت را انتخاب کنید",
    )
    ws.add_data_validation(dv)
    dv.add(f"A{data_start}:A{data_end}")

    rng = f"A{data_start}:H{data_end}"
    ws.conditional_formatting.add(
        rng,
        FormulaRule(
            formula=[f'$A{data_start}="{S_DONE}"'],
            fill=PatternFill(bgColor=GREEN_F),
            font=Font(color=GREEN_T, strike=True),
        ),
    )
    ws.conditional_formatting.add(
        rng,
        FormulaRule(
            formula=[f'$A{data_start}="{S_PRO}"'],
            fill=PatternFill(bgColor=AMBER_F),
            font=Font(color=AMBER_T),
        ),
    )

    widths = {"A": 17, "B": 24, "C": 88, "D": 7, "E": 26, "F": 10, "G": 38, "H": 30}
    for col, w in widths.items():
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A4"
    ws.auto_filter.ref = f"A3:H{data_end}"

    # ================= DASHBOARD =================
    dash = wb.create_sheet("01_Dashboard", 2)
    dash.sheet_properties.tabColor = "2E86C1"

    def put(cell, value, bold=False, size=10, color="000000", fill=None,
            align="right", fmt=None, wrap=False, border=None):
        c = dash[cell]
        c.value = value
        c.font = Font(name=F, bold=bold, size=size, color=color)
        if fill:
            c.fill = PatternFill("solid", fgColor=fill)
        c.alignment = Alignment(horizontal=align, vertical="center", wrap_text=wrap)
        if fmt:
            c.number_format = fmt
        if border:
            c.border = border
        return c

    dash.merge_cells("A1:G1")
    put("A1", "📊 داشبورد پیشرفت پروژه — بازی استراتژی کلان", bold=True, size=15,
        color="FFFFFF", fill=NAVY, align="center")
    dash.row_dimensions[1].height = 28
    dash.merge_cells("A2:G2")
    put("A2", "برای ثبت پیشرفت به شیت «چک لیست» بروید و ستون وضعیت را عوض کنید؛ این داشبورد خودکار به‌روز می‌شود. "
              "نقطهٔ شروع: DSN-PR01 — پیش‌نیاز هر وظیفه در شیت 04_Dependencies.",
        size=9, color="555555", wrap=True, align="right")
    dash.row_dimensions[2].height = 26

    # --- overall block ---
    put("A4", "شاخص", bold=True, fill=LIGHT, border=border_hdr)
    put("B4", "تعداد", bold=True, fill=LIGHT, border=border_hdr, align="center")
    put("C4", "درصد", bold=True, fill=LIGHT, border=border_hdr, align="center")
    A = f"{Q}!$A${data_start}:$A${data_end}"
    B = f"{Q}!$B${data_start}:$B${data_end}"
    put("A5", "کل وظایف")
    put("B5", f"=COUNTA({B})", align="center", fmt="#,##0")
    put("C5", "=1", align="center", fmt="0.0%")
    put("A6", "✅ انجام‌شده", color=GREEN_T, bold=True)
    put("B6", f'=COUNTIF({A},"{S_DONE}")', align="center", fmt="#,##0", color=GREEN_T, bold=True)
    put("C6", "=B6/$B$5", align="center", fmt="0.0%", color=GREEN_T)
    put("A7", "🔶 در حال انجام", color=AMBER_T, bold=True)
    put("B7", f'=COUNTIF({A},"{S_PRO}")', align="center", fmt="#,##0", color=AMBER_T, bold=True)
    put("C7", "=B7/$B$5", align="center", fmt="0.0%", color=AMBER_T)
    put("A8", "⬜ شروع‌نشده", bold=True)
    put("B8", f'=COUNTIF({A},"{S_NOT}")', align="center", fmt="#,##0", bold=True)
    put("C8", "=B8/$B$5", align="center", fmt="0.0%")

    dash.merge_cells("A9:G9")
    put("A9", '="درصد پیشرفت کل: "&TEXT(B6/B5,"0%")&"  ("&B6&" از "&B5&" وظیفه انجام شده)"',
        bold=True, size=16, color=GREEN_T, fill="E8F5E9", align="center")
    dash.row_dimensions[9].height = 30

    # --- milestone table ---
    D = f"{Q}!$D${data_start}:$D${data_end}"
    dash.merge_cells("A11:G11")
    put("A11", "پیشرفت به تفکیک فاز (مایل‌استون)", bold=True, size=12, color="FFFFFF",
        fill=NAVY, align="right")
    mh = ["فاز", "نام فاز", "کل", "✅ انجام‌شده", "🔶 در حال انجام", "⬜ شروع‌نشده", "درصد پیشرفت"]
    for j, h in enumerate(mh, start=1):
        put(dash.cell(row=12, column=j).coordinate, h, bold=True, fill=LIGHT,
            align="center", border=border_hdr)
    for i, ms in enumerate(MS_ORDER):
        r = 13 + i
        put(f"A{r}", ms, align="center", border=border_row)
        put(f"B{r}", MS_FA[ms], border=border_row)
        put(f"C{r}", f"=COUNTIF({D},$A{r})", align="center", fmt="#,##0", border=border_row)
        put(f"D{r}", f'=COUNTIFS({D},$A{r},{A},"{S_DONE}")', align="center", fmt="#,##0",
            color=GREEN_T, border=border_row)
        put(f"E{r}", f'=COUNTIFS({D},$A{r},{A},"{S_PRO}")', align="center", fmt="#,##0",
            color=AMBER_T, border=border_row)
        put(f"F{r}", f"=C{r}-D{r}-E{r}", align="center", fmt="#,##0", border=border_row)
        put(f"G{r}", f"=IF(C{r}=0,0,D{r}/C{r})", align="center", fmt="0.0%", border=border_row)

    # --- chart ---
    chart = BarChart()
    chart.type = "col"
    chart.grouping = "clustered"
    chart.title = "وضعیت وظایف به تفکیک فاز"
    chart.y_axis.title = "تعداد وظیفه"
    data = Reference(dash, min_col=3, max_col=5, min_row=12, max_row=21)
    cats = Reference(dash, min_col=1, min_row=13, max_row=21)
    chart.add_data(data, titles_from_data=True)
    chart.set_categories(cats)
    for ser, col in zip(chart.series, ["B7C4D6", "2E9E5B", "F0B429"]):
        ser.graphicalProperties.solidFill = col
        ser.graphicalProperties.line.noFill = True
    chart.width = 22
    chart.height = 9.5
    chart.legend.position = "b"
    dash.add_chart(chart, "A23")

    # --- domain table ---
    E = f"{Q}!$E${data_start}:$E${data_end}"
    sec_r = 44
    dash.merge_cells(f"A{sec_r}:G{sec_r}")
    put(f"A{sec_r}", "پیشرفت به تفکیک حوزهٔ کاری (سیستم‌های بازی)", bold=True, size=12,
        color="FFFFFF", fill=NAVY, align="right")
    dh = ["حوزه", "کل", "✅ انجام‌شده", "🔶 در حال انجام", "⬜ شروع‌نشده", "درصد پیشرفت"]
    for j, h in enumerate(dh, start=1):
        put(dash.cell(row=sec_r + 1, column=j).coordinate, h, bold=True, fill=LIGHT,
            align="center", border=border_hdr)
    dom_start = sec_r + 2
    for i, dom in enumerate(dom_rows):
        r = dom_start + i
        put(f"A{r}", dom, border=border_row)
        put(f"B{r}", f"=COUNTIF({E},$A{r})", align="center", fmt="#,##0", border=border_row)
        put(f"C{r}", f'=COUNTIFS({E},$A{r},{A},"{S_DONE}")', align="center", fmt="#,##0",
            color=GREEN_T, border=border_row)
        put(f"D{r}", f'=COUNTIFS({E},$A{r},{A},"{S_PRO}")', align="center", fmt="#,##0",
            color=AMBER_T, border=border_row)
        put(f"E{r}", f"=B{r}-C{r}-D{r}", align="center", fmt="#,##0", border=border_row)
        put(f"F{r}", f"=IF(B{r}=0,0,C{r}/B{r})", align="center", fmt="0.0%", border=border_row)
    dom_end = dom_start + len(dom_rows) - 1

    dash.conditional_formatting.add(
        "G13:G21", DataBarRule(start_type="num", start_value=0, end_type="num", end_value=1,
                               color="2E9E5B", showValue=True))
    dash.conditional_formatting.add(
        f"F{dom_start}:F{dom_end}", DataBarRule(start_type="num", start_value=0,
                                                end_type="num", end_value=1,
                                                color="2E86C1", showValue=True))

    note_r = dom_end + 2
    dash.merge_cells(f"A{note_r}:G{note_r}")
    put(f"A{note_r}", "این جدول‌ها با فرمول زنده به شیت «چک لیست» متصل‌اند؛ در این شیت چیزی تایپ نکنید. "
                      "فیلتر در «چک لیست» مجاز است اما ردیف‌ها را Sort نکنید.",
        size=9, color="777777", wrap=True)

    for col, w in {"A": 30, "B": 26, "C": 13, "D": 14, "E": 15, "F": 14, "G": 14}.items():
        dash.column_dimensions[col].width = w

    # ================= 03_Tasks live status =================
    for i in range(n):
        r = 5 + i
        cr = data_start + i
        ws_t.cell(row=r, column=18).value = (
            f'=IF({Q}!$A${cr}="{S_DONE}","done",'
            f'IF({Q}!$A${cr}="{S_PRO}","in progress","not started"))'
        )
    ws_t.conditional_formatting.add(
        "B5:U2042",
        FormulaRule(formula=['$R5="done"'], fill=PatternFill(bgColor=GREEN_F),
                    font=Font(color=GREEN_T)),
    )
    ws_t.conditional_formatting.add(
        "B5:U2042",
        FormulaRule(formula=['$R5="in progress"'], fill=PatternFill(bgColor=AMBER_F),
                    font=Font(color=AMBER_T)),
    )

    # ================= README rebuild =================
    rd = wb.create_sheet("00_README", 0)
    rd.sheet_view.rightToLeft = True
    rd.sheet_properties.tabColor = "95A5A6"
    rd.column_dimensions["A"].width = 30
    rd.column_dimensions["B"].width = 120

    rd.merge_cells("A1:B1")
    c = rd["A1"]
    c.value = readme_rows[0][0]
    c.font = Font(name=F, bold=True, size=14, color="FFFFFF")
    c.fill = PatternFill("solid", fgColor=NAVY)
    c.alignment = Alignment(horizontal="center", vertical="center")
    rd.row_dimensions[1].height = 26

    guide = (
        "۱) به شیت «چک لیست» بروید (زبانهٔ سبزرنگ، دومین شیت).\n"
        "۲) برای هر وظیفه‌ای که تمام شد، ستون «وضعیت» را از منوی کشویی روی «✅ انجام شد» بگذارید؛ "
        "کارِ در جریان را «🔶 در حال انجام» کنید.\n"
        "۳) درصد پیشرفت کل، هر فاز (M0 تا M8) و هر حوزه، خودکار در شیت «01_Dashboard» محاسبه و نمایش داده می‌شود؛ "
        "ستون Status در «03_Tasks» هم خودکار همگام می‌شود.\n"
        "۴) ستون «یادداشت شما» در چک‌لیست برای ثبت هر توضیحی آزاد است.\n"
        "هشدار: ردیف‌های «چک لیست» و «03_Tasks» را Sort نکنید (فیلتر زدن اشکالی ندارد)."
    )
    rd["A3"] = "چک‌لیست و ثبت پیشرفت"
    rd["A3"].font = Font(name=F, bold=True, size=11, color=NAVY)
    rd["A3"].alignment = Alignment(horizontal="right", vertical="top")
    rd.merge_cells("B3:B5")
    rd["B3"] = guide
    rd["B3"].font = Font(name=F, size=10)
    rd["B3"].alignment = Alignment(horizontal="right", vertical="top", wrap_text=True)

    r = 7
    for vals in readme_rows[1:]:
        label = vals[0]
        content = vals[1] if len(vals) > 1 else ""
        if label == "ساختار شیت‌ها":
            content = "چک لیست (ثبت وضعیت و درصد پیشرفت — شیت اصلی کار شما) · " + str(content)
        if label == "نحوهٔ استفاده":
            content = ("برای ثبت پیشرفت از شیت «چک لیست» استفاده کنید (منوی کشویی وضعیت)؛ "
                       "درصد پیشرفت در 01_Dashboard. " + str(content))
        rd.cell(row=r, column=1, value=label).font = Font(name=F, bold=True, size=10, color=NAVY)
        rd.cell(row=r, column=1).alignment = Alignment(horizontal="right", vertical="top")
        cc = rd.cell(row=r, column=2, value=content)
        cc.font = Font(name=F, size=9)
        cc.alignment = Alignment(horizontal="right", vertical="top", wrap_text=True)
        r += 1

    # ---------- finalize ----------
    order = ["00_README", CHK, "01_Dashboard"] + [s for s in wb.sheetnames
                                                  if s not in ("00_README", CHK, "01_Dashboard")]
    wb._sheets = [wb[s] for s in order]
    wb.active = 1  # open on the checklist
    wb.save(PATH)
    print("saved:", PATH)
    print("checklist rows:", n, "| domains:", len(dom_rows), "| sheets:", wb.sheetnames)


if __name__ == "__main__":
    main()
