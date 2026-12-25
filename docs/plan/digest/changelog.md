# 12_CHANGELOG (8 data rows)

Change ID | Date | Version | Kind | Description | Affected IDs | Reason | By | Status

CHG-001 | 2026-12-18 | Prompt 01 | Decision refinement | DEC-016 refined: global reference markets only for tradable goods; water and electricity have domestic markets plus border/treaty exchange. | DEC-016, AUTO-015 | Realism (a global price for water/electricity is meaningless). | Claude (autonomous, changeable) | Applied

CHG-003 | 2026-12-22 | v1.0 | Plan addition | Added 7 merge-generated global hardening tasks (INT.905/906, UIX.905/906, FND.905, SAV.905/906) and 4 template hardening tasks per system domain (AUTO-006). SAV.906 closes a gap found in authoring: no task reviewed the save-compatibility policy (OQ-012). | INT.905, INT.906, UIX.905, UIX.906, FND.905, SAV.905, SAV.906, DOM.901-904 | Regression, bug-fix and retest coverage must exist as explicit tasks. | Claude | Applied

CHG-004 | 2026-12-22 | v1.0 | Plan rule | Task text language is English with Persian ledgers/guide (AUTO-065). Persian task titles are optional and not yet translated. | AUTO-065 | Authoring capacity: English text roughly halves the authoring cost. | Claude (autonomous, changeable) | Applied

CHG-006 | 2026-12-22 | v1.0 | Plan rule | Structural edge INT.ST <- PRF.ST removed: performance acceptance (M12) follows integration (M09) in the milestone order. PRF.ST remains a prerequisite of REL.ST and INT.905. Added SCN.135-138 (S1960/S1990 long-run soaks and S2025 regression soak) because scenario data arrives in P31, after BAL. | AUTO-066, SCN.135-138 | QA-10 found an order contradiction; BAL could not run S1960/S1990 soaks before their data existed. | Claude (autonomous, changeable) | Applied

CHG-005 | 2026-12-22 | v1.0 | Plan rule | WBS IDs use domain blocks (WBS-DDDSSS: DDD = system number, SSS = sequence in the system) and are kept in a registry so IDs never change when domains are added. | All WBS IDs | Requirement: never rewrite IDs; later domains must not shift earlier IDs. | Claude (autonomous, changeable) | Applied

REL-0.1 | 2026-12-20 | v0.1 | Workbook release | Preview workbook: 13 of 40 systems authored and validated, 894 tasks (37 merge-generated hardening templates), 2,100 dependencies. No implementation work has started. | All | Interim delivery; remaining systems are authored in later versions. | Claude | Released

REL-0.2 | 2026-12-21 | v0.2 | Workbook release | Preview workbook: 29 of 40 systems authored and validated, 1953 tasks (101 merge-generated hardening templates), 4701 dependencies. Added TER, POP, HHD, RES, AGR, CLM, INF, IND, TEC, LOG, ECO, FIN, MKT, TRD, GOV, POL. No implementation work has started. | All | Interim delivery; remaining systems are authored in later versions. | Claude | Released

REL-1.0 | 2026-12-22 | v1.0 | Workbook release | Baseline release: all 40 systems authored and validated, 2705 tasks (139 merge-generated hardening templates), 6555 explicit dependencies plus structural gates, 703 of 703 requirements covered. All tasks status NOT STARTED; no implementation work has started. | All | Baseline: all systems authored. | Claude | Released
