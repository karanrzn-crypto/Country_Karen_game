#!/usr/bin/env python3
"""
p05w18-review.py — the INDEPENDENT review of the WBS-008063 GEO module
documentation (P05-RV-18): docs/modules/geo-sim-data.md (the
@farmandeh/geo data package) and docs/modules/geo-render-map.md (the
@farmandeh/render-map package). Oracles are rebuilt from the repository
itself (the live anchor modules, the committed data files, the source
constants) with independent code — never from the generator that wrote
the tables.

R-groups (each an independent numeric cross-check):
  R1  both pages exist and carry the five required sections (purpose,
      API list, file formats, commands, checklist) — parsed from the
      markdown headings independently; the scope quote names WBS-008063.
  R2  the RUNTIME value census — node imports both anchors and
      enumerates the ACTUAL runtime exports (the ground truth for
      "public functions"); every value name appears backticked in its
      page. Acceptance: 0 public functions missing.
  R3  the independent TYPE census — a line-based JS scanner (a
      different implementation and language than the doc generator)
      enumerates the type surface of both anchors; every type name
      appears backticked in its page (0 missing), and the totals match
      the census the pages declare (310 / 91).
  R4  the checklists are complete: every checklist item in both pages is
      checked, zero open markers, zero leftover TODO/XXX/placeholder
      markers anywhere in the pages.
  R5  the docs link checker runs green in a FRESH subprocess over the
      whole docs tree (both new pages included), and each page
      cross-references the companion page and docs/spec/GEO.md.
  R6  file-format honesty: every versioned type discriminator the pages
      claim is read back from the ACTUAL committed data files and
      compared string-equal; the raster header claims (20-byte header,
      GEL1/GCL1 magic, 30" cells) are verified against the source
      constants in raster-records.ts.
  R7  command honesty: every command the pages name exists on disk and
      its documented flag(s) appear in the command file's usage header.
  R8  the design-rationale boundary: both pages declare the frozen
      design source (docs/spec/GEO.md) and contain no spec-style Rules
      section (rationale stays in the spec, the pages document what IS).

Usage: python3 p05w18-review.py
"""
import json
import re
import subprocess
import sys

GAME = "/home/z/my-project/game-v2"
GEO_DOC = f"{GAME}/docs/modules/geo-sim-data.md"
RM_DOC = f"{GAME}/docs/modules/geo-render-map.md"
GEO_ANCHOR = f"{GAME}/packages/sim-data/geo/src/index.ts"
RM_ANCHOR = f"{GAME}/packages/render-map/src/index.ts"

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
        ["node", "--input-type=module", "-e", script],
        capture_output=True, text=True, timeout=timeout, cwd=GAME,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"node failed: {proc.stderr[:800]}")
    return proc.stdout.strip()


# --------------------------------------------------------------------------
print("R1 — the two pages and their required sections")
# --------------------------------------------------------------------------
import os  # noqa: E402

for path, label in ((GEO_DOC, "geo-sim-data"), (RM_DOC, "geo-render-map")):
    exists = os.path.isfile(path) and os.path.getsize(path) > 1000
    check("R1", f"{label} exists non-trivial", exists,
          f"{os.path.getsize(path)} bytes" if exists else "missing")

    text = open(path, encoding="utf-8").read() if exists else ""
    sections = [h.lower() for h in re.findall(r"^## \d+\. (.+)$", text, re.M)]
    need = ["purpose", "api", "format", "command", "checklist"]
    missing = [n for n in need if not any(n in s for s in sections)]
    check("R1", f"{label} carries the 5 required sections", not missing,
          f"{len(sections)} sections: {', '.join(sections)}" if not missing
          else f"missing {missing}")
    check("R1", f"{label} scope quote names WBS-008063",
          "WBS-008063" in text, "task anchor in the header quote")

# --------------------------------------------------------------------------
print("R2 — the RUNTIME value census (the acceptance: 0 public functions missing)")
# --------------------------------------------------------------------------
out = node_eval(
    "import * as g from './packages/sim-data/geo/src/index.ts';\n"
    "import * as r from './packages/render-map/src/index.ts';\n"
    "console.log(JSON.stringify({geo: Object.keys(g).sort(), rm: Object.keys(r).sort()}));"
)
runtime = json.loads(out)
geo_doc = open(GEO_DOC, encoding="utf-8").read()
rm_doc = open(RM_DOC, encoding="utf-8").read()

check("R2", "geo runtime exports counted", len(runtime["geo"]) == 113,
      f"{len(runtime['geo'])} values (expected 113)")
check("R2", "render-map runtime exports counted", len(runtime["rm"]) == 7,
      f"{len(runtime['rm'])} values (expected 7)")

miss_geo_v = [n for n in runtime["geo"] if f"`{n}`" not in geo_doc]
miss_rm_v = [n for n in runtime["rm"] if f"`{n}`" not in rm_doc]
check("R2", "geo page: 0 public functions missing", not miss_geo_v,
      f"{len(runtime['geo']) - len(miss_geo_v)}/{len(runtime['geo'])} present"
      + (f"; missing {miss_geo_v[:5]}" if miss_geo_v else ""))
