/**
 * @tst-id TC-0420
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008047
 * @tst-wbs WBS-008047
 * @tst-owner GEO
 * @tst-status active
 *
 * Settlement point source acceptance locks (WBS-008047).
 *
 * The task acceptance is: "Source record lists 1 settlement source with
 * version, licence name and audit result; 100% public-domain or compatible;
 * 0 unaudited fields." This suite locks that hermetically against the
 * committed record, the source register and the raw blob itself:
 *
 *  - data/geo/settlements-source.json lists EXACTLY one settlement source;
 *  - every required field of the record is present (0 unaudited / empty);
 *  - the licence is public-domain or CC0 compatible for 100% of sources;
 *  - the record is pinned to register audit row LA-2026-005 (same sha256,
 *    same licence, same verdict) — the licence-audit-before-load rule;
 *  - the raw blob on disk matches the pinned sha256 and byte count;
 *  - blob characterization: 7,342 Point features, 100% named, unique ne_id
 *    identity, 0 null geometries, WGS84-valid coordinates.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GEO_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data", "geo");

interface SourceRecord {
  settlementSources: {
    name: string;
    dataset: string;
    version: string;
    origin: string;
    localPath: string;
    sha256: string;
    bytes: number;
    sourceClass: string;
    licence: { name: string; spdx: string | null; provenance: string };
    audit: {
      auditId: string;
      result: string;
      verdict: string;
      compatible: boolean;
      reviewer: string;
      date: string;
    };
    confidence: string;
    characteristics: { featureCount: number; geometryType: string; identityField: string };
  }[];
}

function loadRecord(): SourceRecord {
  return JSON.parse(readFileSync(join(GEO_DIR, "settlements-source.json"), "utf8")) as SourceRecord;
}

describe("TC-0420 settlement point source locks (WBS-008047)", () => {
  it("lists exactly 1 settlement source with version, licence name and audit result", () => {
    const record = loadRecord();
    expect(record.settlementSources.length).toBe(1);
    const src = record.settlementSources[0]!;
    // version, licence name, audit result — the three acceptance values
    expect(src.version).toBe("5.1.2");
    expect(src.licence.name.length).toBeGreaterThan(0);
    expect(src.audit.result).toBe("approved");
    expect(src.audit.verdict).toMatch(/^approved L[0-9]/);
    expect(src.audit.compatible).toBe(true);
  });

  it("is 100 percent public-domain or compatible (0 unaudited fields)", () => {
    const record = loadRecord();
    for (const src of record.settlementSources) {
      // licence compatibility: PD dedication or CC0 only
      expect(/public domain|CC0/i.test(src.licence.name)).toBe(true);
      // 0 unaudited fields: every required field is present and non-empty
      expect(src.name.length).toBeGreaterThan(0);
      expect(src.dataset.length).toBeGreaterThan(0);
      expect(src.origin.length).toBeGreaterThan(0);
      expect(src.localPath.length).toBeGreaterThan(0);
      expect(src.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(Number.isInteger(src.bytes)).toBe(true);
      expect(src.bytes).toBeGreaterThan(0);
      expect(src.sourceClass).toBe("settlement-points");
      expect(src.licence.provenance.length).toBeGreaterThan(0);
      expect(existsSync(join(GEO_DIR, "..", "..", src.licence.provenance))).toBe(true);
      expect(src.audit.auditId.length).toBeGreaterThan(0);
      expect(src.audit.reviewer.length).toBeGreaterThan(0);
      expect(src.audit.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(src.confidence).toBe("documented");
    }
  });

  it("is pinned to register audit row LA-2026-005 (audit before any load)", () => {
    const register = JSON.parse(readFileSync(join(GEO_DIR, "source-register.json"), "utf8")) as {
      audits: {
        auditId: string;
        source: { dataset: string; version: string; sha256: string; sourceClass: string };
        licence: { name: string };
        verdict: string;
      }[];
    };
    const rows = register.audits.filter((a) => a.source.sourceClass === "settlement-points");
    expect(rows.length).toBe(1);
    const row = rows[0]!;
    const src = loadRecord().settlementSources[0]!;
    expect(row.auditId).toBe(src.audit.auditId);
    expect(row.auditId).toBe("LA-2026-005");
    expect(row.source.sha256).toBe(src.sha256);
    expect(row.source.dataset).toBe(src.dataset);
    expect(row.source.version).toBe(src.version);
    expect(row.licence.name).toBe(src.licence.name);
    expect(row.verdict).toBe(src.audit.verdict);
  });

  it("matches the raw blob on disk: pinned sha256 and byte count", () => {
    const src = loadRecord().settlementSources[0]!;
    const blobPath = join(GEO_DIR, "..", "..", src.localPath);
    expect(existsSync(blobPath)).toBe(true);
    const buf = readFileSync(blobPath);
    expect(statSync(blobPath).size).toBe(src.bytes);
    const digest = createHash("sha256").update(buf).digest("hex");
    expect(digest).toBe(src.sha256);
    // and the manifest (regenerated by scripts/build-geo-data.mjs) pins it too
    const manifest = JSON.parse(readFileSync(join(GEO_DIR, "manifest.json"), "utf8")) as {
      inputs: Record<string, { sha256: string; bytes: number }>;
    };
    const entry = manifest.inputs["ne_10m_populated_places_simple.geojson"];
    expect(entry?.sha256).toBe(src.sha256);
    expect(entry?.bytes).toBe(src.bytes);
  });

  it("blob characterization: 7,342 named Point features, unique identity, valid WGS84", () => {
    const src = loadRecord().settlementSources[0]!;
    const blob = JSON.parse(
      readFileSync(join(GEO_DIR, "..", "..", src.localPath), "utf8"),
    ) as {
      features: {
        properties: Record<string, unknown>;
        geometry: { type: string; coordinates: number[] } | null;
      }[];
    };
    const feats = blob.features;
    // count locked to the record (the blob is byte-pinned, so this is exact)
    expect(feats.length).toBe(src.characteristics.featureCount);
    expect(feats.length).toBe(7342);
    expect(feats.filter((f) => f.geometry === null).length).toBe(0);
    expect(feats.every((f) => f.geometry?.type === src.characteristics.geometryType)).toBe(true);
    // 100% named
    expect(feats.filter((f) => !String(f.properties.name ?? "").trim()).length).toBe(0);
    // identity field is unique (stable source identity, no doubles)
    const ids = new Set(feats.map((f) => f.properties["ne_id"]));
    expect(ids.size).toBe(feats.length);
    // every coordinate inside the WGS84 domain
    for (const f of feats) {
      const coords = f.geometry!.coordinates;
      const lon = coords[0]!;
      const lat = coords[1]!;
      expect(Number.isFinite(lon) && Math.abs(lon) <= 180).toBe(true);
      expect(Number.isFinite(lat) && Math.abs(lat) <= 90).toBe(true);
    }
  });
});
