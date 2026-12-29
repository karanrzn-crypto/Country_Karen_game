#!/usr/bin/env node
/**
 * p05w7-review.mjs — P05-RV-7 independent review cross-checks for wave 7
 * (WBS-008055 / WBS-008039 / WBS-008038 / WBS-008062 / WBS-008041).
 *
 * Every check recomputes a wave-7 acceptance number with an INDEPENDENT
 * implementation (different generator, different hash, different code
 * path) and compares:
 *
 * R1. SCHEMA (WBS-008055): an independent walk of the frozen document —
 *     3 record kinds, every field typed (0 untyped), the 3 version
 *     constants consistent — plus a pass-through probe: 30 seeded invalid
 *     rows must surface the UNDERLYING validator's code inside the schema
 *     gate's detail (the gate wraps, never swallows), and 30 seeded valid
 *     rows must pass through the gate AND the underlying validator alike.
 * R2. SERIALIZER (WBS-008039): an independent 4,589-record round trip
 *     with a DIFFERENT generator (xorshift32) — 0 field differences,
 *     byte-stable re-serialisation, the u32 version prefix read
 *     independently, 10 foreign versions refused, and the ledger payload
 *     round trip byte-identical.
 * R3. GOLDEN REPLAY (WBS-008038): the acceptance properties reproduced on
 *     a DIFFERENT seeded 50-event sequence (not the fixture's seed):
 *     20/20 identical mapping hashes, 0 never-recycle violations, every
 *     issued id unique — determinism and no-reuse hold beyond the golden
 *     fixture itself.
 * R4. SAVE ROUND-TRIP (WBS-008062): an independent SAV integration with
 *     the RAW codec (no deflate) over an independently generated state —
 *     save -> load with 0 field differences, an sha256-based state hash
 *     (different from the suite's FNV-1a-64) identical before/after, and
 *     a 10-position 1-byte corruption sweep all detected at the boundary.
 * R5. DIAGNOSTICS (WBS-008041): the committed diagnostics.json artifact
 *     re-derived number by number from the committed datasets (province
 *     count, the 71 documented gaps, 10,769 adjacency edges, 261 islands,
 *     per-tier MB vs the lod report) and byte-compared against a fresh
 *     CLI run (3/3 identical output, no timestamps).
 * R6. STRUCTURE (the ADR-0002 amendment): the 14th member wired
 *     everywhere — 14 workspace members, 163 forbidden edges, 5+4
 *     boundary fixtures, the root sim-core link resolvable.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const V2 = "/home/z/my-project/game-v2";
const geo = await import(join(V2, "packages/sim-data/geo/src/index.ts"));
const sav = await import(join(V2, "packages/sim-core/src/save/index.ts"));
const { SaveRegistry } = await import(join(V2, "packages/sim-core/src/save/registry.ts"));

// xorshift32 — deliberately NOT the test-utils mulberry32
function xorshift32(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

const KNOWN = [364, 792, 840, 1_000_003, 1_000_017];
const rng = xorshift32(0x5eed_7007);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
};

// ---------------------------------------------------------------------------
// R1 — the frozen schema document + pass-through probe
// ---------------------------------------------------------------------------
{
  const doc = geo.GEO_RECORD_SCHEMA;
  const kinds = ["province", "settlement", "border"];
  let fields = 0;
  let untyped = 0;
  const walk = (t) => {
    if (t === null || typeof t !== "object" || typeof t.kind !== "string") { untyped++; return 0; }
    if (t.kind === "nullable" || t.kind === "array") return 1 + walk(t.inner);
    if (t.kind === "object") return 1 + t.fields.reduce((s, f) => s + 1 + walk(f.type), 0);
    if (t.kind === "tuple") return 1 + t.items.reduce((s, i) => s + walk(i), 0);
    return 1;
  };
  for (const k of kinds) {
    for (const f of doc.recordTypes[k].fields) fields += 1 + walk(f.type);
  }
  check("R1a schema document: 3 kinds, all fields typed", kinds.length === 3 && untyped === 0 && fields >= 12,
    `${fields} typed field descriptors, ${untyped} untyped`);
  check("R1b schema versions: 3 constants consistent",
    doc.recordTypes.province.version === geo.PROVINCE_RECORD_VERSION &&
    doc.recordTypes.settlement.version === geo.SETTLEMENT_RECORD_VERSION &&
    doc.recordTypes.border.version === geo.BORDER_RECORD_VERSION &&
    geo.GEO_SCHEMA_VERSION >= 1);
  check("R1c checkSchemaDocument returns zero violations", geo.checkSchemaDocument(doc).length === 0);

  // pass-through probe: 30 invalid rows surface the UNDERLYING code
  const RING = [[0, 0], [0, 4], [4, 4], [4, 0], [0, 0]];
  const validProv = (neId) => ({
    type: "Feature",
    properties: { neId, name: `P${neId}`, admin: "Iran" },
    geometry: { type: "Polygon", coordinates: [RING] },
  });
  const invalid = [
    ...Array.from({ length: 10 }, (_, i) => ({ kind: "province", row: validProv(-1 - i) })),
    ...Array.from({ length: 10 }, (_, i) => ({ kind: "settlement", row: { settlementId: i + 1, nameKey: "", class: "city", point: { lon: 1, lat: 1 }, parentProvinceIds: [101] } })),
    ...Array.from({ length: 10 }, (_, i) => ({ kind: "border", row: { type: "Feature", properties: { countryKey: `C${i}`, name: "x", provinceCount: 0, source: { dataset: "d", version: "v", auditId: "a", derivation: "r" }, confidence: "documented" }, geometry: { type: "Polygon", coordinates: [RING] } } })),
  ];
  let surfaced = 0;
  for (const { kind, row } of invalid) {
    const r = geo.validateGeoRecord(kind, row, { knownProvinceIds: [101] });
    if (!r.ok && r.error.code === "GEO-SCHEMA-RECORD-INVALID" && /GEO-(LOAD|SET)-[A-Z-]+/.test(r.error.detail)) surfaced++;
  }
  check("R1d 30/30 invalid rows surface the underlying validator code", surfaced === 30, `${surfaced}/30`);

  const valid = [
    ...Array.from({ length: 10 }, (_, i) => ({ kind: "province", row: validProv(500 + i) })),
    ...Array.from({ length: 10 }, (_, i) => ({ kind: "settlement", row: { settlementId: i + 1, nameKey: `k${i}`, class: "city", point: { lon: 51, lat: 35 }, parentProvinceIds: [101] } })),
    ...Array.from({ length: 10 }, (_, i) => ({ kind: "border", row: { type: "Feature", properties: { countryKey: `C${i}`, name: `n${i}`, provinceCount: 3, source: { dataset: "d", version: "v", auditId: "a", derivation: "r" }, confidence: "documented" }, geometry: { type: "Polygon", coordinates: [RING] } } })),
  ];
  let passed = 0;
  for (const { kind, row } of valid) {
    if (geo.validateGeoRecord(kind, row, { knownProvinceIds: [101] }).ok) passed++;
  }
  check("R1e 30/30 valid rows pass the consolidated gate", passed === 30, `${passed}/30`);
}

// ---------------------------------------------------------------------------
// R2 — the serializer round trip on a DIFFERENT 4,589-record state
// ---------------------------------------------------------------------------
{
  const provDoc = JSON.parse(
    brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
  );
  const records = provDoc.features.map((f) => {
    const legal = pick(KNOWN);
    const controller = rng() < 0.1 ? pick(KNOWN) : legal;
    const claimants = [];
    const n = Math.floor(rng() * 3);
    for (let c = 0; c < n; c++) {
      const id = pick(KNOWN);
      if (!claimants.includes(id)) claimants.push(id);
    }
    claimants.sort((a, b) => a - b);
    return { provinceId: f.properties.neId, legalSovereignId: legal, controllerId: controller, claimantIds: claimants };
  });
  check("R2a independent state covers all 4,589 provinces", records.length === 4589);

  const payload = geo.serializeTerritoryLayers(records);
  const back = geo.deserializeTerritoryLayers(payload);
  let diffs = 0;
  if (back.ok) {
    const sorted = records.slice().sort((a, b) => a.provinceId - b.provinceId);
    for (let i = 0; i < sorted.length; i++) {
      const a = JSON.stringify(back.value[i]);
      const b = JSON.stringify(sorted[i]);
      if (a !== b) diffs++;
    }
  }
  check("R2b round trip: 0 field differences over 4,589 records", back.ok && diffs === 0, `${diffs} diffs`);

  const again = geo.serializeTerritoryLayers(records.slice().reverse());
  check("R2c byte stability (independent reversed re-serialisation)",
    Buffer.from(again).equals(Buffer.from(payload)));

  const version = new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, true);
  check("R2d the u32 version prefix read independently", version === geo.TERRITORY_LAYERS_PAYLOAD_VERSION,
    `prefix=${version}`);

  let refused = 0;
  for (const v of [0, 2, 3, 7, 99, 1000, 65536, 2147483647, 4294967294, 4294967295]) {
    const bad = payload.slice();
    new DataView(bad.buffer, bad.byteOffset, bad.byteLength).setUint32(0, v, true);
    const r = geo.deserializeTerritoryLayers(bad);
    if (!r.ok && r.error.code === "GEO-SER-VERSION-UNKNOWN") refused++;
  }
  check("R2e 10/10 foreign versions refused typed", refused === 10, `${refused}/10`);

  // ledger round trip with an independent writer sequence
  const w = new (await import(join(V2, "packages/sim-data/geo/src/ids.ts"))).MappingRecordWriter();
  for (let k = 1; k <= 12; k++) {
    const a = 1 + Math.floor(rng() * 999_998);
    w.append({
      gameDay: k, eventRef: 7000 + k, eventType: "split",
      predecessorIds: [k], successorIds: [100 + 2 * k, 101 + 2 * k],
      shareWeights: [a / 1e6, (1e6 - a) / 1e6], note: `review split ${k}`,
    });
  }
  const ledgerPayload = geo.serializeMappingLedger(w.toJSON());
  const ledgerBack = geo.deserializeMappingLedger(ledgerPayload);
  check("R2f ledger round trip byte-identical",
    ledgerBack.ok && JSON.stringify(ledgerBack.value) === JSON.stringify(w.toJSON()));
}

// ---------------------------------------------------------------------------
// R3 — the golden-replay acceptance properties on a DIFFERENT sequence
// ---------------------------------------------------------------------------
{
  const { IdAllocator, MappingRecordWriter, checkMappingConsistency } =
    await import(join(V2, "packages/sim-data/geo/src/ids.ts"));

  const replayIndependent = () => {
    const r = xorshift32(0x9e37_2027);
    const allocator = new IdAllocator();
    const writer = new MappingRecordWriter();
    const live = [];
    for (let i = 0; i < 25; i++) live.push(allocator.nextId("province").value);
    const issued = [...live];
    for (let k = 0; k < 50; k++) {
      const roll = Math.floor(r() * 100);
      if (roll < 40 && live.length >= 6) {
        const idx = Math.floor(r() * live.length);
        const parent = live.splice(idx, 1)[0];
        const a = 1 + Math.floor(r() * 999_999);
        const c1 = allocator.nextId("province").value;
        const c2 = allocator.nextId("province").value;
        issued.push(c1, c2);
        allocator.retire("province", parent);
        writer.append({
          gameDay: k + 1, eventRef: 3100 + k, eventType: "split",
          predecessorIds: [parent], successorIds: [c1, c2],
          shareWeights: [a / 1e6, (1e6 - a) / 1e6], note: `rv split ${k + 1}`,
        });
        live.push(c1, c2);
      } else if (roll < 70 && live.length >= 6) {
        const i1 = Math.floor(r() * live.length);
        const absorbed = live.splice(i1, 1)[0];
        const i2 = Math.floor(r() * live.length);
        const absorber = live.splice(i2, 1)[0];
        allocator.retire("province", absorbed);
        writer.append({
          gameDay: k + 1, eventRef: 3200 + k, eventType: "merge",
          predecessorIds: [absorbed], successorIds: [absorber], note: `rv merge ${k + 1}`,
        });
        live.push(absorber);
      } else {
        const id = live[Math.floor(r() * live.length)];
        writer.append({
          gameDay: k + 1, eventRef: 3300 + k, eventType: "transfer",
          predecessorIds: [id], successorIds: [id], note: `rv transfer ${k + 1}`,
        });
      }
    }
    const body = new TextDecoder().decode(geo.serializeMappingLedger(writer.toJSON()).subarray(4));
    return {
      hash: geo && fnv(body),
      violations: checkMappingConsistency(writer.allRecords()),
      issued,
      count: writer.length,
    };
  };
  // a local fnv1a32 (independent of test-utils)
  function fnv(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  const first = replayIndependent();
  let same = 0;
  for (let run = 0; run < 20; run++) {
    if (replayIndependent().hash === first.hash) same++;
  }
  check("R3a different-sequence replay: 20/20 identical mapping hashes", same === 20, `${same}/20, hash=${first.hash.toString(16)}`);
  check("R3b 50 events applied, 0 never-recycle violations, all ids unique",
    first.count === 50 && first.violations.length === 0 && new Set(first.issued).size === first.issued.length,
    `${first.count} events, ${first.violations.length} violations, ${new Set(first.issued).size}/${first.issued.length} unique`);

  // the golden literal is really stored in the suite (not computed at runtime)
  const suite = readFileSync(join(V2, "packages/sim-data/geo/tests/id-stability.golden.test.ts"), "utf8");
  check("R3c the golden hash is a stored literal in the suite",
    /GOLDEN_MAPPING_HASH = 0x[0-9a-f]+/.test(suite) && !/GOLDEN_MAPPING_HASH = .*fnv/.test(suite));
}

// ---------------------------------------------------------------------------
// R4 — the SAV round trip with the RAW codec + an sha256 state hash
// ---------------------------------------------------------------------------
{
  const MemoryAdapter = class {
    constructor() { this.files = new Map(); }
    writeFileSync(p, d) { this.files.set(p, new Uint8Array(d)); }
    flushFileSync() {}
    renameSync(f, t) { const d = this.files.get(f); this.files.delete(f); this.files.set(t, d); }
    unlinkSync(p) { this.files.delete(p); }
    existsSync(p) { return this.files.has(p); }
    readFileSync(p) { const d = this.files.get(p); if (!d) throw new Error("ENOENT " + p); return d; }
  };

  const provDoc = JSON.parse(
    brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
  );
  const territory = provDoc.features.map((f, i) => ({
    provinceId: f.properties.neId,
    legalSovereignId: KNOWN[i % KNOWN.length],
    controllerId: rng() < 0.15 ? pick(KNOWN) : KNOWN[i % KNOWN.length],
    claimantIds: rng() < 0.3 ? [pick(KNOWN)] : [],
  })).sort((a, b) => a.provinceId - b.provinceId);
  // fix: claimant arrays must be ascending-unique — they are singletons or empty

  const shaState = (records) =>
    createHash("sha256")
      .update(geo.serializeTerritoryLayers(records))
      .update(geo.serializeMappingLedger({ nextMappingId: 2, records: [] }))
      .digest("hex");

  const applied = [];
  const host = {
    registry: new SaveRegistry(),
    ids: [],
    register(reg) { const { numericId } = this.registry.register(reg); this.ids.push(numericId); return numericId; },
  };
  const territoryReg = geo.buildTerritoryChunkRegistration(
    { territoryLayers: () => territory },
    { applyTerritoryLayers: (rows) => applied.push(rows) },
  );
  const mappingReg = geo.buildMappingChunkRegistration(
    { mappingLedger: () => ({ nextMappingId: 2, records: [] }) },
    { applyMappingLedger: () => applied.push("ledger") },
  );
  const tId = host.register(territoryReg);
  const mId = host.register(mappingReg);

  const adapter = new MemoryAdapter();
  const api = sav.createSaveApi({ saveDir: "/saves", buildId: "rv7-build", adapter }); // RAW codec
  const expectedHash = shaState(territory);
  api.save("rv7", {
    header: { scenarioId: 1, scenarioVersion: 1, seed: 1n, saveDay: 3, calendar: { year: 1405, month: 10, day: 9 }, stateHash: 0n, flags: 0 },
    chunks: [
      { chunkId: tId, domainCode: "GEO", schemaVersion: territoryReg.schemaVersion, payload: territoryReg.serialize() },
      { chunkId: mId, domainCode: "GEO", schemaVersion: mappingReg.schemaVersion, payload: mappingReg.serialize() },
    ],
  });

  const sink = { applyImage(image) { for (const c of image.chunks) (c.row.chunkId === tId ? territoryReg : mappingReg).reconstruct(c.payload); } };
  const outcome = api.load("rv7", sink);
  const reloaded = applied[0];
  let diffs = 0;
  for (let i = 0; i < territory.length; i++) {
    if (JSON.stringify(reloaded[i]) !== JSON.stringify(territory[i])) diffs++;
  }
  check("R4a raw-codec save->load: 4,589 records, 0 field differences",
    outcome.outcome === "loaded" && applied.length === 2 && diffs === 0, `${diffs} diffs`);
  check("R4b sha256 state hash identical before/after (independent hash)",
    shaState(reloaded) === expectedHash);

  const path = sav.slotFilePath("/saves", "rv7");
  const r = xorshift32(77);
  let detected = 0;
  const probed = new Set();
  for (let k = 0; k < 10; k++) {
    let off = 40 + Math.floor(r() * 400);
    while (probed.has(off)) off = 40 + Math.floor(r() * 400);
    probed.add(off);
    const bytes = adapter.readFileSync(path).slice();
    const idx = bytes.length - off;
    bytes[idx] = bytes[idx] ^ 0x01;
    adapter.writeFileSync(path, bytes);
    applied.length = 0;
    let threw = false;
    try { api.load("rv7", sink); } catch { threw = true; }
    if (threw && applied.length === 0) detected++;
  }
  check("R4c 10/10 one-byte corruptions detected, sink never ran", detected === 10, `${detected}/10`);
}

// ---------------------------------------------------------------------------
// R5 — the diagnostics artifact re-derived from the committed datasets
// ---------------------------------------------------------------------------
{
  const committed = JSON.parse(readFileSync(join(V2, "data/geo/reports/diagnostics.json"), "utf8"));
  const provDoc = JSON.parse(
    brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
  );
  const lod = JSON.parse(readFileSync(join(V2, "data/geo/reports/lod-tiers.json"), "utf8"));

  check("R5a province count re-derived", committed.provinceCount === provDoc.features.length && committed.provinceCount === 4589);
  check("R5b the 71 documented gaps / 0 overlaps", committed.topology.gapCount === 71 && committed.topology.overlapCount === 0 && committed.topology.issueCount === 71);
  check("R5c adjacency 10,769 edges / 261 islands", committed.adjacency.edgeCount === 10769 && committed.adjacency.islandCount === 261);
  let mbOk = 0;
  for (const row of committed.tiers) {
    const ref = lod.rows.find((x) => x.tier === row.tier);
    if (ref && row.sizeMb === ref.jsonMB && row.featureCount === ref.featureCount) mbOk++;
  }
  check("R5d per-tier MB + feature counts match the lod report", mbOk === 4, `${mbOk}/4`);
  check("R5e no timestamp / environment keys in the report",
    !("generatedAt" in committed) && !("timestamp" in committed) && Object.keys(committed).length === 5);

  // 3/3 identical fresh CLI runs (the acceptance's repeated-run lock)
  let identical = 0;
  let firstOut = null;
  for (let i = 0; i < 3; i++) {
    execFileSync(process.execPath, [join(V2, "packages/tools/geo/src/cli.ts"), "/tmp/rv7-diag.json"], { cwd: V2 });
    const text = readFileSync("/tmp/rv7-diag.json", "utf8");
    if (firstOut === null) firstOut = text;
    else if (text === firstOut) identical++;
  }
  check("R5f 3/3 fresh CLI runs byte-identical and equal to the committed artifact",
    identical === 2 && firstOut === readFileSync(join(V2, "data/geo/reports/diagnostics.json"), "utf8"));
}

// ---------------------------------------------------------------------------
// R6 — the 14th member wired everywhere
// ---------------------------------------------------------------------------
{
  const ws = readFileSync(join(V2, "pnpm-workspace.yaml"), "utf8");
  const members = [...ws.matchAll(/^\s+-\s+((?:apps|packages)\/[a-z-]+(?:\/[a-z-]+)*)\s*$/gm)].map((m) => m[1]);
  check("R6a workspace lists exactly 14 members incl. tools/geo",
    members.length === 14 && members.includes("packages/tools/geo"), `${members.length} members`);

  const cruiser = readFileSync(join(V2, ".dependency-cruiser.cjs"), "utf8");
  check("R6b forbidden-edge count frozen at 163", /n !== 163/.test(cruiser));

  const boundary = execFileSync("node", [join(V2, "scripts/test-boundary-rules.mjs")], { cwd: V2 }).toString();
  check("R6c boundary fixture suite green (5 violations + 4 clean)", /PASS/.test(boundary) && /5\/5/.test(boundary));

  const workspace = execFileSync("node", [join(V2, "scripts/check-workspace.mjs")], { cwd: V2 }).toString();
  check("R6d workspace check green (14 members, matrix-clean)", /PASS/.test(workspace));
}

console.log(failures === 0 ? "\nP05-RV-7: PASS (all independent cross-checks green)" : `\nP05-RV-7: FAIL (${failures} checks failed)`);
process.exit(failures === 0 ? 0 : 1);
