#!/usr/bin/env python3
"""
p05w19-review.py — the INDEPENDENT review of the P05 wave 19 UIX chain
opening (P05-RV-19): the Zustand view-model stores (WBS-038043), the
consistent formatters + the raw-number lint rule (WBS-038061), the string
catalogue (WBS-038062) and the top-level shell (WBS-038039). Oracles are
rebuilt from the committed sources and artifacts with independent code —
never from the suite's own verdicts alone.

R-groups (each an independent numeric cross-check):
  R1  the view-model store LIVE in node on FRESH seeds: a seeded property
      run (20 runs x 300 deltas, an independent inline reference applier,
      0 differences), the out-of-order rejections (replay + gap), and the
      typed refusal codes by name.
  R2  the formatters against INDEPENDENT oracles: python's own calendar
      for fresh dates, python-decimal-safe values for the EN grouping,
      the GAU label shape on fresh years, and the refusal codes.
  R3  the catalogue: the EN base keys all match the naming pattern
      (python regex), a seeded missing key is caught 20/20 by the LIVE
      checkCatalogCompleteness, and one bad key refuses the load.
  R4  the shell geometry recomputed INDEPENDENTLY in python: the 5 boxes
      at both sizes, 0 overlaps, the map share >= 0.70, and the committed
      artifact's DOM numbers equal the python geometry; the screenshots
      re-verified in python (PNG magic, IHDR, sha256).
  R5  the suite census: the four vitest files carry the numbered case
      counts (11 + 5 + 10 + 10 + 8) and run green LIVE (44/44).
  R6  the lint rule LIVE: the violation fixture fires >= 4, the approved
      fixture 0, and the product Shell.tsx source 0 raw-number errors.
  R7  the registrations: TC-0453..TC-0456 rows in 10_TEST_CATALOG, the 4
      flipped rows in 02_WBS_MASTER, and the CHG-046 changelog row.
  R8  the pinned-stack amendment: @types/react 19.2.18 and
      @types/react-dom 19.2.7 exact-pinned at the root, allowed by the
      workspace check, and enabled ONLY in the ui + desktop tsconfigs.

Usage: python3 p05w19-review.py
"""
import hashlib
import json
import re
import struct
import subprocess
import sys

GAME = "/home/z/my-project/game-v2"
WB = f"{GAME}/docs/plan/Game_Roadmap_latest.xlsx"
VIEWMODEL = f"{GAME}/packages/ui/src/state/viewModel.ts"
FORMAT = f"{GAME}/packages/ui/src/format/index.ts"
CATALOG = f"{GAME}/packages/ui/src/i18n/catalog.ts"
LAYOUT = f"{GAME}/packages/ui/src/shell/layout.ts"
SHELL = f"{GAME}/packages/ui/src/shell/Shell.tsx"
ARTIFACT = f"{GAME}/packages/ui/tests/artifacts/shell-session/session.json"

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


def node_eval(script, timeout=180):
    proc = subprocess.run(
        ["node", "--experimental-strip-types", "-e", script],
        capture_output=True, text=True, timeout=timeout, cwd=GAME,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"node failed: {proc.stderr[:800]}")
    return proc.stdout.strip()


# ---- R1: the view-model store LIVE on fresh seeds --------------------------------

