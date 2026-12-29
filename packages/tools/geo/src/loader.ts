/**
 * loader.ts — the committed-artifact loader of the geo diagnostics tool
 * (WBS-008041): brotli blobs from data/geo, sha256-verified against the
 * dataset manifest before anything is measured (a stale or corrupted
 * blob can never feed a report).
 *
 * Shared by cli.ts (the command) and the tests. Deterministic: no clock,
 * no entropy — the same committed artifacts always produce the same
 * texts.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import type { DiagnosticsProvinceFeature, DiagnosticsTierSource } from "./diagnostics.ts";

interface ManifestEntry {
  sha256?: string;
  bytes: number;
}

function sha256(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

/** The verified JSON text of one committed brotli blob. */
export function loadBrotliText(geoDir: string, name: string): string {
  const compressed = readFileSync(join(geoDir, `${name}.br`));
  const text = brotliDecompressSync(compressed).toString("utf8");
  const manifest = JSON.parse(readFileSync(join(geoDir, "manifest.json"), "utf8")) as {
    outputs: Record<string, ManifestEntry>;
  };
  const entry = manifest.outputs[name];
  if (entry?.sha256 === undefined) throw new Error(`manifest has no sha256 for ${name}`);
  const digest = sha256(text);
  if (digest !== entry.sha256) {
    throw new Error(`${name}: decompressed sha256 ${digest} does not match the manifest ${entry.sha256}`);
  }
  return text;
}

/** The province features of the committed dataset (id + geometry). */
export function loadProvinceFeatures(geoDir: string): DiagnosticsProvinceFeature[] {
  const doc = JSON.parse(loadBrotliText(geoDir, "provinces.geojson")) as {
    features: { properties: { neId: number }; geometry: DiagnosticsProvinceFeature["geometry"] }[];
  };
  return doc.features.map((f) => ({ provinceId: f.properties.neId, geometry: f.geometry }));
}

/** The four committed LOD tier artifacts (WBS-008020) as JSON texts. */
export function loadTierSources(geoDir: string): DiagnosticsTierSource[] {
  return (["world", "regional", "province", "city"] as const).map((tier) => ({
    tier,
    json: loadBrotliText(geoDir, `tiers/${tier}.geojson`),
  }));
}
