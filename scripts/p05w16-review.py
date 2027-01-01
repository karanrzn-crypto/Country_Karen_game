#!/usr/bin/env python3
"""
p05w16-review.py — the INDEPENDENT review of the WBS-008064 schema
contract sign-off (P05-RV-16). Oracles are rebuilt from the committed
artifacts (the frozen module constants, the committed manifest, the
brotli blobs on disk) and re-derived with independent code (python
hashlib/brotli, a fresh node evaluation with FRESH seeds that differ
from the test file's) — never from the checker's own verdict alone.

R-groups (each an independent numeric cross-check):
  R1  the contract census, counted independently in node: exactly the 3
      frozen kinds, 3/3 validator statuses ready, 3/3 serializer statuses
      ready, 0 open schema items, the sign-off fields present.
  R2  the version cross-check: every contract row's version equals the
      frozen document's for that kind; contract.schemaVersion equals
      GEO_SCHEMA_VERSION; the three record version constants are
      integers >= 1.
  R3  the validator claims are LIVE: fresh good records (different seeds
      from the test suite's) accepted with kind + version stamped, fresh
      bad records (a non-closed ring, a two-parent settlement, an empty
      countryKey border) each rejected with the typed refusal.
  R4  the serializer pins: sha256 + bytes of the three committed .br
      blobs recomputed in python and compared against the manifest rows
      the contract points at.
  R5  the decompression round-trip: every .br decompresses and the
      decompressed-text sha256 equals the manifest pin of the plain
      .geojson (the canonical form IS the pinned form).
  R6  the checker's mutation sensitivity: the pristine contract yields
      zero violations; each seeded corruption (a not-ready validator
      status, a not-ready serializer status, an open item, a version
      drift, a missing record type) is caught with the matching scope.
  R7  the TC-0451 suite runs green in the repo verify environment
      (16 tests, 0 failures).
  R8  the test-file registration header carries TC-0451 / WBS-008064.

Usage: python3 p05w16-review.py
"""
import hashlib
import json
import subprocess
import sys

import brotli

GAME = "/home/z/my-project/game-v2"
MODULE = f"{GAME}/packages/sim-data/geo/src/schema.ts"
TEST_FILE = f"{GAME}/packages/sim-data/geo/tests/schema-contract.test.ts"
MANIFEST = f"{GAME}/data/geo/manifest.json"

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
    """Evaluate a JS expression against the real schema module."""
    proc = subprocess.run(
        ["node", "--experimental-strip-types", "-e", script],
        capture_output=True, text=True, timeout=120,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"node failed: {proc.stderr[:500]}")
    return json.loads(proc.stdout)


# ---- R1 + R2: the census and the version cross-check (fresh node pass) -----
census = node_eval(
    """
import(%r).then(m => {
  const c = m.GEO_SCHEMA_CONTRACT;
  const out = {
    kinds: Object.keys(c.recordTypes).sort(),
    docKinds: [...m.GEO_RECORD_KINDS].sort(),
    validatorReady: m.GEO_RECORD_KINDS.filter(k => c.recordTypes[k].validator.status === "ready").length,
    serializerReady: m.GEO_RECORD_KINDS.filter(k => c.recordTypes[k].serializer.status === "ready").length,
    openItems: c.openSchemaItems.length,
    signedOffBy: c.signedOffBy,
    signedOffDate: c.signedOffDate,
    contractVersion: c.contractVersion,
    schemaVersion: c.schemaVersion,
    docSchemaVersion: m.GEO_SCHEMA_VERSION,
    rowVersions: Object.fromEntries(m.GEO_RECORD_KINDS.map(k => [k, c.recordTypes[k].version])),
    docVersions: Object.fromEntries(m.GEO_RECORD_KINDS.map(k => [k, m.GEO_RECORD_SCHEMA.recordTypes[k].version])),
    constVersions: [m.PROVINCE_RECORD_VERSION, m.SETTLEMENT_RECORD_VERSION, m.BORDER_RECORD_VERSION],
    mutableStatus: c.mutableStateSerializer.status,
    mutablePayloads: c.mutableStateSerializer.payloads.length,
    checkerViolations: m.checkSchemaContract().length,
  };
  process.stdout.write(JSON.stringify(out));
});
""" % MODULE
)

print("R1 — the contract census (independent node count)")
check("R1", "exactly the 3 frozen kinds in the contract",
      census["kinds"] == ["border", "province", "settlement"] and census["kinds"] == census["docKinds"],
      f"kinds={census['kinds']}")
check("R1", "3 of 3 validator statuses ready", census["validatorReady"] == 3, f"{census['validatorReady']}/3")
check("R1", "3 of 3 serializer statuses ready", census["serializerReady"] == 3, f"{census['serializerReady']}/3")
check("R1", "0 open schema items", census["openItems"] == 0, f"{census['openItems']} items")
check("R1", "sign-off fields present",
      bool(census["signedOffBy"]) and census["signedOffDate"].count("-") == 2
      and census["contractVersion"] >= 1,
      f"by={census['signedOffBy']}, date={census['signedOffDate']}, v{census['contractVersion']}")