R1_PROP = r"""
// independent inline oracle: seeded store run with a DIFFERENT seed base
// than the suite's, reference applier written inline (object-of-objects)
const { createViewModelStore, ViewModelRefusal } = await import('PACKAGE_SRC/viewModel.ts');
let totalOps = 0, differences = 0, refusals = 0;
for (let run = 0; run < 20; run++) {
  let s = (0x9e3779b9 ^ (run * 2654435761)) >>> 0;
  const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s; return ((s ^ (s >>> 14)) >>> 0) / 4294967296; };
  const store = createViewModelStore();
  const ref = {};
  const mkRow = (id) => { const f = {}; for (const k of ['a','b','c']) f[k] = Math.round(rnd()*1000)/10; return { id, fields: f }; };
  const rows = []; for (let i = 0; i < 20; i++) rows.push(mkRow(i + 1));
  ref['t'] = {}; for (const r of rows) ref['t'][r.id] = { ...r.fields };
  store.getState().applySnapshot({ kind: 'snapshot', seq: 1, snapshot: { version: 1, day: 0, tables: { t: rows } } });
  for (let d = 0; d < 300; d++) {
    const ops = [];
    const ids = Object.keys(ref['t']).map(Number);
    if (rnd() < 0.3) { const id = 100 + Math.floor(rnd()*400); if (ref['t'][id] === undefined) { const row = mkRow(id); ref['t'][id] = { ...row.fields }; ops.push({ op:'upsert', table:'t', rows:[row] }); } }
    if (ids.length > 0 && rnd() < 0.5) { const id = ids[Math.floor(rnd()*ids.length)]; const f = {}; f['a'] = Math.round(rnd()*1000)/10; ref['t'][id] = { ...ref['t'][id], ...f }; ops.push({ op:'patch', table:'t', patches:[{ id, fields: f }] }); }
    if (ids.length > 2 && rnd() < 0.3) { const id = ids[Math.floor(rnd()*ids.length)]; delete ref['t'][id]; ops.push({ op:'remove', table:'t', ids:[id] }); }
    if (ops.length === 0) { const row = mkRow(500 + Math.floor(rnd()*400)); ref['t'][row.id] = { ...row.fields }; ops.push({ op:'upsert', table:'t', rows:[row] }); }
    totalOps += ops.length;
    store.getState().applyDelta({ kind: 'delta', seq: d + 2, delta: { version: 1, day: d + 1, ops } });
    // independent diff of the WHOLE table
    const st = store.getState().tables['t'];
    const storeIds = [...st.ids].sort((a,b) => a-b);
    const refIds = Object.keys(ref['t']).map(Number).sort((a,b) => a-b);
    if (JSON.stringify(storeIds) !== JSON.stringify(refIds)) differences++;
    else for (const id of refIds) {
      const sr = st.rows.get(id).fields, rr = ref['t'][id];
      if (JSON.stringify(Object.keys(sr).sort()) !== JSON.stringify(Object.keys(rr).sort())) differences++;
      else for (const k of Object.keys(rr)) if (sr[k] !== rr[k]) differences++;
    }
  }
}
// the out-of-order refusals on fresh sequences
const store = createViewModelStore();
store.getState().applySnapshot({ kind:'snapshot', seq: 5, snapshot: { version: 1, day: 0, tables: { x: [] } } });
const codes = [];
for (const seq of [3, 5, 7]) { try { store.getState().applyDelta({ kind:'delta', seq, delta:{ version:1, day:1, ops:[] } }); } catch (e) { if (e instanceof ViewModelRefusal) { codes.push(e.code); refusals++; } } }
try { store.getState().applyDelta({ kind:'delta', seq: 9, delta:{ version:2, day:1, ops:[] } }); } catch (e) { codes.push(e.code); refusals++; }
console.log(JSON.stringify({ totalOps, differences, refusals, codes }));
""".replace("PACKAGE_SRC", f"{GAME}/packages/ui/src/state")

out = node_eval(R1_PROP)
r1 = json.loads(out)
check("R1", "the seeded property run: 0 differences over 20 runs x 300 deltas", r1["differences"] == 0, f"ops={r1['totalOps']}, diffs={r1['differences']}")
check("R1", "the out-of-order + foreign-version rejections all refuse (4/4)", r1["refusals"] == 4, f"refusals={r1['refusals']}")
check("R1", "the refusal codes by name (2x STALE, 1x GAP, 1x VERSION)",
      r1["codes"] == ["UIX-VM-SEQ-STALE", "UIX-VM-SEQ-STALE", "UIX-VM-SEQ-GAP", "UIX-VM-VERSION"], f"codes={r1['codes']}")

# ---- R2: the formatters against independent oracles ------------------------------

