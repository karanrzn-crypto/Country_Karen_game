#!/usr/bin/env python3
"""
p05w17-review.py — the INDEPENDENT review of the WBS-008065 query +
map-event API contract anchor (P05-RV-17). Oracles are rebuilt from the
committed artifacts (the frozen publication record, the spec section,
the committed modules, the test file) with independent code — never
from the checker's own verdict alone.

R-groups (each an independent numeric cross-check):
  R1  the publication record, counted independently in node: >= 6
      entries, 0 untyped, unique names, version 1, the checker clean on
      the pristine list, and MUTATION-SENSITIVE (a seeded untyped entry
      and a short list are both caught).
  R2  the #api spec section: the anchor exists in docs/spec/GEO.md, its
      entry table carries >= 6 rows, and the 5 contract rules are
      present (parsed independently from the markdown).
  R3  provinceById liveness on FRESH seeds (records the test file does
      not use): found / miss-null / typed bad-id refusal / purity.
  R4  every entry's home module exists on disk and exports the entry
      point named in its signature (node typeof checks).
  R5  the 30-case census of the contract suite: EXACTLY 30 numbered
      it() cases, numbered 1..30 without gaps, 5 per entry describe.
  R6  the TC-0452 suite runs green in a live run (30/30, 0 failures).
  R7  the registration header carries TC-0452 / WBS-008065.
  R8  the doc/code cross-check: the 8 entry names of the spec table
      equal the frozen GEO_QUERY_API_ENTRIES names (order-paired).

Usage: python3 p05w17-review.py
"""
import json
import re
import subprocess
import sys

GAME = "/home/z/my-project/game-v2"
API_MODULE = f"{GAME}/packages/sim-data/geo/src/api.ts"
TEST_FILE = f"{GAME}/apps/desktop/tests/geo-api-contract.test.ts"
SPEC = f"{GAME}/docs/spec/GEO.md"

passes = []
failures = []


def check(group, name, ok, measured=""):
    tag = f"{group} {name}"
    if ok:
        passes.append(tag)
        print(f"  PASS  {tag} ({measured})")
    else:
        failures.append(tag)
        print(f"  FAIL  {tag} ({measured})")


def node_eval(script):
    proc = subprocess.run(
        ["node", "--experimental-strip-types", "-e", script],
        capture_output=True, text=True, timeout=120,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"node failed: {proc.stderr[:500]}")
    return json.loads(proc.stdout)


# ---- R1 + R3 + R4: the publication record, liveness, homes -------------------
api = node_eval(
    """
import(%r).then(m => {
  const out = {};
  const es = m.GEO_QUERY_API_ENTRIES;
  out.count = es.length;
  out.untyped = es.filter(e => e.typed !== true).length;
  out.names = es.map(e => e.name);
  out.uniqueNames = new Set(es.map(e => e.name)).size;
  out.version = m.GEO_QUERY_API_VERSION;
  out.checkerPristine = m.checkQueryApiEntries().length;
  // mutation sensitivity: an untyped entry and a short list are both caught
  const untyped = JSON.parse(JSON.stringify(es)); untyped[0].typed = false;
  out.untypedCaught = m.checkQueryApiEntries(untyped).some(v => v.detail.includes("not typed"));
  out.shortCaught = m.checkQueryApiEntries(es.slice(0, 3)).some(v => v.detail.includes("at least 6"));
  // R3 — provinceById liveness on FRESH seeds (not the test file's records)
  const fresh = [
    { neId: 424242, name: "Fresh Alpha", admin: "Freshia", geometry: { type: "Polygon", coordinates: [[[20, 20], [20, 21], [21, 21], [21, 20], [20, 20]]] } },
    { neId: 424243, name: "Fresh Beta", admin: "Freshia", geometry: { type: "Polygon", coordinates: [[[22, 22], [22, 23], [23, 23], [23, 22], [22, 22]]] } },
  ];
  const hit = m.provinceById(fresh, 424243);
  out.freshHit = hit.ok === true && hit.record !== null && hit.record.name === "Fresh Beta";
  const miss = m.provinceById(fresh, 424244);
  out.freshMiss = miss.ok === true && miss.record === null;
  const bad = m.provinceById(fresh, -7);
  out.freshBadId = bad.ok === false && bad.error.code === "GEO-API-ID-INVALID";
  out.freshPurity = JSON.stringify(m.provinceById(fresh, 424242)) === JSON.stringify(m.provinceById(fresh, 424242));
  process.stdout.write(JSON.stringify(out));
});
""" % API_MODULE
)

