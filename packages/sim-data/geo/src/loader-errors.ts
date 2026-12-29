/**
 * loader-errors.ts — typed rejection of malformed province, border and
 * claims records (WBS-008040).
 *
 * Strict loaders for the three committed GEO record families. Every
 * rejection is a TYPED error that names the record ID and the broken
 * rule (the acceptance's "naming the record ID and rule broken"):
 *
 *  - PROVINCE records (provinces.geojson features, WBS-008016): the
 *    GeoJSON Feature envelope — `properties.neId` a positive integer,
 *    `properties.name` non-empty, `properties.admin` string-or-null
 *    (null is legitimate in the committed data) and a non-null closed
 *    Polygon/MultiPolygon `geometry` (every ring >= 4 positions,
 *    explicitly closed); batch-level unique neIds.
 *  - BORDER records (borders.geojson features, WBS-008027): the same
 *    Feature envelope — non-empty `properties.countryKey` and `name`,
 *    integer `provinceCount` >= 1, a complete `properties.source` record
 *    (dataset/version/auditId/derivation all non-empty), a confidence
 *    tier and non-null closed `geometry`; batch-level unique countryKeys.
 *  - CLAIM rows (claims.json rows, WBS-008027): a flat row — a non-empty
 *    markers list with values from {iso-tilde, dispute-note} (normalised
 *    to the canonical order), confidence exactly "documented" (the
 *    committed table's single tier), an identity (neId or name non-null),
 *    a string-or-null note and string-or-null verbatim source fields;
 *    batch-level unique non-null neIds.
 *
 * Loading is ALL-OR-NOTHING: the batch loader stops at the FIRST
 * malformed row and returns the typed error with that row's index — a
 * malformed record can never be loaded silently. The single-record
 * validators power data audits row by row. Recovery screens are not
 * part of this task.
 *
 * Determinism: pure validation, no clock, no entropy, no Map/Set
 * iteration (point-lookup Sets for batch uniqueness only;
 * LINT-DET-DATE/RAND/ORDER).
 */
import type { GeoJsonPolygonGeometry } from "./measure.ts";
import type { ClaimMarker } from "./claims.ts";

/** The canonical marker order (deriveClaimMarkers' emission order). */
const MARKER_ORDER: readonly ClaimMarker[] = ["iso-tilde", "dispute-note"];

/** Typed loader error codes (named codes, CS-09) — one per rule. */
export type LoaderErrorCode =
  | "GEO-LOAD-ROW-INVALID"
  | "GEO-LOAD-PROV-ID"
  | "GEO-LOAD-PROV-NAME"
  | "GEO-LOAD-PROV-GEOMETRY"
  | "GEO-LOAD-PROV-DUPLICATE"
  | "GEO-LOAD-BORDER-KEY"
  | "GEO-LOAD-BORDER-NAME"
  | "GEO-LOAD-BORDER-COUNT"
  | "GEO-LOAD-BORDER-SOURCE"
  | "GEO-LOAD-BORDER-CONFIDENCE"
  | "GEO-LOAD-BORDER-GEOMETRY"
  | "GEO-LOAD-BORDER-DUPLICATE"
  | "GEO-LOAD-CLAIM-MARKERS"
  | "GEO-LOAD-CLAIM-CONFIDENCE"
  | "GEO-LOAD-CLAIM-IDENTITY"
  | "GEO-LOAD-CLAIM-NOTE"
  | "GEO-LOAD-CLAIM-FIELD"
  | "GEO-LOAD-CLAIM-DUPLICATE";

/** One typed rejection: the record, the row, the rule, the reason. */
export interface LoaderError {
  code: LoaderErrorCode;
  /** The record's own id as a string (neId / countryKey / neId-of-claim-row). */
  recordId: string;
  /** The broken rule (machine-searchable "family.rule" name). */
  rule: string;
  /** Row index in the input batch (0-based; -1 for single-record calls). */
  index: number;
  detail: string;
}

export type LoaderSingleResult<T> =
  | { ok: true; record: T }
  | { ok: false; error: LoaderError };

export type LoaderBatchResult<T> =
  | { ok: true; records: T[] }
  | { ok: false; error: LoaderError };

/** A validated province record (the committed provinces.geojson shape). */
export interface ProvinceRecord {
  neId: number;
  name: string;
  admin: string | null;
  geometry: GeoJsonPolygonGeometry;
}

/** A validated country border record (the committed borders.geojson shape). */
export interface BorderRecord {
  countryKey: string;
  name: string;
  provinceCount: number;
  source: { dataset: string; version: string; auditId: string; derivation: string };
  confidence: string;
  geometry: GeoJsonPolygonGeometry;
}