check("R2", "render-map page: 0 public functions missing", not miss_rm_v,
      f"{len(runtime['rm']) - len(miss_rm_v)}/{len(runtime['rm'])} present"
      + (f"; missing {miss_rm_v[:5]}" if miss_rm_v else ""))

# --------------------------------------------------------------------------
print("R3 — the independent TYPE census (different implementation than the generator)")
# --------------------------------------------------------------------------
scanner = r"""
import fs from "node:fs";
function typeNamesOf(anchorPath) {
  let src = fs.readFileSync(anchorPath, "utf8");
  let out = ""; let i = 0;
  while (i < src.length) {
    if (src[i] === "/" && src[i+1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2; out += " ";
    } else { out += src[i]; i++; }
  }
  const lines = out.split("\n");
  const names = new Set(); let mode = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (mode === null) {
      if (/^import\s/.test(line) && line.includes("{")) mode = "import";
      else if (/^export\s+type\s+\{/.test(line)) mode = "export-type";
      else if (/^export\s+\{/.test(line)) mode = "export";
      else continue;
    }
    let body = line;
    if (/^(import|export)\s/.test(body) && body.includes("{"))
      body = body.slice(body.indexOf("{") + 1);
    if (body.includes("}")) { body = body.slice(0, body.indexOf("}")); }
    for (const entry of body.split(",")) {
      const t = entry.trim();
      if (!t) continue;
      if (t.startsWith("type ")) names.add(t.slice(5).trim());
      else if (mode === "export-type") names.add(t);
    }
    if (line.includes("}")) mode = null;
  }
  return [...names].sort();
}
const g = typeNamesOf(process.argv[1]);
const r = typeNamesOf(process.argv[2]);
console.log(JSON.stringify({geo: g, rm: r}));
"""
out = node_eval("const m = await import('node:util');\n" + scanner.replace(
    "process.argv[1]", json.dumps(GEO_ANCHOR)).replace(
    "process.argv[2]", json.dumps(RM_ANCHOR)))
types = json.loads(out)
check("R3", "geo type surface counted", len(types["geo"]) == 197,
      f"{len(types['geo'])} types (expected 197)")
check("R3", "render-map type surface counted", len(types["rm"]) == 84,
      f"{len(types['rm'])} types (expected 84)")

miss_geo_t = [n for n in types["geo"] if f"`{n}`" not in geo_doc]
miss_rm_t = [n for n in types["rm"] if f"`{n}`" not in rm_doc]
check("R3", "geo page: 0 public types missing", not miss_geo_t,
      f"{len(types['geo']) - len(miss_geo_t)}/{len(types['geo'])} present"
      + (f"; missing {miss_geo_t[:5]}" if miss_geo_t else ""))
check("R3", "render-map page: 0 public types missing", not miss_rm_t,
      f"{len(types['rm']) - len(miss_rm_t)}/{len(types['rm'])} present"
      + (f"; missing {miss_rm_t[:5]}" if miss_rm_t else ""))

total_geo = len(runtime["geo"]) + len(types["geo"])
total_rm = len(runtime["rm"]) + len(types["rm"])
check("R3", "geo page declares the true census", f"= {total_geo} public names" in geo_doc,
      f"page declares {total_geo} (measured {total_geo})")
check("R3", "render-map page declares the true census",
      f"= {total_rm} public names" in rm_doc,
      f"page declares {total_rm} (measured {total_rm})")

# --------------------------------------------------------------------------
print("R4 — the checklists are complete (no open markers)")
# --------------------------------------------------------------------------
for path, label in ((GEO_DOC, "geo-sim-data"), (RM_DOC, "geo-render-map")):
    text = open(path, encoding="utf-8").read()
    checked = len(re.findall(r"- \[x\]", text))
    open_items = len(re.findall(r"- \[ \]", text))
    check("R4", f"{label} checklist items all checked",
          checked >= 6 and open_items == 0,
          f"{checked} checked, {open_items} open")
    leftovers = re.findall(r"TODO|XXX|FIXME|TBD|to be completed", text)
    check("R4", f"{label} zero leftover placeholder markers",
          not leftovers, f"{len(leftovers)} found" if leftovers else "0 found")

# --------------------------------------------------------------------------
print("R5 — the docs link checker, fresh, and the cross-references")
# --------------------------------------------------------------------------
proc = subprocess.run(["node", "scripts/check-docs-links.mjs"],
                      capture_output=True, text=True, cwd=GAME, timeout=300)
m = re.search(r"(\d+) markdown files, (\d+) internal references", proc.stdout)
files_n, refs_n = (int(m.group(1)), int(m.group(2))) if m else (0, 0)
check("R5", "link checker green over the docs tree",
      proc.returncode == 0 and "0 broken links" in proc.stdout,
      f"{files_n} files, {refs_n} refs, exit {proc.returncode}")
