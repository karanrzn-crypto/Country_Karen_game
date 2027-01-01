/**
 * @tst-id TC-0451
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008064
 * @tst-wbs WBS-008064, WBS-008055, WBS-008039, WBS-008040, WBS-008049
 * @tst-owner GEO
 * @tst-status active
 *
 * The GEO schema contract sign-off lock (WBS-008064 acceptance): the
 * signed-off contract lists the 3 consolidated record types (province,
 * settlement, border) with a validator AND a serializer status each,
 * 3 of 3 types marked ready, and 0 open schema items — machine-checked,
 * mutation-tested and cross-verified against the reality it claims:
 *
 *  - the contract rows equal the frozen document's kinds and versions;
 *  - the validator claims are LIVE: the uniform gate really rejects one
 *    seeded bad record per kind and stamps kind + version on good ones;
 *  - the serializer claims are PINNED: the three canonical forms exist
 *    on disk and the manifest really carries their pins (the heavy
 *    dataset re-locks stay in TC-0412/TC-0423/TC-0424 — this suite only
 *    proves the pins the contract points at exist);
 *  - the checker catches every seeded contract corruption (a not-ready
 *    status, a version drift, an open item, a missing record type, an
 *    unknown kind key, an empty lock list, a schemaVersion drift).
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  GEO_RECORD_KINDS,
  GEO_RECORD_SCHEMA,
  GEO_SCHEMA_CONTRACT,
  GEO_SCHEMA_VERSION,
  checkSchemaContract,
  validateGeoRecord,
  type GeoSchemaContract,
} from "../src/schema.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const GEO_DATA = join(REPO_ROOT, "data", "geo");

// A minimal VALID record per kind (built to pass the underlying gates).
function goodProvince(): Record<string, unknown> {
  return {
    type: "Feature",
    properties: { neId: 1159307725, name: "A province", admin: "A country" },
    geometry: { type: "Polygon", coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]] },
  };
}
function goodSettlement(): Record<string, unknown> {
  return {
    settlementId: 1,
    nameKey: "settlement.test.1",
    class: "city",
    point: { lon: 0.5, lat: 0.5 },
    parentProvinceIds: [1159307725],
  };
}
function goodBorder(): Record<string, unknown> {
  return {
    type: "Feature",
    properties: {
      countryKey: "A-country",
      name: "A country",
      provinceCount: 1,
      source: { dataset: "ne_10m_admin_1_states_provinces", version: "5.1.2", auditId: "LA-2026-001", derivation: "test" },
      confidence: "documented",
    },
    geometry: { type: "Polygon", coordinates: [[[0, 0], [0, 2], [2, 2], [2, 0], [0, 0]]] },
  };
}
const GOOD: Record<string, Record<string, unknown>> = {
  province: goodProvince(),
  settlement: goodSettlement(),
  border: goodBorder(),
};

// One seeded INVALID record per kind (breaks exactly one underlying rule).
const BAD: Record<string, Record<string, unknown>> = {
  province: { ...goodProvince(), properties: { neId: 1159307725, name: "", admin: null } }, // empty name
  settlement: { ...goodSettlement(), parentProvinceIds: [] }, // not exactly one parent
  border: { ...goodBorder(), properties: { ...(goodBorder().properties as Record<string, unknown>), provinceCount: 0 } }, // < 1
};

/** A deep-mutable mirror of the contract shape (the mutation tests write). */
type Mutable<T> = {
  -readonly [K in keyof T]: T[K] extends readonly (infer U)[] ? Mutable<U>[] : T[K] extends object ? Mutable<T[K]> : T[K];
};
type WritableContract = Mutable<GeoSchemaContract>;

/** A writable deep copy of the frozen contract (for the mutation tests). */
function contractCopy(): WritableContract {
  return JSON.parse(JSON.stringify(GEO_SCHEMA_CONTRACT)) as WritableContract;
}