/** A validated claims-table row (the committed claims.json shape). */
export interface ClaimTableRecord {
  neId: number | null;
  name: string | null;
  admin: string | null;
  isoCode: string | null;
  markers: ClaimMarker[];
  note: string | null;
  sovA3: string | null;
  adm0A3: string | null;
  inProvinceDataset: boolean;
  confidence: "documented";
}

// ---- shared helpers --------------------------------------------------------

function isPlainObject(row: unknown): row is Record<string, unknown> {
  return typeof row === "object" && row !== null && !Array.isArray(row);
}

function nonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

/** A record id for error messages: never nullish, never empty. */
function idOrMissing(v: unknown): string {
  if (v === null || v === undefined || v === "") return "missing";
  return String(v);
}

/** The GeoJSON Feature envelope's `properties` object (provinces/borders). */
function featureProperties(row: Record<string, unknown>): Record<string, unknown> | null {
  const p = row.properties;
  return isPlainObject(p) ? p : null;
}

/** Closed Polygon/MultiPolygon geometry: every ring >= 4 positions, first == last. */
function isClosedPolygonGeometry(v: unknown): v is GeoJsonPolygonGeometry {
  if (typeof v !== "object" || v === null) return false;
  const g = v as { type?: unknown; coordinates?: unknown };
  if (g.type === "Polygon") {
    if (!Array.isArray(g.coordinates) || g.coordinates.length === 0) return false;
    return g.coordinates.every(isClosedRing);
  }
  if (g.type === "MultiPolygon") {
    if (!Array.isArray(g.coordinates) || g.coordinates.length === 0) return false;
    return g.coordinates.every((part) => Array.isArray(part) && part.length > 0 && part.every(isClosedRing));
  }
  return false;
}

function isClosedRing(ring: unknown): boolean {
  if (!Array.isArray(ring) || ring.length < 4) return false;
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  if (!Array.isArray(first) || !Array.isArray(last)) return false;
  return first[0] === last[0] && first[1] === last[1];
}

// ---- province records --------------------------------------------------------

const PROV_RULES = {
  id: "province.neId",
  name: "province.name",
  geometry: "province.geometry",
  duplicate: "province.unique-neId",
} as const;

/** Validate one province record — the GeoJSON Feature envelope (row index -1 for standalone calls). */
export function validateProvinceRecord(row: unknown, index = -1): LoaderSingleResult<ProvinceRecord> {
  if (!isPlainObject(row)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-ROW-INVALID",
        recordId: "unknown",
        rule: "row.object",
        index,
        detail: "province row is not a JSON object",
      },
    };
  }
  const props = featureProperties(row);
  if (props === null) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-ROW-INVALID",
        recordId: "unknown",
        rule: "row.properties",
        index,
        detail: "province feature has no properties object (the committed provinces.geojson Feature envelope)",
      },
    };
  }
  const neId = props.neId;
  if (typeof neId !== "number" || !Number.isInteger(neId) || neId < 1 || neId > 4_294_967_295) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-PROV-ID",
        recordId: idOrMissing(neId),
        rule: PROV_RULES.id,
        index,
        detail: `properties.neId ${String(neId)} is not a positive uint32 integer`,
      },
    };
  }
  if (!nonEmptyString(props.name)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-PROV-NAME",
        recordId: String(neId),
        rule: PROV_RULES.name,
        index,
        detail: "properties.name is missing or empty",
      },
    };
  }
  if (!isClosedPolygonGeometry(row.geometry)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-PROV-GEOMETRY",
        recordId: String(neId),
        rule: PROV_RULES.geometry,
        index,
        detail: "geometry is not a non-null Polygon/MultiPolygon with closed rings of >= 4 positions",
      },
    };
  }
  const admin = props.admin;
  if (admin !== undefined && admin !== null && typeof admin !== "string") {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-PROV-NAME",
        recordId: String(neId),
        rule: "province.admin",
        index,
        detail: "properties.admin must be a string or null (it may legitimately be null)",
      },
    };
  }
  return {
    ok: true,
    record: { neId, name: props.name, admin: admin ?? null, geometry: row.geometry },
  };
}

/** Load a batch of province records — all-or-nothing, stops at the first malformed row. */
export function loadProvinceRecords(rows: readonly unknown[]): LoaderBatchResult<ProvinceRecord> {
  const records: ProvinceRecord[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < rows.length; i++) {
    const r = validateProvinceRecord(rows[i], i);
    if (!r.ok) return { ok: false, error: r.error };
    if (seen.has(r.record.neId)) {
      return {
        ok: false,
        error: {
          code: "GEO-LOAD-PROV-DUPLICATE",
          recordId: String(r.record.neId),
          rule: PROV_RULES.duplicate,
          index: i,
          detail: `neId ${r.record.neId} appears more than once in the batch`,
        },
      };
    }
    seen.add(r.record.neId);
    records.push(r.record);
  }
  return { ok: true, records };
}