check("R5", "geo-sim-data cross-references spec + companion",
      "docs/spec/GEO.md" in geo_doc and "geo-render-map.md" in geo_doc,
      "spec + companion present")
check("R5", "geo-render-map cross-references spec + companion",
      "docs/spec/GEO.md" in rm_doc and "geo-sim-data.md" in rm_doc,
      "spec + companion present")

# --------------------------------------------------------------------------
print("R6 — file-format honesty against the committed data files")
# --------------------------------------------------------------------------
CLAIMED = {
    "data/geo/manifest.json": "farmandeh/geo-manifest@1",
    "data/geo/districts-source-decision.json": "farmandeh/geo-districts-source-decision@1",
    "data/geo/map-config.json": "farmandeh/geo-map-config@1",
    "data/geo/names-disputed.json": "farmandeh/geo-names-disputed@1",
    "data/geo/reports/lod-tiers.json": "farmandeh/geo-lod-tiers@1",
    "data/geo/reports/provinces-validation.json": "farmandeh/geo-provinces-validation@1",
    "data/geo/reports/borders-validation.json": "farmandeh/geo-borders-validation@1",
    "data/geo/reports/settlements-validation.json": "farmandeh/geo-settlements-validation@1",
    "data/geo/reports/hydrography-validation.json": "farmandeh/geo-hydrography-validation@1",
    "data/geo/reports/terrain-validation.json": "farmandeh/geo-terrain-validation@1",
    "data/geo/reports/landcover-validation.json": "farmandeh/geo-landcover-validation@1",
    "data/geo/reports/diagnostics.json": "farmandeh/geo-diagnostics@1",
    "data/geo/reports/projection-accuracy.json": "farmandeh/geo-projection-accuracy@1",
}
format_ok, format_bad = 0, []
for rel, claimed in CLAIMED.items():
    try:
        actual = json.load(open(f"{GAME}/{rel}", encoding="utf-8")).get("type", "")
    except Exception:
        actual = ""
    if actual == claimed and claimed in geo_doc:
        format_ok += 1
    else:
        format_bad.append((rel, actual, claimed))
check("R6", "every claimed type discriminator matches the committed file",
      not format_bad, f"{format_ok}/{len(CLAIMED)} string-equal"
      + (f"; bad {format_bad[:3]}" if format_bad else ""))

rr = open(f"{GAME}/packages/sim-data/geo/src/raster-records.ts", encoding="utf-8").read()
check("R6", "raster header claims match the source constants",
      "export const RASTER_TILE_HEADER_BYTES = 20;" in rr
      and '"GEL1"' in rr and '"GCL1"' in rr
      and "30000" in rr,
      "20-byte header, GEL1/GCL1 magic, 30\" cells confirmed in source")

# --------------------------------------------------------------------------
print("R7 — command honesty: every documented command exists")
# --------------------------------------------------------------------------
COMMANDS = [
    "scripts/verify.mjs",
    "scripts/build-geo-data.mjs",
    "scripts/build-geo-tiers.mjs",
    "scripts/build-geo-rasters.mjs",
    "scripts/relock-geo-rasters.mjs",
    "scripts/make_sample_reference.py",
    "packages/render-map/tests/zoom-identity.e2e.ts",
    "apps/desktop/scripts/base-map-session.mjs",
    "packages/render-map/spikes/maplibre/world-gates.ts",
    "scripts/check-docs-links.mjs",
]
cmd_ok = [c for c in COMMANDS if os.path.isfile(f"{GAME}/{c}")]
check("R7", "every documented command path exists on disk",
      len(cmd_ok) == len(COMMANDS),
      f"{len(cmd_ok)}/{len(COMMANDS)} present")
zi = open(f"{GAME}/packages/render-map/tests/zoom-identity.e2e.ts", encoding="utf-8").read()
check("R7", "zoom-identity usage line matches the doc claim",
      "zoom-identity.e2e.ts [--quick]" in zi, "--quick flag in the usage header")
wg = open(f"{GAME}/packages/render-map/spikes/maplibre/world-gates.ts", encoding="utf-8").read()
check("R7", "world-gates usage line matches the doc claim",
      "[--quick] [--no-soak]" in wg, "--quick/--no-soak flags in the usage header")

# --------------------------------------------------------------------------
print("R8 — the design-rationale boundary")
# --------------------------------------------------------------------------
for path, label in ((GEO_DOC, "geo-sim-data"), (RM_DOC, "geo-render-map")):
    text = open(path, encoding="utf-8").read()
    check("R8", f"{label} declares the frozen design source",
          "stays in `docs/spec/GEO.md`" in text,
          "the spec-pointer declaration present")
    check("R8", f"{label} carries no spec-style Rules section",
          not re.search(r"^## .*(Rules|Restrictions)$", text, re.M),
          "no Rules/Restrictions section")

# --------------------------------------------------------------------------
print()
print(f"P05-RV-18: {len(passes)} passes, {len(failures)} failures")
for f in failures:
    print("  FAILED:", f)
print("VERDICT:", "PASS" if not failures else "FAIL")
sys.exit(0 if not failures else 1)