check("R1", "mutable-state annex ready with its 2 payload families",
      census["mutableStatus"] == "ready" and census["mutablePayloads"] == 2,
      f"status={census['mutableStatus']}, payloads={census['mutablePayloads']}")

print("R2 — the version cross-check (contract vs frozen document)")
check("R2", "every row version equals the frozen document's",
      census["rowVersions"] == census["docVersions"],
      f"rows={census['rowVersions']} doc={census['docVersions']}")
check("R2", "contract.schemaVersion equals GEO_SCHEMA_VERSION",
      census["schemaVersion"] == census["docSchemaVersion"],
      f"{census['schemaVersion']} == {census['docSchemaVersion']}")
check("R2", "the three record version constants are integers >= 1",
      all(isinstance(v, int) and v >= 1 for v in census["constVersions"]),
      f"{census['constVersions']}")

# ---- R3: the validator claims are LIVE (fresh seeds, different from TC-0451) --
liveness = node_eval(
    """
import(%r).then(m => {
  // FRESH good records — different ids/names/geometry from the test file's
  const good = {
    province: { type: "Feature", properties: { neId: 1159312345, name: "Review province", admin: "Reviewia" },
      geometry: { type: "MultiPolygon", coordinates: [[[[10, 10], [10, 12], [12, 12], [12, 10], [10, 10]]]] } },
    settlement: { settlementId: 77, nameKey: "settlement.review.77", class: "town",
      point: { lon: 11, lat: 11 }, parentProvinceIds: [1159312345] },
    border: { type: "Feature", properties: { countryKey: "Reviewia", name: "Reviewia", provinceCount: 2,
      source: { dataset: "review", version: "1", auditId: "LA-2026-002", derivation: "review-dissolve" },
      confidence: "estimated" },
      geometry: { type: "Polygon", coordinates: [[[9, 9], [9, 13], [13, 13], [13, 9], [9, 9]]] } },
  };
  // FRESH bad records — each breaks ONE rule the test file does not seed
  const bad = {
    province: { type: "Feature", properties: { neId: 1159312345, name: "Open ring", admin: null },
      geometry: { type: "Polygon", coordinates: [[[10, 10], [10, 12], [12, 12]]] } }, // 3 positions, NOT closed
    settlement: { settlementId: 78, nameKey: "settlement.review.78", class: "town",
      point: { lon: 11, lat: 11 }, parentProvinceIds: [1159312345, 1159307725] }, // TWO parents
    border: { type: "Feature", properties: { countryKey: "", name: "Reviewia", provinceCount: 2,
      source: { dataset: "review", version: "1", auditId: "LA-2026-002", derivation: "review-dissolve" },
      confidence: "estimated" },
      geometry: { type: "Polygon", coordinates: [[[9, 9], [9, 13], [13, 13], [13, 9], [9, 9]]] } }, // empty key
  };
  const out = { accepted: [], rejected: [] };
  for (const kind of ["province", "settlement", "border"]) {
    const g = m.validateGeoRecord(kind, good[kind]);
    out.accepted.push(g.ok === true && g.kind === kind && g.version === m.GEO_RECORD_SCHEMA.recordTypes[kind].version);
    const b = m.validateGeoRecord(kind, bad[kind]);
    out.rejected.push(b.ok === false && b.error.code === "GEO-SCHEMA-RECORD-INVALID");
  }
  process.stdout.write(JSON.stringify(out));
});
""" % MODULE
)

print("R3 — the validator claims are LIVE (fresh seeds)")
check("R3", "3/3 fresh good records accepted with kind + frozen version stamped",
      all(liveness["accepted"]), f"{liveness['accepted']}")
check("R3", "3/3 fresh bad records rejected with the typed GEO-SCHEMA-RECORD-INVALID",
      all(liveness["rejected"]), f"{liveness['rejected']}")

# ---- R4 + R5: the serializer pins and the decompression round-trip -----------
with open(MANIFEST, encoding="utf-8") as f:
    manifest = json.load(f)

print("R4 — the serializer pins (recomputed in python)")
BLOBS = ["provinces.geojson.br", "settlements.geojson.br", "borders.geojson.br"]
pin_ok = 0
for blob in BLOBS:
    data = open(f"{GAME}/data/geo/{blob}", "rb").read()
    sha = hashlib.sha256(data).hexdigest()
    pin = manifest["outputs"][blob]
    ok = sha == pin["sha256"] and len(data) == pin["bytes"]
    pin_ok += int(ok)
    check("R4", f"{blob} sha256+bytes match the manifest pin", ok,
          f"{len(data)}B {sha[:12]}… vs pin {pin['sha256'][:12]}…")
