# 18_QA_AUDIT (23 data rows)

Check ID | Area | Check | Result (snapshot at build) | Status | Details

QA-01 | Scope | Domains authored and validated | 40 of 40 | PASS | All domains present

QA-02 | Scope | Total tasks (including merge-generated hardening templates) | 2705 (139 templates) | INFO | No task quota; the count follows the real work of each domain.

QA-03 | Integrity | Unique WBS IDs | 2705 unique of 2705 | PASS | 

QA-04 | Integrity | Dependency graph is acyclic (prerequisite always earlier in schedule order) | 6876 edges | PASS | 

QA-05 | Governance | Every task of phase P02 or later sits behind the FND.GATE approval (no implementation before your permission) | 0 ungated | PASS | 

QA-06 | Integrity | Required fields filled for every task | empty counts: {} | PASS | 

QA-07 | Quality | Vague acceptance phrases (banned list) | 0 tasks | PASS | 

QA-08 | Quality | Acceptance criteria with no number and no definite quantifier (heuristic) | 0 tasks | PASS | 

QA-09 | Integrity | Orphan tasks (no prerequisites and no dependents) | 0 | PASS | 

QA-10 | Integrity | No task depends on a later phase or later milestone | 0 violations | PASS | []

QA-11 | Coverage | Performance tasks (budgets, profiling, optimisation) | 101 tasks | PASS | 

QA-12 | Coverage | Security tasks | 55 tasks | PASS | 

QA-13 | Coverage | Save, migration and recovery tasks | 56 tasks in SAV | PASS | 

QA-14 | Coverage | Long-run, soak and 100-year tests | 84 tasks | PASS | 

QA-15 | Coverage | Test infrastructure, integration, regression and retest tasks | TST 62, INT 76, regression/bug-fix 139 | PASS | 

QA-16 | Scope | 2D build is separated from the deferred 3D battlefield (DEF-001): tasks mentioning 3D are exclusion, boundary or contract tasks only | 9 tasks mention 3D, 9 are exclusion/boundary/contract tasks | PASS | WBS-001003: Create scope boundary matrix with current, future and rejected categor; WBS-001018: Record high-level compatibility notes for a future 3D mode; WBS-032019: Record exclusion of first-person, third-person, soldier and vehicle co; WBS-033024: Record exclusion of playable 3D battles and nuclear or WMD mechanics i; WBS-033025: Design validated BattleOutcome record contract for future battle sourc; WBS-033081: Contract test that BattleOutcome validator rejects invalid outcomes an

QA-17 | Coverage | Requirements of your design file covered by at least one task, or excluded with a reason | 703 of 703 (100%) | PASS | 

QA-18 | Quality | High/Critical-risk tasks require independent review evidence (RV) | 1185 tasks, 1185 name RV | PASS | 

QA-19 | Quality | Evidence codes used in verification methods | {"RV": 1785, "UT": 1207, "DOC": 869, "PT": 684, "IT": 528, "GR": 250, "DA": 172, "SS": 172, "E2E": 164, "PB": 140, "LG": 116, "LR": 94, "BA": 64, "MAN": 11} | INFO | 

QA-20 | Estimate | Nominal effort (XS=1, S=3, M=8, L=20 hours; a planning aid, not a promise) | 18184 hours | INFO | Critical path (effort only, no resource limit): 577 hours; weekly capacity is unknown (OQ-009).

QA-21 | Language | Persian task titles available | 137 of 2705 | INFO | Task text is English (AUTO-065, changeable); ledgers and guide are Persian.

QA-22 | Capacity | Workbook formula ranges cover all rows | tasks 2705 <= 7999, edges 6876 <= 39999 | PASS | 

QA-23 | Live | Rows with an integrity flag other than OK (live formula) | =COUNTIFS('02_WBS_MASTER'!$AL$2:$AL$8000,"<>OK",'02_WBS_MASTER'!$A$2:$A$8000,"<>") | INFO | Must stay 0 for honest progress.