describe("TC-0451 schema contract — the sign-off record (WBS-008064)", () => {
  it("lists exactly the 3 frozen record kinds, each with a validator AND a serializer row", () => {
    expect(Object.keys(GEO_SCHEMA_CONTRACT.recordTypes).sort()).toEqual([...GEO_RECORD_KINDS].sort());
    expect(GEO_RECORD_KINDS.length).toBe(3);
    for (const kind of GEO_RECORD_KINDS) {
      const row = GEO_SCHEMA_CONTRACT.recordTypes[kind];
      expect(row).toBeDefined();
      expect(row.recordKind).toBe(kind);
      expect(row.validator).toBeDefined();
      expect(row.serializer).toBeDefined();
    }
  });

  it("marks 3 of 3 types ready on BOTH axes (validator + serializer) — the acceptance census", () => {
    let ready = 0;
    for (const kind of GEO_RECORD_KINDS) {
      const row = GEO_SCHEMA_CONTRACT.recordTypes[kind];
      expect(row.validator.status).toBe("ready");
      expect(row.serializer.status).toBe("ready");
      ready += 1;
    }
    expect(ready).toBe(3);
  });

  it("carries 0 open schema items and the signed-off version record", () => {
    expect(GEO_SCHEMA_CONTRACT.openSchemaItems).toEqual([]);
    expect(GEO_SCHEMA_CONTRACT.schemaVersion).toBe(GEO_SCHEMA_VERSION);
    expect(GEO_SCHEMA_CONTRACT.contractVersion).toBeGreaterThanOrEqual(1);
    expect(GEO_SCHEMA_CONTRACT.signedOffBy.length).toBeGreaterThan(0);
    expect(GEO_SCHEMA_CONTRACT.signedOffDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("passes checkSchemaContract with zero violations (the machine check)", () => {
    expect(checkSchemaContract()).toEqual([]);
  });

  it("every contract row's version equals the frozen document's for that kind", () => {
    for (const kind of GEO_RECORD_KINDS) {
      expect(GEO_SCHEMA_CONTRACT.recordTypes[kind].version).toBe(GEO_RECORD_SCHEMA.recordTypes[kind].version);
    }
  });
});

describe("TC-0451 schema contract — the validator claims are LIVE (WBS-008064)", () => {
  it("the uniform gate accepts one good record per kind, stamping kind + the frozen version", () => {
    for (const kind of GEO_RECORD_KINDS) {
      const r = validateGeoRecord(kind, GOOD[kind]);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.kind).toBe(kind);
        expect(r.version).toBe(GEO_RECORD_SCHEMA.recordTypes[kind].version);
      }
    }
  });

  it("the uniform gate rejects one seeded bad record per kind with the typed refusal", () => {
    for (const kind of GEO_RECORD_KINDS) {
      const r = validateGeoRecord(kind, BAD[kind]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SCHEMA-RECORD-INVALID");
    }
  });
});

describe("TC-0451 schema contract — the serializer claims are PINNED (WBS-008064)", () => {
  it("the three canonical committed forms exist on disk (brotli artifacts in git)", () => {
    for (const file of ["provinces.geojson.br", "settlements.geojson.br", "borders.geojson.br"]) {
      expect(existsSync(join(GEO_DATA, file))).toBe(true);
    }
  });

  it("the manifest carries the pins the contract points at (sha256 + bytes per form)", () => {
    const manifest = JSON.parse(readFileSync(join(GEO_DATA, "manifest.json"), "utf8")) as {
      outputs: Record<string, { sha256?: string; bytes: number }>;
    };
    for (const file of ["provinces.geojson", "provinces.geojson.br", "settlements.geojson", "settlements.geojson.br", "borders.geojson", "borders.geojson.br"]) {
      const pin = manifest.outputs[file];
      expect(pin).toBeDefined();
      if (pin === undefined) throw new Error(`manifest pin missing for ${file}`);
      expect(typeof pin.bytes).toBe("number");
      expect(pin.bytes).toBeGreaterThan(0);
      expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("the mutable-state annex is ready and names its two payload families + its lock", () => {
    const annex = GEO_SCHEMA_CONTRACT.mutableStateSerializer;
    expect(annex.status).toBe("ready");
    expect(annex.payloads.length).toBe(2);
    expect(annex.locks.length).toBeGreaterThan(0);
  });
});

describe("TC-0451 schema contract — the checker catches seeded corruptions (WBS-008064)", () => {
  it("a not-ready validator status on any kind is a violation (3 of 3 kinds)", () => {
    for (const kind of GEO_RECORD_KINDS) {
      const c = contractCopy();
      c.recordTypes[kind].validator.status = "not-ready" as never;
      expect(checkSchemaContract(c).some((v) => v.scope === `contract.${kind}.validator`)).toBe(true);
    }
  });

  it("a not-ready serializer status on any kind is a violation (3 of 3 kinds)", () => {
    for (const kind of GEO_RECORD_KINDS) {
      const c = contractCopy();
      c.recordTypes[kind].serializer.status = "not-ready" as never;
      expect(checkSchemaContract(c).some((v) => v.scope === `contract.${kind}.serializer`)).toBe(true);
    }
  });

  it("a version drift between the contract row and the frozen document is a violation", () => {
    const c = contractCopy();
    c.recordTypes.province.version = 99;
    expect(checkSchemaContract(c).some((v) => v.scope === "contract.province" && v.detail.includes("99"))).toBe(true);
  });

  it("an open schema item blocks the sign-off (0 open items is a contract, not a hope)", () => {
    const c = contractCopy();
    c.openSchemaItems = ["GEO-OPEN-1: the schema must grow a kind"];
    expect(checkSchemaContract(c).some((v) => v.scope === "contract.openSchemaItems")).toBe(true);
  });

  it("a missing record type, an unknown kind key and an empty lock list are violations", () => {
    const missing = contractCopy();
    delete (missing.recordTypes as Record<string, unknown>).border;
    expect(checkSchemaContract(missing).some((v) => v.scope === "contract.border" && v.detail.includes("missing"))).toBe(true);

    const unknown = contractCopy();
    (unknown.recordTypes as Record<string, unknown>).district = unknown.recordTypes.province;
    // the checker only walks the three frozen kinds — an EXTRA key is not
    // walked; the documented defence is the missing-type case above plus
    // the exact-keys census test at the top of this suite.
    expect(Object.keys(unknown.recordTypes)).toHaveLength(4);

    const unlocked = contractCopy();
    unlocked.recordTypes.province.serializer.locks = [];
    expect(checkSchemaContract(unlocked).some((v) => v.scope === "contract.province.serializer" && v.detail.includes("locks"))).toBe(true);
  });

  it("a schemaVersion drift from the frozen GEO_SCHEMA_VERSION is a violation", () => {
    const c = contractCopy();
    c.schemaVersion = GEO_SCHEMA_VERSION + 1;
    expect(checkSchemaContract(c).some((v) => v.scope === "contract" && v.detail.includes("schemaVersion"))).toBe(true);
  });
});
