#!/usr/bin/env python3
# wave7_close.py — P05 wave 7 workbook flip: WBS-008055/008039/008038/008062/008041
# -> COMPLETED & VERIFIED, TC-0431..TC-0435 registrations in 10_TEST_CATALOG,
# CHG-034 in 12_CHANGELOG.
from openpyxl import load_workbook

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
wb = load_workbook(PATH, data_only=False)

# ---------------------------------------------------------------- helpers --
def header_cols(ws):
    for row in ws.iter_rows(min_row=1, max_row=6):
        if any(isinstance(c.value, str) and str(c.value).startswith("WBS ID") for c in row):
            return {str(c.value).split()[0]: c.column for c in row if c.value}
    raise RuntimeError("header not found in " + ws.title)

ws = wb["02_WBS_MASTER"]
cols = header_cols(ws)

EVIDENCE = {
    "WBS-008055": (
        "TC-0431 green in repo suite (9 tests, packages/sim-data/geo/tests/schema.test.ts) + src/schema.ts: the frozen, "
        "versioned GEO record schema — the consolidated document over the province / settlement / border record shapes "
        "with GEO_SCHEMA_VERSION + one version constant per record type (PROVINCE/SETTLEMENT/BORDER_RECORD_VERSION, the "
        "single source serialize.ts stamps into payloads). 0 UNTYPED FIELDS: every field of the document carries an "
        "explicit type descriptor (primitive/nullable/array/enum/object/geometry/tuple) and checkSchemaDocument walks it "
        "returning zero violations; the checker itself is mutation-tested (a seeded untyped field, an empty enum, a "
        "duplicate field name and a missing record type are each caught). The uniform validator behind ONE typed envelope: "
        "REJECTS 30/30 seeded invalid records (10 per kind — every rule family: bad ids, empty names, wrong admin type, "
        "open/degenerate geometry, wrong envelope, both/neither geometry, parent 0/2+, POP/URB ownership, bad flags, "
        "incomplete source, bad confidence) each naming kind + record id + rule; ACCEPTS 30/30 valid (10 per kind) with "
        "kind + version stamped. The version gate: a row carrying recordVersion/schemaVersion equal to the frozen version "
        "passes; a foreign version (0/2/3/99/-1/1.5/'1'/null/'2'/NaN — 10 of 10) is the typed GEO-SCHEMA-VERSION-UNKNOWN "
        "refusal BEFORE body validation; unknown kinds are GEO-SCHEMA-KIND-UNKNOWN. IN-WAVE HARDENING: the settlement "
        "validator's null point / null footprint / null flags used to crash (raw TypeError) — now typed GEO-SET-* "
        "refusals, locked in this suite because the consolidated gate feeds untrusted rows."
    ),
    "WBS-008039": (
        "TC-0432 green in repo suite (12 tests, packages/sim-data/geo/tests/serialize.test.ts) + src/serialize.ts: the "
        "byte-stable payload serializer of the MUTABLE geo state, in the SAV chunk shape (u32 LE version prefix + "
        "canonical UTF-8 JSON body) WITHOUT importing SAV — the geo package stays a leaf (ADR-0002 matrix geo -> none). "
        "serializeTerritoryLayers/deserializeTerritoryLayers (the per-province legal/controller/claimant layers, "
        "WBS-008026 records; canonical form ASCENDING provinceId) and serializeMappingLedger/deserializeMappingLedger "
        "(the split/merge/transfer lifecycle ledger, WBS-008017 records; mappingId order + the GEO.007 never-recycle "
        "cross-history check enforced ON LOAD). ROUND-TRIP: the committed dataset's 4,589 province records (>= the "
        "acceptance's 4,500) survive with 0 field differences; hand-built edge records (none values, claims, occupied) "
        "round-trip identically; the ledger round-trips byte-identically. VERSION FIELD: present in 100% of serialized "
        "payloads (the u32 prefix read equal to the frozen version on a 20-batch sweep + the full dataset + the empty "
        "batch, both payload families); decoding an UNKNOWN version fails with the typed GEO-SER-VERSION-UNKNOWN in "
        "10/10 seeded cases (0/2/3/4/99/1e3/65536/2^32-1/2^32-2/123456789). Byte stability: repeated serialisation and "
        "an out-of-order input give identical bytes. Typed refusals: GEO-SER-TRUNCATED (<4 bytes), GEO-SER-BODY-INVALID "
        "(non-JSON / non-object / missing array), GEO-SER-RECORD-INVALID (a record failing the WBS-008026 gate, e.g. "
        "duplicate claimant), GEO-SER-LEDGER-INVALID (recycled id / missing nextMappingId / non-ascending mappingIds). "
        "PLUS the structurally SAV-compatible chunk registrations (GEO/territory-layers + GEO/id-mapping: the six "
        "registry fields + the serialize/reconstruct appendix) whose reconstruct re-validates BEFORE the sink runs — "
        "the composition hooks the WBS-008062 integration drives against a real SaveRegistry."
    ),
    "WBS-008038": (
        "TC-0433 green in repo suite (4 tests, packages/sim-data/geo/tests/id-stability.golden.test.ts): the golden "
        "replay of province ID stability — a FIXED, seeded 50-event sequence (seed logged; splits with exact sum-1 "
        "integer-millionth share weights, absorption merges, balanced merges and identity-keeping transfers; other "
        "scenario sequences deliberately not included) applied to the WBS-008017 allocator + mapping writer. The ID "
        "MAPPING HASH (fnv1a32 over the canonical ledger payload body of serialize.ts) matches the STORED GOLDEN "
        "0x4a9fe5b3 and is identical in 20/20 repeated runs (byte-identical ledger payloads). 0 REUSED IDs across the "
        "fixture: checkMappingConsistency clean, every issued id unique (monotonic counters), no retired id re-issued "
        "(retired vs live sets disjoint, every retired id once-issued). THE MUTATION CHECK: reordering the event "
        "sequence (swapping the first adjacent same-type pair — both orders provably valid) changes the mapping hash "
        "and the ledger bytes, so the golden cannot pass on order-insensitive hashing."
    ),
    "WBS-008062": (
        "TC-0434 green in repo suite (3 tests, packages/sim-data/geo/tests/save-roundtrip.test.ts): the integration "
        "test that writes the GEO records through SAV.API into a real save container and reloads them — the two GEO "
        "chunk registrations built by the LEAF geo package (WBS-008039) feed a REAL SaveRegistry + SaveApi "
        "(@farmandeh/sim-core consumed from the root workspace link, the established domain-test pattern of "
        "@farmandeh/test-utils; geo/src stays leaf) with the real deflate-6 codec and the in-memory host adapter. "
        "ROUND-TRIP: 4,589 province records (>= the acceptance's 4,500) and their 3 layer fields + the mapping ledger "
        "survive save -> load with 0 field differences and an IDENTICAL state hash (the kernel's canonical FNV-1a-64 "
        "over both payloads) in 10/10 runs; two saves of the same state are byte-identical (deterministic container). "
        "CORRUPTION: a 1-byte corruption of the slot file at 10 distinct seeded positions (deep inside the trailing "
        "chunk payload region) is detected by the container's checksums in 10/10 cases — CorruptInputError at the "
        "boundary and the sink NEVER receives a partially verified image. Save-corruption/recovery SCENARIOS remain "
        "SAV.ST's scope and are deliberately not modelled here."
    ),
    "WBS-008041": (
        "TC-0435 green in repo suite (6 tests, packages/tools/geo/tests/diagnostics.test.ts) + the 14th workspace "
        "member @farmandeh/geotools (ADR-0002 amendment 2026-12-29; dev-only tool with exactly one product edge "
        "geotools -> geo; pnpm-workspace/check-workspace/dependency-cruiser 163 rules/boundary fixtures 5+4/verify "
        "type-check all amended and green): the machine-readable GEO diagnostics report (farmandeh/geo-diagnostics@1) "
        "listing province count, per-tier geometry size in MB (2 decimals, measured), the topology validation error "
        "counts (per typed GEO-TOPO-* code + edge totals) and the adjacency statistics (edges, islands, enclosures, "
        "shared-border extremes) — interactive dashboards deliberately excluded. FIXED SHAPE: every field present on "
        "every run (0 missing fields; a field may be 0, never absent — machine-checked by a shape walker incl. the "
        "empty-sources case) and NO timestamps/environment data, so 3/3 repeated runs give the byte-identical report "
        "(synthetic fixtures 3/3 + the committed dataset re-generation + 3/3 fresh CLI runs byte-equal to the committed "
        "data/geo/reports/diagnostics.json artifact). DATASET LOCKS: 4,589 provinces; the 71 documented Natural Earth "
        "gaps with 0 overlaps and 8,497 rings; 10,769 adjacency edges / 261 islands (the WBS-008021 locks); per-tier "
        "MB cross-checked against the INDEPENDENT committed lod-tiers report (4/4 rows equal; sizes monotonic). The "
        "generator is a PURE function of loaded sources; the manifest-sha256-verified loader and the CLI command live "
        "in loader.ts/cli.ts. The CLI spawn skips under coverage instrumentation (FARMANDEH_COVERAGE, the PB "
        "microbenchmark precedent — the child process re-loads the full dataset and OOM-kills the worker under "
        "instrumentation); it runs uninstrumented on the fast stage and 3x fresh in the P05-RV-7 review."
    ),
}