// ---- border records ----------------------------------------------------------

const BORDER_RULES = {
  key: "border.countryKey",
  name: "border.name",
  count: "border.provinceCount",
  source: "border.source",
  confidence: "border.confidence",
  geometry: "border.geometry",
  duplicate: "border.unique-countryKey",
} as const;

/** Validate one country border record — the GeoJSON Feature envelope (row index -1 for standalone calls). */
export function validateBorderRecord(row: unknown, index = -1): LoaderSingleResult<BorderRecord> {
  if (!isPlainObject(row)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-ROW-INVALID",
        recordId: "unknown",
        rule: "row.object",
        index,
        detail: "border row is not a JSON object",
      },
    };
  }
  const props = featureProperties(row);
  if (props === null) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-ROW-INVALID",
        recordId: "unknown",
        rule: "row.properties",
        index,
        detail: "border feature has no properties object (the committed borders.geojson Feature envelope)",
      },
    };
  }
  if (!nonEmptyString(props.countryKey)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-BORDER-KEY",
        recordId: idOrMissing(props.countryKey),
        rule: BORDER_RULES.key,
        index,
        detail: "properties.countryKey is missing or empty",
      },
    };
  }
  const key = props.countryKey;
  if (!nonEmptyString(props.name)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-BORDER-NAME",
        recordId: key,
        rule: BORDER_RULES.name,
        index,
        detail: "properties.name is missing or empty",
      },
    };
  }
  const count = props.provinceCount;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-BORDER-COUNT",
        recordId: key,
        rule: BORDER_RULES.count,
        index,
        detail: `properties.provinceCount ${String(count)} is not an integer >= 1`,
      },
    };
  }
  const src = props.source;
  if (!isPlainObject(src) ||
      !nonEmptyString(src.dataset) || !nonEmptyString(src.version) ||
      !nonEmptyString(src.auditId) || !nonEmptyString(src.derivation)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-BORDER-SOURCE",
        recordId: key,
        rule: BORDER_RULES.source,
        index,
        detail: "properties.source needs non-empty dataset, version, auditId and derivation",
      },
    };
  }
  if (!nonEmptyString(props.confidence)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-BORDER-CONFIDENCE",
        recordId: key,
        rule: BORDER_RULES.confidence,
        index,
        detail: "properties.confidence is missing or empty",
      },
    };
  }
  if (!isClosedPolygonGeometry(row.geometry)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-BORDER-GEOMETRY",
        recordId: key,
        rule: BORDER_RULES.geometry,
        index,
        detail: "geometry is not a non-null Polygon/MultiPolygon with closed rings of >= 4 positions",
      },
    };
  }
  return {
    ok: true,
    record: {
      countryKey: key,
      name: props.name,
      provinceCount: count,
      source: {
        dataset: src.dataset,
        version: src.version,
        auditId: src.auditId,
        derivation: src.derivation,
      },
      confidence: props.confidence,
      geometry: row.geometry,
    },
  };
}

/** Load a batch of border records — all-or-nothing, stops at the first malformed row. */
export function loadBorderRecords(rows: readonly unknown[]): LoaderBatchResult<BorderRecord> {
  const records: BorderRecord[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const r = validateBorderRecord(rows[i], i);
    if (!r.ok) return { ok: false, error: r.error };
    if (seen.has(r.record.countryKey)) {
      return {
        ok: false,
        error: {
          code: "GEO-LOAD-BORDER-DUPLICATE",
          recordId: r.record.countryKey,
          rule: BORDER_RULES.duplicate,
          index: i,
          detail: `countryKey ${r.record.countryKey} appears more than once in the batch`,
        },
      };
    }
    seen.add(r.record.countryKey);
    records.push(r.record);
  }
  return { ok: true, records };
}

// ---- claims rows ---------------------------------------------------------------

const CLAIM_RULES = {
  markers: "claim.markers",
  confidence: "claim.confidence",
  identity: "claim.identity",
  note: "claim.note",
  duplicate: "claim.unique-neId",
} as const;

