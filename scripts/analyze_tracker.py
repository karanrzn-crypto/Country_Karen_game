#!/usr/bin/env python3
"""Analyze WBS tracker: per-milestone progress and task ID ranges."""
import openpyxl, json, re
from collections import Counter, defaultdict

wb = openpyxl.load_workbook('/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx', data_only=True)
print("SHEETS:", wb.sheetnames)
ws = wb['چک لیست']

# Detect header row
rows = list(ws.iter_rows(min_row=1, max_row=10, values_only=True))
for i, r in enumerate(rows[:5], 1):
    print(i, [str(c)[:20] if c else '' for c in r[:9]])