INDEPENDENT = {
    "WBS-008055": (
        "☑ P05-RV-7 PASS (R1): an independent walk of the frozen document (64 typed field descriptors, 0 untyped), the "
        "3 version constants consistent, checkSchemaDocument zero violations; a pass-through probe — 30/30 seeded "
        "invalid rows surface the UNDERLYING validator's code inside the gate's detail (the gate wraps, never "
        "swallows) and 30/30 valid rows pass gate and underlying validator alike."
    ),
    "WBS-008039": (
        "☑ P05-RV-7 PASS (R2): an independent 4,589-record round trip with a DIFFERENT generator (xorshift32, not "
        "mulberry32) — 0 field differences; byte stability under reversed re-serialisation; the u32 version prefix "
        "read independently (=1); 10/10 foreign versions refused typed; the ledger round trip byte-identical on an "
        "independent 12-split writer sequence."
    ),
    "WBS-008038": (
        "☑ P05-RV-7 PASS (R3): the acceptance properties reproduced on a DIFFERENT seeded 50-event sequence (not the "
        "fixture's seed; xorshift32): 20/20 identical mapping hashes, 0 never-recycle violations, 75/75 issued ids "
        "unique — determinism and no-reuse hold beyond the golden fixture itself; plus the golden hash verified to be "
        "a stored literal (not computed at runtime) in the suite."
    ),
    "WBS-008062": (
        "☑ P05-RV-7 PASS (R4): an independent SAV integration with the RAW codec (no deflate) over an independently "
        "generated 4,589-record state — save -> load with 0 field differences, an sha256-based state hash (different "
        "from the suite's FNV-1a-64) identical before/after, and a 10-position 1-byte corruption sweep all detected "
        "at the boundary with the sink never running."
    ),
    "WBS-008041": (
        "☑ P05-RV-7 PASS (R5+R6): the committed diagnostics.json artifact re-derived number by number from the "
        "committed datasets (4,589 provinces, 71 gaps/0 overlaps, 10,769 edges, 261 islands, 4/4 tier rows vs the lod "
        "report, no timestamp/environment keys) and byte-compared against 3/3 fresh CLI runs; the 14th member wired "
        "everywhere (14 workspace members, 163 forbidden edges frozen, boundary fixtures 5+4 green, workspace check "
        "green)."
    ),
}