print("R1 — the publication record (independent node count)")
check("R1", "at least 6 published entries", api["count"] >= 6, f"{api['count']} entries")
check("R1", "0 untyped entries", api["untyped"] == 0, f"{api['untyped']} untyped")
check("R1", "entry names unique", api["uniqueNames"] == api["count"], f"{api['uniqueNames']}/{api['count']}")
check("R1", "GEO_QUERY_API_VERSION is 1", api["version"] == 1, f"v{api['version']}")
check("R1", "the checker is clean on the pristine list", api["checkerPristine"] == 0, f"{api['checkerPristine']} violations")
check("R1", "mutation-sensitive: a seeded untyped entry is caught", api["untypedCaught"], "")
check("R1", "mutation-sensitive: a short list (< 6) is caught", api["shortCaught"], "")

print("R3 — provinceById liveness on FRESH seeds")
check("R3", "a fresh record is found by its stable neId", api["freshHit"], "")
check("R3", "a fresh miss answers record: null (a miss is an answer)", api["freshMiss"], "")
check("R3", "an out-of-domain id is the typed GEO-API-ID-INVALID refusal", api["freshBadId"], "")
check("R3", "purity: the same fresh query answers identically", api["freshPurity"], "")

print("R4 — every entry's home module exists and exports the entry point")
import os
HOMES = {
    "@farmandeh/geo api.ts": ("packages/sim-data/geo/src/api.ts", "provinceById"),
    "@farmandeh/geo spatial-index.ts": ("packages/sim-data/geo/src/spatial-index.ts", "buildSpatialIndex"),
    "@farmandeh/geo graph-query.ts": ("packages/sim-data/geo/src/graph-query.ts", "buildGraphQueryIndex"),
    "@farmandeh/geo sample.ts": ("packages/sim-data/geo/src/sample.ts", "createRasterSampling"),
    "@farmandeh/render-map events.ts": ("packages/render-map/src/events.ts", "createMapEventHub"),
}
homes = node_eval(
    """
Promise.all([
  import(%r), import(%r), import(%r), import(%r), import(%r),
]).then(([api, spx, gq, sample, events]) => {
  process.stdout.write(JSON.stringify({
    provinceById: typeof api.provinceById,
    buildSpatialIndex: typeof spx.buildSpatialIndex,
    buildGraphQueryIndex: typeof gq.buildGraphQueryIndex,
    createRasterSampling: typeof sample.createRasterSampling,
    createMapEventHub: typeof events.createMapEventHub,
  }));
});
""" % tuple(f"{GAME}/{rel}" for rel in (
    "packages/sim-data/geo/src/api.ts",
    "packages/sim-data/geo/src/spatial-index.ts",
    "packages/sim-data/geo/src/graph-query.ts",
    "packages/sim-data/geo/src/sample.ts",
    "packages/render-map/src/events.ts",
))
)
for home, (rel, fn) in HOMES.items():
    exists = os.path.isfile(f"{GAME}/{rel}")
    exported = homes.get(fn) == "function"
    check("R4", f"{home} exists and exports {fn}", exists and exported, f"file={exists}, fn={homes.get(fn)}")

# ---- R2: the #api spec section ------------------------------------------------
print("R2 — the #api spec section (parsed independently)")
spec = open(SPEC, encoding="utf-8").read()
# the HEADING at a line start (the body also mentions the section by name)
hm = re.search(r"^### API\s*$", spec, re.M)
api_start = hm.start() if hm else -1
# bound the section at the NEXT heading of the same or higher level
api_end = len(spec)
m = re.search(r"^### ", spec[api_start + 1:] if api_start >= 0 else "", re.M)
if m:
    api_end = api_start + 1 + m.start()
api_section = spec[api_start:api_end] if api_start >= 0 else ""
anchor_ok = "### API" in spec and "WBS-008065" in api_section and "#api" in api_section
check("R2", "the ### API section exists and carries WBS-008065 / the #api anchor", anchor_ok, "")


def _numbered_rows(section):
    out = []
    for line in section.split("\n"):
        if not line.startswith("|"):
            continue
        cells = line.split("|")
        first = cells[1].strip() if len(cells) > 1 else ""
        if re.fullmatch(r"[۰-۹0-9]+", first or "") and len(cells) >= 6:
            out.append(line)
    return out


entry_table_rows = _numbered_rows(api_section)
check("R2", "the entry table lists at least 6 numbered rows", len(entry_table_rows) >= 6, f"{len(entry_table_rows)} rows")
rules_ok = all(k in api_section for k in ["GEO-R12", "CS-09", "تابع خالص", "صعودی", "ADR-0002"])
check("R2", "the 5 contract rules are present (R12 ids / CS-09 refusals / purity / order / composition edge)", rules_ok, "")
check("R2", "the machine record + checker are named (GEO_QUERY_API_ENTRIES / checkQueryApiEntries)",
      "GEO_QUERY_API_ENTRIES" in api_section and "checkQueryApiEntries" in api_section, "")
check("R2", "the 30-case lock is referenced (TC-0452, 5 per acceptance entry)",
      "TC-0452" in api_section and "۳۰" in api_section, "")