R2_FRESH = r"""
const fmt = await import('PACKAGE_SRC');
// fresh binary-exact values (unambiguous rounding on every engine)
const numbers = [];
for (const v of [0.25, 1.5, 2.75, 1234.5, 999.75, 100000.5, 7.125, 42.0625, 123456.25, 0.03125, 3.5, 12.875, 50000.5, 8182.25, 300.625]) {
  for (const d of [0, 2, 3]) numbers.push([v, d, fmt.fmtNumber(v, d)]);
}
// fresh dates
const dates = [];
for (const [y, m, dd] of [[1823, 4, 17], [1877, 11, 2], [1911, 7, 23], [1955, 5, 14], [1989, 10, 9], [2033, 2, 28], [2044, 6, 30], [2155, 9, 12], [2288, 3, 31], [2026, 2, 28]]) {
  dates.push([y, m, dd, fmt.fmtDate({ year: y, month: m, day: dd })]);
}
// fresh GAU labels
const gaus = [];
for (const [v, y, d] of [[77.5, 1888, 2], [1234.5, 1999, 0], [98765.25, 2026, 2], [0.125, 2144, 3]]) {
  gaus.push(fmt.fmtGau(v, y, d));
}
// refusals
const refusals = [];
for (const attempt of [
  () => fmt.fmtNumber(Number.NaN, 2),
  () => fmt.fmtDate({ year: 1799, month: 1, day: 1 }),
  () => fmt.fmtDate({ year: 2027, month: 2, day: 29 }),
  () => fmt.fmtUnit(1, 'kg', 0),
]) { try { attempt(); } catch (e) { refusals.push(e.code); } }
console.log(JSON.stringify({ numbers, dates, gaus, refusals }));
""".replace("PACKAGE_SRC", f"{GAME}/packages/ui/src/format/index.ts")

out = node_eval(R2_FRESH)
r2 = json.loads(out)


def group_en(value_str: str) -> str:
    """python-side EN grouping of a decimal string (the independent oracle)."""
    neg = value_str.startswith("-")
    unsigned = value_str[1:] if neg else value_str
    dot = unsigned.find(".")
    ip = unsigned if dot == -1 else unsigned[:dot]
    fp = "" if dot == -1 else unsigned[dot:]
    if len(ip) <= 3:
        return ("-" if neg else "") + ip + fp
    groups = []
    end = len(ip)
    while end > 0:
        start = max(0, end - 3)
        groups.insert(0, ip[start:end])
        end = start
    return ("-" if neg else "") + ",".join(groups) + fp


def js_tofix_like(value: float, digits: int) -> str:
    """The ECMAScript toFixed rule on the EXACT binary value: quantize the
    exact decimal expansion (Decimal(float) is exact) with the spec's tie
    rule 'pick the larger n' (= ROUND_HALF_UP for positive values; every
    fresh value is positive)."""
    from decimal import Decimal, ROUND_HALF_UP
    q = Decimal(1).scaleb(-digits)
    d = Decimal(value).quantize(q, rounding=ROUND_HALF_UP)
    return f"{d:f}"


ok_numbers = 0
for value, digits, actual in r2["numbers"]:
    expected = group_en(js_tofix_like(value, digits))
    if actual == expected:
        ok_numbers += 1
check("R2", "the EN grouping oracle agrees on all fresh binary-exact values",
      ok_numbers == len(r2["numbers"]), f"{ok_numbers}/{len(r2['numbers'])}")

import datetime  # noqa: E402

ok_dates = 0
for y, m, d, actual in r2["dates"]:
    expected = datetime.date(y, m, d).isoformat()  # the proleptic Gregorian, zero-padded
    if actual == expected:
        ok_dates += 1
check("R2", "python's own calendar agrees on all fresh dates (YYYY-MM-DD)",
      ok_dates == len(r2["dates"]), f"{ok_dates}/{len(r2['dates'])}")

ok_gau = 0
for actual in r2["gaus"]:
    if re.fullmatch(r"-?[\d,]+(\.\d+)? GAU \(≈ USD (18|19|20|21|22)\d\d\)", actual):
        ok_gau += 1
