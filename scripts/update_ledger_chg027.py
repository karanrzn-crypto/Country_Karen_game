#!/usr/bin/env python3
"""One-off ledger update for P04 wave 12 (CHG-027) — the EVT block:
WBS-036019..036031 (13 tasks) -> COMPLETED & VERIFIED, with evidence,
review verdicts (P04-RV-12) and the changelog row. Consistent with the
CHG-015..026 practice, plus ONE REPAIR: the CHG-025 and CHG-026 rows
were appended as 6-cell rows against the sheet's 9-column header
(Change ID / Date / Version / Kind / Description / Affected IDs /
Reason / By / Status) — their cells sat in the wrong columns. This
script rewrites both rows into the aligned 9-column format (the
defect found in the P04-RV-12 review, closed here)."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-036019": (
        "TC-0085 green in repo suite (4 tests, tests/events/schema.event."
        "ts) + src/events/schema/event.ts: the frozen record of the EVT "
        "spec's 17-ROW field table (18 physical fields — row 17 is the "
        "chainId+chainDepth pair; the honest note mirrors the KNW "
        "confidence precedent) with the closed tables (exactly 5 "
        "categories, 4 scope levels, 5 lifecycle states, 3 sensitivity "
        "states) and the range validators (severity u8 1..5 on the "
        "project-wide ordinal scale, confidence finite float64 in [0,1], "
        "u32/u64/i64 column ceilings, chainDepth 0..8 per OQ-EVT-01). "
        "Anti-scripting rule 1 enforced: a record with ZERO causeRefs "
        "rejects (EVT-CAUSE-REFS-EMPTY). Acceptance locked: 20 valid "
        "fixtures accepted (every category/scope/lifecycle/sensitivity "
        "value + boundary values), 40 malformed fixtures rejected 100% "
        "with named EVT-RECORD-*/EVT-* codes; the canonical serialiser "
        "round-trips bit-exactly and a tampered image re-validates "
        "(rejects).",
        "P04-RV-12 PASS: the spec's field table is 17 ROWS with the "
        "chain pair, not 17 physical fields — the module documents the "
        "18-field reality and the suite asserts 18, so the frozen "
        "serialisation order and the spec table cannot silently drift "
        "apart.",
        "",
    ),
    "WBS-036020": (
        "TC-0086 green in repo suite (4 tests, tests/events/schema.link."
        "ts) + src/events/schema/link.ts: the append-only causal link "
        "index with EXACTLY 3 typed kinds (cause/consequence/"
        "same-chain) and the always-on anti-cycle guard: both directed "
        "kinds normalise onto ONE causal DAG (cause: from->to; "
        "consequence: to->from; same-chain: no edge) and addLink "
        "rejects any link whose edge would let the target reach its "
        "source (EVT-LINK-CYCLE), plus self-links (EVT-LINK-SELF), "
        "duplicates (EVT-LINK-DUPLICATE) and shape errors — chain "
        "traversal is excluded per the task boundary (no traversal API "
        "exists on the surface). Acceptance locked: 20 cycle fixtures "
        "rejected 100% (both orientations, transitive loops, the "
        "consequence spine, self links, the mutual pair in both "
        "orders), 20 acyclic fixtures accepted 100% (forks, joins, "
        "cross-chain same-chain, parallel edges), 1000-case property "
        "run green (random edge sequences stay acyclic and the reverse "
        "of every accepted directed link is refused).",
        "P04-RV-12 PASS: the cycle-guard review recomputed the "
        "consequence-orientation fixtures by hand — two proposed "
        "fixtures (the 700/500 cross-orientation pair) were NOT cycles "
        "and were replaced before commit; the committed suite's 20 "
        "cycle fixtures were each verified against the edge model.",
        "",
    ),
    "WBS-036021": (
        "TC-0087 green in repo suite (6 tests, tests/events/schema."
        "archive.test.ts) + src/events/schema/archive.ts: the "
        "append-only world archive — NO update and NO delete anywhere "
        "on the surface (asserted by the prototype method list), every "
        "append validates through the ONE record path and stores a "
        "DEEP-FROZEN structural copy (writes through returned "
        "references throw; the caller's later mutations never reach "
        "the stored copy), ordinals are unique AND strictly increasing "
        "(the allocation order IS the archive order), corrections "
        "point at EXISTING earlier seqs, and image() is the "
        "deterministic integrity basis. Acceptance locked: 20 update "
        "attempts rejected 100% (throw + image bit-identical), 20 "
        "delete attempts rejected 100%, 20 duplicate-id fixtures "
        "rejected 100% (EVT-ARCHIVE-DUPLICATE-SEQ), 0 records lost in "
        "the 1000-record write (count + point lookups + order).",
        "P04-RV-12 found and closed ONE real defect: entries() "
        "returned the LIVE internal array, so a structural write "
        "(delete/slot-assign) would have reached the archive — it now "
        "returns a frozen shallow copy sharing the deep-frozen "
        "entries, and the delete-attempt fixtures assert the throw AND "
        "the unchanged image.",
        "",
    ),
    "WBS-036022": (
        "TC-0088 green in repo suite (4 tests, tests/events/schema."
        "envelope.ts) + src/events/schema/envelope.ts: the 5-field "
        "domain emission envelope (senderDomain, eventId, category, "
        "payloadRef, emissionDay) with the sender restricted to the "
        "closed catalogue of the 10 SIGNED spec rows (DIP, TER, POL, "
        "ELE, ORG, CTY, CLM, HHD, MKT, AGR — WAR stays out until its "
        "spec freezes, RV-8 clause 4, and rejects with the named "
        "sender-domain error); every catalogue member is "
        "cross-checked against the kernel's 40-code SYSTEM_CODES "
        "registry at module scope. Acceptance locked: 15 fixtures "
        "missing sender or day rejected 100% (never a partial pass), "
        "15 valid fixtures accepted 100% (every catalogue domain "
        "exercised), the remaining field families reject with named "
        "codes and all issues are reported together.",
        "P04-RV-12 PASS: the catalogue reading was checked against the "
        "frozen Emitted-catalogue table row by row — the WAR row is "
        "explicitly unsigned (pending its spec), so the closed table "
        "is the 10 signed domains and the rejection message names the "
        "condition.",
        "",
    ),
    "WBS-036023": (
        "TC-0089 green in repo suite (4 tests, tests/events/schema."
        "series.test.ts) + src/events/schema/series.ts: the "
        "multi-resolution series bucket — EXACTLY 10 fields with the "
        "MANDATORY disclosure pair (resolution of the exactly-3 closed "
        "table + the bucket boundary day), the OHLC family required "
        "and consistent (high >= max(open,close), low <= "
        "min(open,close)), volume finite >= 0, and the no-trade rule "
        "(noTrade => volume EXACTLY 0 — nothing is fabricated, "
        "AUTO-022). Aggregation math is excluded per the task "
        "boundary. Acceptance locked: 10 fixtures without the "
        "disclosure field rejected 100%, the OHLC family required and "
        "consistent in 20 fixtures 100%, all 3 resolutions accepted.",
        "P04-RV-12 PASS: the disclosure invariant was read back "
        "against the spec's Multi-resolution section — the boundary "
        "day is part of the disclosure pair (the aggregation-border "
        "date), so its absence rejects as an incomplete disclosure.",
        "",
    ),
    "WBS-036024": (
        "TC-0095 green in repo suite (3 tests, tests/events/anchors."
        "test.ts) + src/events/schema/index.ts: the EVT.SCHEMA anchor "
        "record — 7 of 7 linked tasks closed (036019/036020/036021/"
        "036022/036023/036028/036029), the schema suite 100% green "
        "with 0 skipped tests, and the serializer contract RECORDED: "
        "EVT_SCHEMA_SERIALIZER_VERSION = 1 with the canonical "
        "serialisation (the frozen field order, u64 ordinals as "
        "decimal strings) locked by the round-trip suite — the "
        "physical SAV chunk (35) reuses the order; a change bumps the "
        "version through an explicit CHG record.",
        "P04-RV-12 PASS.",
        "",
    ),
    "WBS-036025": (
        "TC-0092 green in repo suite (5 tests, tests/events/bus.test."
        "ts) + src/events/bus/bus.ts: publish/subscribe routing by "
        "category and scope — the 3-part filter (categories, "
        "scopeLevels, scopeIds; EMPTY = the explicit wildcard), the "
        "matching rules (a pinned subscription never matches a "
        "zero-id global scope), subscriptions stored SORTED by "
        "(subscriberId, order) so the canonical delivery order "
        "(publication order, then ascending subscriberId, same-"
        "subscriber subscriptions in registration order) is a pure "
        "function of the sequence; publish validates through the ONE "
        "record path and an invalid record queues nothing. Acceptance "
        "locked: 500 routing fixtures deliver to 100% of the matching "
        "subscribers and nobody else, the delivery order is identical "
        "across 20 runs, 0 deliveries to a non-matching scope.",
        "P04-RV-12 found and closed ONE real test-design defect: the "
        "original 500-fixture scenario appended all events before one "
        "dispatch, so every subscriber also saw every LATER matching "
        "event and the expected set was wrong (12640 vs 224) — the "
        "committed design pins each fixture to ONE unique entity id, "
        "making the expected match a function of the construction "
        "flags alone.",
        "",
    ),
    "WBS-036026": (
        "TC-0093 green in repo suite (2 tests, tests/events/api.intake."
        "test.ts) + src/events/api/intake.ts: the domain event intake "
        "— total over unknown input (every call returns an acceptance "
        "with the allocated ordinal + the normalised envelope, or a "
        "rejection with a NAMED EVT-INTAKE-* reason code), the "
        "append-only rejection ledger records every rejection with its "
        "code and a best-effort envelope summary, and the allocator "
        "refusal maps onto EVT-INTAKE-ALLOCATOR. Zero silent drops by "
        "construction: accepted + rejected === calls (asserted). "
        "Acceptance locked: 30 valid envelopes accepted 100% with "
        "deterministic ordinals (replayed identically), 20 invalid "
        "envelopes rejected 100% with reason codes (unknown categories "
        "included), the ledger holds every rejection in order.",
        "P04-RV-12 PASS.",
        "",
    ),
    "WBS-036027": (
        "TC-0094 green in repo suite (5 tests, tests/events/api."
        "observer-filter.test.ts) + src/events/api/observer-filter."
        "ts: the observer-relative feed filter — visibility of an "
        "entry keyed by country is EXACTLY queryKnowledgeView of that "
        "subject through the KNW public anchor (the information rules "
        "stay owned by KNW; the filter adds none, the same boundary "
        "as the AIC adapter), entries without a country key are "
        "world-public (edge case 8), and the ONE EVT-owned rule is "
        "the sensitivity hook: blocked content never enters a feed "
        "while the archive record stays complete. Acceptance locked: "
        "100% of 50 out-of-view events hidden, 0 wrongly hidden "
        "across 10 observers' feeds (order preserved), the reveal "
        "within 1 day of the KNW reveal in 20 fixtures (before/at/"
        "after checked — the as-of-day query reveals the SAME day), "
        "the read-only sweep leaves the store image bit-identical "
        "across 3x60 point-lookup queries.",
        "P04-RV-12 found and closed ONE bring-up finding: the first "
        "fixture generation accidentally let an observer hold a "
        "knowledge record about ITSELF (the KNW self-record edge "
        "case) — the subject ids are now offset from the observer id "
        "space.",
        "",
    ),
    "WBS-036028": (
        "TC-0090 green in repo suite (5 tests, tests/events/ids.alloc."
        "test.ts) + src/events/ids/alloc.ts: the per-run ordinal "
        "allocator — the unique monotonic u64 ordinals 1, 2, 3, ... in "
        "allocation order ('deterministic allocation in ID order': "
        "the emission order is deterministic given the seed, ADR-0004 "
        "DET-R2, and the counter turns it into the ordinal sequence; "
        "0 is the reserved no-reference value). The world seed BINDS "
        "THE RUN, honestly documented: the state image carries it and "
        "restoreEventSeqAllocator(expectedSeed, state) REFUSES a "
        "foreign-run image with EVT-ID-SEED-MISMATCH — the seed never "
        "scrambles ordinals (a scrambled counter would not be an "
        "ordinal). No wall-clock, no entropy (the events tree lints "
        "clean under LINT-DET-DATE/LINT-DET-RAND). Acceptance locked: "
        "same seed -> identical 10000 ordinals in 20 of 20 runs "
        "(unique, monotonic, from 1), the state round-trips "
        "JSON-safely and CONTINUES the run exactly, invalid seeds "
        "and malformed images reject with named errors.",
        "P04-RV-12 PASS: the seed's role was written down explicitly "
        "(run identity via the seed-bound state image, reproducibility "
        "through the deterministic emission order) so the acceptance "
        "wording 'using the world seed' cannot be read as a "
        "seed-scrambled counter.",
        "",
    ),
    "WBS-036029": (
        "TC-0091 green in repo suite (2 tests, tests/events/archive."
        "append.property.test.ts): the append-only property run — "
        "10000 random operation sequences of append, append-duplicate, "
        "update and delete against the real archive with an "
        "append-only model compared after EVERY operation (count + "
        "canonical image + point reads); only appends persist. The "
        "mutation sanity: 5 seeded corruption paths (unfrozen storage, "
        "live interior array, duplicate acceptance, read reordering, "
        "silent append drop) each FAIL the property — the test detects "
        "every injected update/delete path, run through the seed-"
        "logged fast-check wrapper.",
        "P04-RV-12 PASS: the mutation matrix covers the two write "
        "paths of the acceptance (update, delete) plus three "
        "integrity paths (uniqueness, order, no-loss).",
        "",
    ),
    "WBS-036030": (
        "TC-0095 green in repo suite (3 tests, tests/events/anchors."
        "test.ts) + src/events/api/index.ts: the EVT.API anchor "
        "record — EXACTLY 3 public groups (intake / bus / feed), 3 of "
        "3 linked tasks closed (036025/036026/036027), the "
        "EVT_API_VERSION = 1 stamp, and the package surface audit: "
        "the full contract set present (40+ exports across the schema "
        "+ API anchors) with ZERO forbidden exports (no domain-state "
        "writer, no ground-truth accessor — the spec's dependency "
        "direction).",
        "P04-RV-12 PASS.",
        "",
    ),
    "WBS-036031": (
        "docs/modules/evt-api.md: the EVT API module document — the "
        "two anchors and the 3 public API groups table with entry "
        "points and owner tasks, the envelope contract (the 5 fields, "
        "the 10-domain signed catalogue with the WAR condition, the "
        "zero-silent-drop intake and the rejection ledger), the "
        "subscription rules (the 3-part filter, the wildcard "
        "semantics, the canonical delivery order), the feed rules "
        "(the KNW-owned information rules, the blocked-content rule, "
        "the reveal latency, the read-only sweep), the append-only/"
        "determinism rules and TWO worked examples (a DIP war-"
        "declaration emission through the intake; the news pipeline "
        "subscribing + the player feed filtering). Acceptance locked: "
        "the document covers 3 API groups, the envelope and 2 "
        "examples; the 13-item block checklist is 100% checked with "
        "0 open markers; the doc link checker passes (223 internal "
        "references, 0 broken).",
        "P04-RV-12 found and closed ONE bring-up finding: the first "
        "draft's backticked path for the property-test file was "
        "repo-relative and missed its package prefix — the link "
        "checker caught it (1 broken) and the committed doc re-ran "
        "green.",
        "",
    ),
}

CHANGELOG = (
    "CHG-027",
    "2026-12-28",
    "v1.17",
    "Wave completion",
    "P04 wave 12 — the EVT block (WBS-036019..036031, 13 tasks): the "
    "event record schema (the spec's 17-row field table = 18 physical "
    "fields, closed category/scope/lifecycle/sensitivity tables, "
    "range validators, the anti-scripting causeRefs rule, 40/20 "
    "fixtures), the causal link index with the always-on anti-cycle "
    "guard (exactly 3 typed kinds normalised onto one causal DAG, "
    "20/20 cycle/acyclic fixtures + a 1000-case property run), the "
    "append-only world archive (no update/delete on the surface, "
    "deep-frozen structural copies, unique monotonic ordinals, "
    "corrections pointing at earlier records, 20/20/20 fixtures + "
    "the 1000-record no-loss write), the 5-field domain emission "
    "envelope with the 10-domain signed sender catalogue (WAR "
    "pending its spec freeze), the multi-resolution series records "
    "with the mandatory disclosure pair and the OHLC/no-trade rules, "
    "the deterministic ordinal allocator (identical 10000 ids in "
    "20/20 runs, the seed-bound state image refusing foreign runs), "
    "the EVT.SCHEMA anchor with the recorded serializer contract "
    "version 1, the category/scope-routed event bus (500 routing "
    "fixtures, the canonical per-day delivery order identical across "
    "20 runs), the zero-silent-drop domain intake (30/20 fixtures, "
    "the append-only rejection ledger), the observer-relative feed "
    "filter over KNW views (50 out-of-view events hidden, 0 wrongly "
    "hidden across 10 observers, reveal within 1 day, blocked "
    "content never feeds), the EVT.API anchor with exactly 3 public "
    "groups and the module document. 45 new tests in 11 suites "
    "(TC-0085..TC-0095); verify 6-stage green in 3 consecutive runs; "
    "sim-core coverage 91.4 lines / 84.5 branches (gate 80/70); "
    "sim-core total 435 tests in 75 files (0 skipped). Review "
    "P04-RV-12 closed two real code defects (the bigint-crash in "
    "validator error messages — an error message must never itself "
    "throw; the live-interior-array leak of EventArchive.entries()) "
    "plus three bring-up findings (the dead MISSING-FIELD paths in "
    "the link/bus shape checks; the bus 500-fixture cumulative-"
    "subscription design; the self-record collision in the observer "
    "fixtures) and ONE ledger repair: the CHG-025/CHG-026 changelog "
    "rows were 6-cell appends against the 9-column header and sat in "
    "the wrong columns — both rows are rewritten into the aligned "
    "format by this update. P04 now stands at 83/83: the phase's "
    "task list is COMPLETE.",
    "WBS-036019, WBS-036020, WBS-036021, WBS-036022, WBS-036023, "
    "WBS-036024, WBS-036025, WBS-036026, WBS-036027, WBS-036028, "
    "WBS-036029, WBS-036030, WBS-036031",
    "P04/EVT: the simulation core now has its event engine — the "
    "record/link/archive/envelope/series contracts with the recorded "
    "serializer contract (chunk 35 of the SAV container binds to it "
    "in P25), the deterministic ordinal allocation, the routed bus "
    "and the KNW-views-only feed path that the AIC reactive layer "
    "and the UIX news panels consume. With this block P04 (the "
    "simulation core and data model phase) reaches 83/83 — the next "
    "phase is P05. The 2 remaining P02 tasks still need the "
    "reference Windows machine.",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
)

# the misaligned CHG-025/026 rows, rewritten into the 9-column format
# (the cells they DID carry, re-seated into their proper columns)
REPAIRS = {
    "CHG-025": (
        "2026-12-28",
        "v1.15",
        "Wave completion",
    ),
    "CHG-026": (
        "2026-12-28",
        "v1.16",
        "Wave completion",
    ),
}


def main():
    wb = openpyxl.load_workbook(WB)
    wm = wb["02_WBS_MASTER"]
    rows = list(wm.iter_rows())
    hdr = [str(c.value or "").split("\n")[0] for c in rows[0]]
    idx_wbs = hdr.index("WBS ID")
    idx_status = hdr.index("Status")
    idx_done = hdr.index("Done")
    idx_evidence = hdr.index("Evidence (yours)")
    idx_review = hdr.index("Independent review")
    idx_problems = hdr.index("Problems (yours)")

    updated = 0
    for r in rows[1:]:
        wbs = str(r[idx_wbs].value or "")
        if wbs in EVIDENCE:
            evidence, review, problems = EVIDENCE[wbs]
            r[idx_status].value = "☑ COMPLETED & VERIFIED"
            r[idx_done].value = "☑"
            r[idx_evidence].value = evidence
            if review:
                r[idx_review].value = f"☑ {review}"
            if problems:
                r[idx_problems].value = problems
            updated += 1
    assert updated == 13, f"expected 13 task rows updated, got {updated}"

    cl = wb["12_CHANGELOG"]
    cl_rows = list(cl.iter_rows())
    cl_hdr = [str(c.value or "").split("\n")[0] for c in cl_rows[0]]
    cl_idx_id = cl_hdr.index("Change ID")
    repaired = 0
    for r in cl_rows[1:]:
        change_id = str(r[cl_idx_id].value or "")
        if change_id in REPAIRS:
            date, version, kind = REPAIRS[change_id]
            # the misaligned row's cells A..F currently hold:
            # id, description, affected, reason, by, status
            description = r[cl_idx_id + 1].value
            affected = r[cl_idx_id + 2].value
            reason = r[cl_idx_id + 3].value
            by = r[cl_idx_id + 4].value
            status = r[cl_idx_id + 5].value
            # re-seat into the 9-column format
            for i in range(9):
                r[cl_idx_id + i].value = None
            r[cl_idx_id + 0].value = change_id
            r[cl_idx_id + 1].value = date
            r[cl_idx_id + 2].value = version
            r[cl_idx_id + 3].value = kind
            r[cl_idx_id + 4].value = description
            r[cl_idx_id + 5].value = affected
            r[cl_idx_id + 6].value = reason
            r[cl_idx_id + 7].value = by
            r[cl_idx_id + 8].value = status
            repaired += 1
    assert repaired == 2, f"expected 2 changelog repairs (CHG-025/026), got {repaired}"

    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-025/026 repaired (column alignment); CHG-027 appended")


if __name__ == "__main__":
    main()