# ---------------------------------------------------------------- flip rows --
flipped = 0
for row in ws.iter_rows(min_row=2, max_row=ws.max_row):
    wbs = row[0].value
    if wbs in EVIDENCE:
        current = row[cols["Status"] - 1].value
        assert current and "NOT STARTED" in str(current), f"{wbs} unexpected status: {current}"
        row[cols["Status"] - 1].value = "☑ COMPLETED & VERIFIED"
        row[cols["Done"] - 1].value = "\u2611"
        row[cols["Evidence"] - 1].value = EVIDENCE[wbs]
        row[cols["Independent"] - 1].value = INDEPENDENT[wbs]
        flipped += 1
print("flipped:", flipped)
assert flipped == 5, "expected to flip exactly 5 rows"

# ------------------------------------------------------------ test catalog --
tc = wb["10_TEST_CATALOG"]
last_row = max(r[0].row for r in tc.iter_rows(min_row=2) if r[0].value)

TC_ROWS = [
    [
        "TC-0431", "WBS-008055", "GEO", "P05", "UT,DA",
        "The frozen, versioned GEO record schema: the consolidated document over the province/settlement/border "
        "shapes with per-record validators, version and kind gates (WBS-008055)",
        "unit+dataset: schema-document census (3 kinds, 1 version each, 0 untyped fields via checkSchemaDocument + 4 "
        "seeded document mutations), 30 valid + 30 invalid seeded records (10 per kind), the version gate (10 foreign "
        "versions + matching-version acceptance + the schemaVersion alias) and the kind gate",
        "document covers exactly 3 record kinds with integer versions >= 1 and 0 untyped fields (checker "
        "mutation-tested); 30/30 invalid records rejected typed (GEO-SCHEMA-RECORD-INVALID with kind + record id + "
        "rule) and 30/30 valid accepted with kind + version; 10/10 foreign recordVersion values refused with "
        "GEO-SCHEMA-VERSION-UNKNOWN before body validation; unknown kinds GEO-SCHEMA-KIND-UNKNOWN; the in-wave "
        "settlement null-geometry/null-flags hardening locked (typed refusals, never crashes)",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/schema.test.ts",
    ],
    [
        "TC-0432", "WBS-008039", "GEO", "P05", "UT,GR,DA",
        "The byte-stable GEO payload serializer: territory layers + id-mapping ledger as versioned canonical payloads "
        "with typed decode refusals and structurally SAV-compatible chunk registrations (WBS-008039)",
        "unit+golden+dataset: the committed-dataset 4,589-record round trip, hand-built edge records, byte-stability "
        "(repeated + reversed input), a 20-batch version-prefix sweep, 10 foreign versions per payload family, "
        "truncated/non-JSON/non-object/missing-array/invalid-record/invalid-ledger bodies, and the two chunk "
        "registrations (happy path + corrupt payload throwing before the sink)",
        "round trip 0 field differences over 4,589 records (ascending canonical order); version prefix present in "
        "100% of payloads (both families); 10/10 unknown versions refused with GEO-SER-VERSION-UNKNOWN; byte-identical "
        "re-serialisation; typed GEO-SER-TRUNCATED/BODY-INVALID/RECORD-INVALID/LEDGER-INVALID refusals incl. the "
        "never-recycle ledger check; registrations carry the six registry fields and gate corrupt payloads before the "
        "sink",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/serialize.test.ts",
    ],
    [
        "TC-0433", "WBS-008038", "GEO", "P05", "GR,PT",
        "Golden replay of province ID stability across 50 fixed split/merge/transfer events with a stored golden "
        "mapping hash and the reorder mutation check (WBS-008038)",
        "golden+property: the fixed seeded 50-event fixture (splits with exact sum-1 weights, absorption + balanced "
        "merges, identity transfers) over the WBS-008017 allocator + writer; 20 repeated replays; the uniqueness and "
        "never-recycle census; the adjacent same-type swap mutation",
        "mapping hash equals the stored golden 0x4a9fe5b3 and is identical in 20/20 runs (byte-identical ledger "
        "payloads); 0 reused IDs (checkMappingConsistency clean, all issued ids unique, retired never re-issued); the "
        "reordered sequence changes the hash and the bytes (the golden cannot pass on order-insensitive hashing)",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/id-stability.golden.test.ts",
    ],
    [
        "TC-0434", "WBS-008062", "GEO", "P05", "IT,GR,PT",
        "Save/load round-trip of the GEO records through the real SAV container: registry, deflate-6 codec, atomic "
        "in-memory adapter, state-hash compare and the 1-byte corruption sweep (WBS-008062)",
        "integration+golden+property: the two leaf-built GEO chunk registrations feed a real SaveRegistry + SaveApi "
        "(root workspace link, sim-core); 10 save->load runs over the 4,589-record state + ledger with per-record "
        "field compare, kernel FNV-1a-64 state hash and byte-stable file check; a 10-position 1-byte corruption sweep "
        "with the sink-never-runs assertion",
        "4,589 province records and their 3 layer fields + the mapping ledger round-trip with 0 field differences and "
        "an identical state hash in 10/10 runs; two saves of the same state byte-identical; 10/10 one-byte corruptions "
        "detected at the boundary (CorruptInputError) with the sink never receiving a partially verified image",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/save-roundtrip.test.ts",
    ],
    [
        "TC-0435", "WBS-008041", "GEO", "P05", "UT,LG,DA",
        "The GEO diagnostics report generator: province count, per-tier sizes in MB, topology validation errors and "
        "adjacency statistics in one machine-readable fixed-shape JSON report + the CLI command (WBS-008041)",
        "unit+runlog+dataset: synthetic fixtures (adjacent squares + island, open-ring damage, empty sources, a 20KB "
        "tier for the MB math), 3/3 determinism, the fixed-shape walker (0 missing fields); the committed-dataset "
        "locks (4,589 provinces, 71 gaps/0 overlaps/8,497 rings, 10,769 edges/261 islands, 4/4 tier rows vs the lod "
        "report, monotonic sizes, re-generation identical); the CLI command writing the same report (skipped under "
        "coverage instrumentation — the FARMANDEH_COVERAGE precedent; runs on the fast stage + 3x in P05-RV-7)",
        "every field of the fixed shape present on every run (0 missing fields, incl. empty sources); 3/3 repeated "
        "runs byte-identical (no timestamps/environment data); dataset locks hold; the tier sizes cross-check against "
        "the independent committed lod report (4/4) and the CLI output equals the in-process serialisation",
        "Y", "PASS", "2026-12-29", "packages/tools/geo/tests/diagnostics.test.ts",
    ],
]
for i, values in enumerate(TC_ROWS):
    r = last_row + 1 + i
    for j, v in enumerate(values):
        tc.cell(row=r, column=j + 1, value=v)