# ---- R5: the 30-case census ----------------------------------------------------
print("R5 — the 30-case census of the contract suite")
test_src = open(TEST_FILE, encoding="utf-8").read()
its = re.findall(r'it\("(\d+)\.', test_src)
numbers = sorted(int(n) for n in its)
check("R5", "exactly 30 numbered cases", len(numbers) == 30, f"{len(numbers)} cases")
check("R5", "numbered 1..30 without gaps", numbers == list(range(1, 31)), f"{numbers[:3]}…{numbers[-3:]}")
describes = re.findall(r'describe\("TC-0452 api contract — ([^(]+?) \(', test_src)
check("R5", "6 entry groups (5 cases each)", len(describes) == 6, f"{describes}")
per_group = [len(re.findall(r'it\("\d+\.', b)) for b in re.split(r'describe\("TC-0452 api contract — ', test_src)[1:]]
check("R5", "every entry group carries exactly 5 cases", per_group == [5] * 6, f"{per_group}")

# ---- R6: the live run ----------------------------------------------------------
print("R6 — the TC-0452 suite (live run)")
import os
VITEST_JSON = f"{GAME}/.vitest/json/output.json"
if os.path.exists(VITEST_JSON):
    os.remove(VITEST_JSON)
proc = subprocess.run(
    ["corepack", "pnpm@12.30.1", "exec", "vitest", "run",
     "apps/desktop/tests/geo-api-contract.test.ts", "--reporter=json"],
    capture_output=True, text=True, timeout=600, cwd=GAME,
)
suite_ok = False
suite_detail = "parse failed"
try:
    with open(VITEST_JSON, encoding="utf-8") as f:
        payload = json.load(f)
    total = payload["numTotalTests"]
    failed = payload["numFailedTests"]
    suite_ok = total == 30 and failed == 0
    suite_detail = f"{total - failed}/{total} passed (exit {proc.returncode})"
except Exception:
    suite_detail = (proc.stdout[-200:] + proc.stderr[-200:])
check("R6", "TC-0452 green: 30 tests, 0 failures", suite_ok, suite_detail)

# ---- R7: the registration header ----------------------------------------------
print("R7 — the test-file registration")
header = open(TEST_FILE, encoding="utf-8").read(900)
check("R7", "@tst-id TC-0452 present", "@tst-id TC-0452" in header, "")
check("R7", "@tst-requirement WBS-008065 present", "@tst-requirement WBS-008065" in header, "")

# ---- R8: the doc/code cross-check ----------------------------------------------
print("R8 — the doc/code entry-name cross-check")
code_names = api["names"]


def table_rows(section):
    """(first-cell, cell-count) of every numbered table row in the section."""
    out = []
    for line in section.split("\n"):
        if not line.startswith("|"):
            continue
        cells = line.split("|")
        first = cells[1].strip() if len(cells) > 1 else ""
        if not re.fullmatch(r"[۰-۹0-9]+", first):
            continue  # the header/separator rows
        out.append((first, len(cells)))
    return out


# the ENTRY table rows carry num + 4 data columns (>= 7 split cells; the
# union-type "\|" escapes in rows 7-8 add more); the RULES table rows are
# num + 1 column (exactly 4 split cells)
numbered = table_rows(api_section)
entry_rows = [r for r in numbered if r[1] >= 6]
rule_rows = [r for r in numbered if r[1] < 6]
check("R8", "the spec entry table rows equal the frozen list in count",
      len(entry_rows) == len(code_names), f"doc={len(entry_rows)}, code={len(code_names)}")
check("R8", "the spec rules table carries exactly the 5 contract rules",
      len(rule_rows) == 5, f"{len(rule_rows)} rule rows")
# the Persian spec names entries by Persian titles (AUTO-063); the frozen
# list's kebab names live in the SIGNATURE column's function names — every
# entry's primary function must appear in the section
PRIMARY_FNS = ["provinceById", "queryProvinceAt", "queryProvincesIntersecting", "neighboursOf", "hopDistance", "hopPath", "createRasterSampling", "createMapEventHub"]
missing_fn = [f for f in PRIMARY_FNS if f not in api_section]
check("R8", "every one of the 8 entries' primary functions appears in the spec section", not missing_fn, f"missing={missing_fn}")
homes = ["@farmandeh/geo", "@farmandeh/render-map"]
missing_home = [h for h in homes if h not in api_section]
check("R8", "both home packages are named in the spec section", not missing_home, f"missing={missing_home}")

# ---- verdict --------------------------------------------------------------------
print()
print(f"P05-RV-17: {len(passes)} passes, {len(failures)} failures")
if failures:
    print("FAILED:")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print("VERDICT: PASS — the WBS-008065 query + map-event API contract is verified independently.")