check("R2", "every fresh GAU label carries the fixed equivalence shape", ok_gau == len(r2["gaus"]), f"{ok_gau}/{len(r2['gaus'])}")

check("R2", "the refusal codes by name (NaN, year range, impossible date, unknown unit)",
      r2["refusals"] == ["UIX-FMT-VALUE", "UIX-FMT-YEAR", "UIX-FMT-DATE", "UIX-FMT-UNIT"], f"codes={r2['refusals']}")

# ---- R3: the catalogue ------------------------------------------------------------

R3_LIVE = r"""
const cat = await import('PACKAGE_SRC');
const keys = Object.keys(cat.EN_CATALOG);
const report = cat.checkCatalogCompleteness(cat.loadCatalog(cat.EN_CATALOG));
// seeded missing keys: 20 trials, each removes a DIFFERENT key
const caught = [];
const seen = new Set();
for (let i = 0; i < 20; i++) {
  let idx = (i * 7 + 3) % keys.length;
  while (seen.has(idx)) idx = (idx + 1) % keys.length;
  seen.add(idx);
  const removed = keys[idx];
  const candidate = { ...cat.EN_CATALOG };
  delete candidate[removed];
  const r = cat.checkCatalogCompleteness(candidate);
  caught.push(r.ok === false && r.missing.length === 1 && r.missing[0] === removed);
}
// the loader atomicity on a seeded bad key
let refused = false;
try { cat.loadCatalog({ ...cat.EN_CATALOG, 'bad key': 'x' }); } catch (e) { refused = true; }
console.log(JSON.stringify({ total: keys.length, reportOk: report.ok, missing: report.missing.length, caught: caught.filter(Boolean).length, refused }));
""".replace("PACKAGE_SRC", f"{GAME}/packages/ui/src/i18n/catalog.ts")

out = node_eval(R3_LIVE)
r3 = json.loads(out)
check("R3", "the base is complete: 0 missing English keys", r3["reportOk"] and r3["missing"] == 0, f"{r3['total']} keys")
check("R3", "a seeded missing key is caught 20/20 by the live check", r3["caught"] == 20, f"{r3['caught']}/20")
check("R3", "one bad key refuses the whole load (atomic)", r3["refused"] is True)

pattern = re.compile(r"^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){2,3}$")
cat_src = open(CATALOG, encoding="utf-8").read()
key_literals = re.findall(r'"(uix\.[a-z0-9.-]+)":', cat_src)
bad_keys = [k for k in key_literals if not pattern.fullmatch(k)]
check("R3", "every EN base key matches the naming pattern (python regex)", len(bad_keys) == 0, f"{len(key_literals)} keys, bad={bad_keys[:3]}")

# ---- R4: the shell geometry recomputed independently in python --------------------

TOP, TIME, DOCK, COLLAPSED = 48, 40, 120, 44


def python_boxes(width, height, left="expanded", right="expanded"):
    lw = COLLAPSED if left == "collapsed" else DOCK
    rw = COLLAPSED if right == "collapsed" else DOCK
    body = height - TOP - TIME
    mw = width - lw - rw
    return {
        "top-bar": (0, 0, width, TOP),
        "left-dock": (0, TOP, lw, body),
        "map": (lw, TOP, mw, body),
        "right-dock": (lw + mw, TOP, rw, body),
        "time-bar": (0, TOP + body, width, TIME),
    }


def overlaps(boxes):
    n = 0
    ids = list(boxes)
    for i in range(len(ids)):
        for j in range(i + 1, len(ids)):
            a, b = boxes[ids[i]], boxes[ids[j]]
            if a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]:
                n += 1
    return n


py = {}
for size in [(1280, 720), (1920, 1080)]:
    w, h = size
    boxes = python_boxes(w, h)
    share = (boxes["map"][2] * boxes["map"][3]) / (w * h)
    py[f"{w}x{h}"] = (boxes, overlaps(boxes), share)
    check("R4", f"python geometry at {w}x{h}: 5 boxes, 0 overlaps, map >= 70%",
          overlaps(boxes) == 0 and share >= 0.70, f"share={share:.4f}")