check("R4", "3 of 3 committed brotli blobs match their pins", pin_ok == 3, f"{pin_ok}/3")

print("R5 — the decompression round-trip (the canonical form IS the pinned form)")
round_ok = 0
for blob in BLOBS:
    plain = blob[:-3]  # strip .br
    text = brotli.decompress(open(f"{GAME}/data/geo/{blob}", "rb").read())
    sha = hashlib.sha256(text).hexdigest()
    pin = manifest["outputs"][plain]
    ok = sha == pin["sha256"] and len(text) == pin["bytes"]
    round_ok += int(ok)
    check("R5", f"{plain} decompressed sha256+bytes match its own pin", ok,
          f"{len(text)}B {sha[:12]}…")
check("R5", "3 of 3 canonical forms equal their pinned forms", round_ok == 3, f"{round_ok}/3")

# ---- R6: the checker's mutation sensitivity ---------------------------------
mutations = node_eval(
    """
import(%r).then(m => {
  const base = JSON.parse(JSON.stringify(m.GEO_SCHEMA_CONTRACT));
  const results = { pristine: m.checkSchemaContract().length };
  const m1 = JSON.parse(JSON.stringify(base)); m1.recordTypes.province.validator.status = "not-ready";
  results.notReadyValidator = m.checkSchemaContract(m1).map(v => v.scope);
  const m2 = JSON.parse(JSON.stringify(base)); m2.recordTypes.settlement.serializer.status = "pending";
  results.notReadySerializer = m.checkSchemaContract(m2).map(v => v.scope);
  const m3 = JSON.parse(JSON.stringify(base)); m3.openSchemaItems = ["REVIEW-OPEN-1"];
  results.openItem = m.checkSchemaContract(m3).map(v => v.scope);
  const m4 = JSON.parse(JSON.stringify(base)); m4.recordTypes.border.version = 7;
  results.versionDrift = m.checkSchemaContract(m4).map(v => v.scope);
  const m5 = JSON.parse(JSON.stringify(base)); delete m5.recordTypes.province;
  results.missingType = m.checkSchemaContract(m5).map(v => v.scope);
  process.stdout.write(JSON.stringify(results));
});
""" % MODULE
)

print("R6 — the checker's mutation sensitivity")
check("R6", "the pristine contract yields ZERO violations", mutations["pristine"] == 0, f"{mutations['pristine']}")
check("R6", "a not-ready validator status is caught on the right scope",
      any(s == "contract.province.validator" for s in mutations["notReadyValidator"]), f"{mutations['notReadyValidator']}")
check("R6", "a not-ready serializer status is caught on the right scope",
      any(s == "contract.settlement.serializer" for s in mutations["notReadySerializer"]), f"{mutations['notReadySerializer']}")
check("R6", "an open schema item blocks the sign-off",
      any(s == "contract.openSchemaItems" for s in mutations["openItem"]), f"{mutations['openItem']}")
check("R6", "a version drift is caught on the record type's scope",
      any(s == "contract.border" for s in mutations["versionDrift"]), f"{mutations['versionDrift']}")
check("R6", "a missing record type is caught",
      any(s == "contract.province" for s in mutations["missingType"]), f"{mutations['missingType']}")

# ---- R7: the TC-0451 suite runs green ----------------------------------------
print("R7 — the TC-0451 suite (live run)")
import os

VITEST_JSON = f"{GAME}/.vitest/json/output.json"
if os.path.exists(VITEST_JSON):
    os.remove(VITEST_JSON)
proc = subprocess.run(
    ["corepack", "pnpm@12.30.1", "exec", "vitest", "run",
     "packages/sim-data/geo/tests/schema-contract.test.ts", "--reporter=json"],
    capture_output=True, text=True, timeout=600, cwd=GAME,
)
suite_ok = False
suite_detail = "parse failed"
try:
    with open(VITEST_JSON, encoding="utf-8") as f:
        payload = json.load(f)
    total = payload["numTotalTests"]
    failed = payload["numFailedTests"]
    suite_ok = total == 16 and failed == 0
    suite_detail = f"{total - failed}/{total} passed (exit {proc.returncode})"
except Exception:
    suite_detail = (proc.stdout[-200:] + proc.stderr[-200:])
check("R7", "TC-0451 green: 16 tests, 0 failures", suite_ok, suite_detail)

# ---- R8: the registration header ---------------------------------------------
print("R8 — the test-file registration")
header = open(TEST_FILE, encoding="utf-8").read(800)
check("R8", "@tst-id TC-0451 present", "@tst-id TC-0451" in header, "")
check("R8", "@tst-requirement WBS-008064 present", "@tst-requirement WBS-008064" in header, "")

# ---- verdict ------------------------------------------------------------------
print()
print(f"P05-RV-16: {len(passes)} passes, {len(failures)} failures")
if failures:
    print("FAILED:")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print("VERDICT: PASS — the WBS-008064 schema contract sign-off is verified independently.")