/** Validate one claims-table row (row index -1 for standalone calls). */
export function validateClaimRecord(row: unknown, index = -1): LoaderSingleResult<ClaimTableRecord> {
  if (!isPlainObject(row)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-ROW-INVALID",
        recordId: "unknown",
        rule: "row.object",
        index,
        detail: "claims row is not a JSON object",
      },
    };
  }
  const rawMarkers = row.markers;
  if (!Array.isArray(rawMarkers) || rawMarkers.length === 0) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-CLAIM-MARKERS",
        recordId: idOrMissing(row.neId ?? row.name),
        rule: CLAIM_RULES.markers,
        index,
        detail: "markers must be a non-empty array",
      },
    };
  }
  for (const m of rawMarkers) {
    if (m !== "iso-tilde" && m !== "dispute-note") {
      return {
        ok: false,
        error: {
          code: "GEO-LOAD-CLAIM-MARKERS",
          recordId: idOrMissing(row.neId ?? row.name),
          rule: CLAIM_RULES.markers,
          index,
          detail: `marker ${JSON.stringify(m)} is not one of {iso-tilde, dispute-note}`,
        },
      };
    }
  }
  if (new Set(rawMarkers).size !== rawMarkers.length) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-CLAIM-MARKERS",
        recordId: idOrMissing(row.neId ?? row.name),
        rule: CLAIM_RULES.markers,
        index,
        detail: "markers contains duplicates",
      },
    };
  }
  // canonical marker order (the derivation order: iso-tilde first)
  const markers: ClaimMarker[] = MARKER_ORDER.filter((m) => (rawMarkers as string[]).includes(m));
  if (row.confidence !== "documented") {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-CLAIM-CONFIDENCE",
        recordId: idOrMissing(row.neId ?? row.name),
        rule: CLAIM_RULES.confidence,
        index,
        detail: `confidence ${JSON.stringify(row.confidence)} is not "documented" (the committed table's single tier)`,
      },
    };
  }
  const neId = row.neId ?? null;
  const name = nonEmptyString(row.name) ? row.name : null;
  if (neId === null && name === null) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-CLAIM-IDENTITY",
        recordId: "unknown",
        rule: CLAIM_RULES.identity,
        index,
        detail: "row has neither neId nor name — the record cannot be identified",
      },
    };
  }
  if (neId !== null && (typeof neId !== "number" || !Number.isInteger(neId) || neId < 1)) {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-CLAIM-IDENTITY",
        recordId: String(name ?? "unknown"),
        rule: CLAIM_RULES.identity,
        index,
        detail: `neId ${String(neId)} is not a positive integer or null`,
      },
    };
  }
  const note = row.note ?? null;
  if (note !== null && typeof note !== "string") {
    return {
      ok: false,
      error: {
        code: "GEO-LOAD-CLAIM-NOTE",
        recordId: String(neId ?? name),
        rule: CLAIM_RULES.note,
        index,
        detail: "note must be a string or null",
      },
    };
  }
  // the verbatim carried source fields must be string-or-null (they are
  // carried, never interpreted — but a wrong TYPE is still malformed)
  const VERBATIM_FIELDS = ["admin", "isoCode", "sovA3", "adm0A3"] as const;
  for (const key of VERBATIM_FIELDS) {
    const v = row[key] ?? null;
    if (v !== null && typeof v !== "string") {
      return {
        ok: false,
        error: {
          code: "GEO-LOAD-CLAIM-FIELD",
          recordId: String(neId ?? name),
          rule: `claim.${key}`,
          index,
          detail: `${key} must be a string or null (verbatim source field)`,
        },
      };
    }
  }
  return {
    ok: true,
    record: {
      neId,
      name,
      admin: (row.admin ?? null) as string | null,
      isoCode: (row.isoCode ?? null) as string | null,
      markers,
      note,
      sovA3: (row.sovA3 ?? null) as string | null,
      adm0A3: (row.adm0A3 ?? null) as string | null,
      inProvinceDataset: row.inProvinceDataset === true,
      confidence: "documented",
    },
  };
}

/** Load a batch of claims rows — all-or-nothing, stops at the first malformed row. */
export function loadClaimRecords(rows: readonly unknown[]): LoaderBatchResult<ClaimTableRecord> {
  const records: ClaimTableRecord[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < rows.length; i++) {
    const r = validateClaimRecord(rows[i], i);
    if (!r.ok) return { ok: false, error: r.error };
    if (r.record.neId !== null) {
      if (seen.has(r.record.neId)) {
        return {
          ok: false,
          error: {
            code: "GEO-LOAD-CLAIM-DUPLICATE",
            recordId: String(r.record.neId),
            rule: CLAIM_RULES.duplicate,
            index: i,
            detail: `neId ${r.record.neId} appears more than once in the batch`,
          },
        };
      }
      seen.add(r.record.neId);
    }
    records.push(r.record);
  }
  return { ok: true, records };
}