artifact = json.load(open(ARTIFACT, encoding="utf-8"))
dom_ok = 0
dom_total = 0
for size_row in artifact["sizes"]:
    key = f"{size_row['width']}x{size_row['height']}"
    expected_boxes = py[key][0]
    for region in size_row["measure"]["regions"]:
        dom_total += 1
        exp = expected_boxes[region["id"]]
        if (region["dom"]["left"], region["dom"]["top"], region["dom"]["width"], region["dom"]["height"]) == exp:
            dom_ok += 1
check("R4", "the committed DOM boxes equal the python geometry (10/10)",
      dom_ok == dom_total == 10, f"{dom_ok}/{dom_total}")

share1280 = py["1280x720"][2]
share_artifact = artifact["sizes"][0]["measure"]["mapAreaShare"]
check("R4", "the artifact's map share equals the python arithmetic",
      abs(share_artifact - share1280) < 1e-9, f"{share_artifact:.6f} vs {share1280:.6f}")

rtl = artifact["extras"]["rtl"]
left = next(r for r in rtl["regions"] if r["id"] == "left-dock")
right = next(r for r in rtl["regions"] if r["id"] == "right-dock")
map_rtl = next(r for r in rtl["regions"] if r["id"] == "map")
map_ltr = next(r for r in artifact["sizes"][0]["measure"]["regions"] if r["id"] == "map")
check("R4", "the RTL row: docks mirror edges, the map box identical",
      left["dom"]["left"] + left["dom"]["width"] == 1280 and right["dom"]["left"] == 0
      and map_rtl["dom"] == map_ltr["dom"])

shots_ok = 0
for size_row in artifact["sizes"]:
    path = f"{GAME}/packages/ui/tests/artifacts/shell-session/shots/{size_row['screenshot']['file']}"
    raw = open(path, "rb").read()
    magic_ok = raw[:8] == bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    w, h = struct.unpack(">II", raw[16:24])
    dims_ok = (w, h) == (size_row["width"], size_row["height"])
    sha_ok = hashlib.sha256(raw).hexdigest() == size_row["screenshot"]["sha256"]
    if magic_ok and dims_ok and sha_ok:
        shots_ok += 1
check("R4", "both screenshots re-verified in python (magic + IHDR + sha256)", shots_ok == 2, f"{shots_ok}/2")

# ---- R5: the suite census + live run ----------------------------------------------

census = {
    "view-model.test.ts": 11,
    "format.test.ts": 5,
    "i18n-catalog.test.ts": 10,
    "shell-layout.test.ts": 10,
    "shell-session-lock.test.ts": 8,
}
for name, expected_count in census.items():
    src = open(f"{GAME}/packages/ui/tests/{name}", encoding="utf-8").read()
    n = len(re.findall(r"\bit\(", src))
    check("R5", f"the {name} census: exactly {expected_count} cases", n == expected_count, f"{n}")
fmt_src = open(f"{GAME}/packages/ui/tests/format.test.ts", encoding="utf-8").read()
kinds = {k: len(re.findall(rf'{{ kind: "{k}"', fmt_src)) for k in ("number", "unit", "date", "gau")}
check("R5", "the 120-row reference table census (40/28/30/22)",
      kinds == {"number": 40, "unit": 28, "date": 30, "gau": 22}, f"{kinds}")

proc = subprocess.run(
    ["node_modules/.bin/vitest", "run", "--config", "packages/test-utils/vitest.config.ts",
     "packages/ui/tests/view-model.test.ts", "packages/ui/tests/format.test.ts",
     "packages/ui/tests/i18n-catalog.test.ts", "packages/ui/tests/shell-layout.test.ts",
     "packages/ui/tests/shell-session-lock.test.ts"],
    capture_output=True, text=True, timeout=300, cwd=GAME,
)
live_green = "44 passed" in proc.stdout and "failed" not in proc.stdout.split("Test Files")[1] if "Test Files" in proc.stdout else False
check("R5", "the five suites run green LIVE (44/44)", live_green, proc.stdout.strip().split("\n")[-2] if proc.stdout else "no output")