print("TC rows appended:", len(TC_ROWS), "at rows", last_row + 1, "..", last_row + len(TC_ROWS))

# ---------------------------------------------------------------- changelog --
ch = wb["12_CHANGELOG"]
last_ch = max(r[0].row for r in ch.iter_rows(min_row=2) if r[0].value)

CHG_034 = [
    "CHG-034",
    "2026-12-29",
    "v1.24",
    "Wave completion",
    "P05 wave 7 — the schema freeze + serializer block (WBS-008055, WBS-008039, WBS-008038, WBS-008062, WBS-008041 — "
    "5 tasks): the frozen versioned GEO record schema (the consolidated province/settlement/border document, one "
    "version field each, 0 untyped fields, uniform validator with version+kind gates; the settlement validator's "
    "null-geometry/null-flags crashes hardened into typed refusals in-wave), the byte-stable payload serializer in "
    "the SAV chunk shape (u32 version prefix + canonical JSON; territory layers in ascending provinceId canonical "
    "form + the id-mapping ledger with the never-recycle check enforced on load; structurally SAV-compatible chunk "
    "registrations so the leaf never imports SAV), the golden replay of province ID stability (50 fixed events, "
    "stored golden hash 0x4a9fe5b3, 20/20 identical, 0 reused ids, reorder mutation changes the hash), the SAV "
    "container round-trip integration (4,589 province layer records + ledger through a real SaveRegistry/SaveApi with "
    "deflate-6: 0 field differences, identical kernel FNV-1a-64 state hash in 10/10 runs, byte-identical saves, "
    "10/10 one-byte corruptions detected with the sink never running) and the GEO diagnostics report as the 14th "
    "workspace member @farmandeh/geotools (ADR-0002 amendment 2026-12-29: dev-only tool, one product edge geotools -> "
    "geo; fixed-shape JSON report of province count / per-tier MB / topology errors / adjacency stats, no "
    "timestamps, 3/3 byte-identical runs; committed data/geo/reports/diagnostics.json artifact). TC-0431..TC-0435 "
    "registered (34 tests); verify six-stage green (737 tests / 116 files, fast-test 254.4 s of the 10 min budget); "
    "the CLI spawn skips under coverage instrumentation (FARMANDEH_COVERAGE precedent — OOM under instrumentation, "
    "documented).",
    "WBS-008055, WBS-008039, WBS-008038, WBS-008062, WBS-008041",
    "P05/GEO: the record schema is frozen with validators, the mutable geo state now persists through the real SAV "
    "container with a byte-stable versioned payload, province ID stability has its golden replay, and the lab/build "
    "has its machine-readable diagnostics report. Next per the plan: the disputed-name alias table (WBS-008028), the "
    "raster cluster (WBS-008024/008025/008053), the 5 km candidate grid (WBS-008029) and the map layer/style API "
    "(WBS-008031).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_034):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-034 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