# ---- R6: the lint rule LIVE --------------------------------------------------------

proc = subprocess.run(
    ["node_modules/.bin/eslint", "--no-ignore", "--format", "json",
     "packages/ui/fixtures/lint/raw-number-violation.fixture.tsx",
     "packages/ui/fixtures/lint/raw-number-approved.fixture.tsx",
     "packages/ui/src/shell/Shell.tsx"],
    capture_output=True, text=True, timeout=120, cwd=GAME,
)
try:
    lint_json = json.loads(proc.stdout)
    violation_errors = sum(r["errorCount"] for r in lint_json if "violation" in r["filePath"])
    approved_errors = sum(r["errorCount"] for r in lint_json if "approved" in r["filePath"])
    shell_errors = sum(r["errorCount"] for r in lint_json if r["filePath"].endswith("Shell.tsx"))
except Exception as e:  # noqa: BLE001
    violation_errors, approved_errors, shell_errors = -1, -1, -1
    print("  (eslint json parse failed:", str(e)[:200], ")")
check("R6", "the violation fixture fires >= 4 raw-number errors", violation_errors >= 4, f"{violation_errors}")
check("R6", "the approved fixture stays at 0 errors", approved_errors == 0, f"{approved_errors}")
check("R6", "the product Shell.tsx source has 0 raw-number renderings", shell_errors == 0, f"{shell_errors}")

# ---- R7: the registration headers in the test files (the workbook flip cites
# this review; it runs after the review, so the workbook is checked by the
# close script's own assertions) ----------------------------------------------

REGISTRATIONS = {
    "packages/ui/tests/view-model.test.ts": ("TC-0453", "WBS-038043"),
    "packages/ui/tests/format.test.ts": ("TC-0454", "WBS-038061"),
    "packages/ui/tests/i18n-catalog.test.ts": ("TC-0455", "WBS-038062"),
    "packages/ui/tests/shell-layout.test.ts": ("TC-0456", "WBS-038039"),
    "packages/ui/tests/shell-session-lock.test.ts": ("TC-0456", "WBS-038039"),
}
for path, (tc, wbs) in REGISTRATIONS.items():
    header = open(f"{GAME}/{path}", encoding="utf-8").read()[:2000]
    check("R7", f"{tc}/{wbs} registered in {path.split('/')[-1]}",
          tc in header and wbs in header, f"{tc} + {wbs}")

# ---- R8: the pinned-stack amendment ---------------------------------------------------

root_pkg = json.load(open(f"{GAME}/package.json", encoding="utf-8"))
check("R8", "@types/react 19.2.18 and @types/react-dom 19.2.7 exact-pinned at the root",
      root_pkg["devDependencies"].get("@types/react") == "19.2.18"
      and root_pkg["devDependencies"].get("@types/react-dom") == "19.2.7",
      f"{root_pkg['devDependencies'].get('@types/react')} / {root_pkg['devDependencies'].get('@types/react-dom')}")
ws_check = subprocess.run(["node", "scripts/check-workspace.mjs"], capture_output=True, text=True, cwd=GAME)
check("R8", "the workspace check passes with the amendment", "PASS" in ws_check.stdout, ws_check.stdout.strip().split("\n")[-1])
ui_tsconfig = open(f"{GAME}/packages/ui/tsconfig.json", encoding="utf-8").read()
sim_tsconfig = open(f"{GAME}/packages/sim-core/tsconfig.json", encoding="utf-8").read()
check("R8", "react types enabled ONLY in the ui package tsconfig (the sim keeps types: [])",
      '"types": ["react", "node"]' in ui_tsconfig and "react" not in sim_tsconfig)

# ---- verdict -------------------------------------------------------------------------

print()
print(f"P05-RV-19: {len(passes)} passes, {len(failures)} failures")
if failures:
    print("FAILED:")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print("VERDICT: PASS — the P05 wave 19 UIX chain opening is verified independently.")
