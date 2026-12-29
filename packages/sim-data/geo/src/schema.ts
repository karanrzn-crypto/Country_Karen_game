/**
 * schema.ts — the frozen, versioned GEO record schema (WBS-008055).
 *
 * Consolidates the THREE committed record families of the geo data model
 * into ONE versioned schema with per-record validators and a
 * machine-readable schema document:
 *
 *   - PROVINCE records — the GeoJSON Feature envelope of the committed
 *     provinces.geojson (neId / name / admin / closed polygon geometry),
 *     validated by the WBS-008040 strict loader;
 *   - SETTLEMENT records — the GEO.043 point-or-footprint record with the
 *     exactly-one-parent rule and the POP/URB field-ownership guard,
 *     validated by the WBS-008049 validator;
 *   - BORDER records — the GeoJSON Feature envelope of the committed
 *     borders.geojson (countryKey / name / provinceCount / source /
 *     confidence / geometry), validated by the WBS-008040 strict loader.
 *
 * Versioning (the acceptance's "1 version field each"):
 *   - GEO_SCHEMA_VERSION stamps the whole consolidated document;
 *   - each record type carries its OWN record version (PROVINCE_RECORD_
 *     VERSION, SETTLEMENT_RECORD_VERSION, BORDER_RECORD_VERSION). A row
 *     MAY carry an explicit `recordVersion` key; when present it must
 *     equal the record type's frozen version — anything else is the typed
 *     GEO-SCHEMA-VERSION-UNKNOWN refusal. Serialised payloads (serialize
 *     .ts, WBS-008039) stamp the record version into every payload; this
 *     module is the single source of the frozen numbers.
 *
 * The schema document (GEO_RECORD_SCHEMA) describes every VALIDATED field
 * with an explicit type descriptor — 0 untyped fields — plus the record's
 * identity field and the fields that are FORBIDDEN by cross-domain
 * ownership (the settlement POP/URB guard). checkSchemaDocument() walks
 * the document and returns every structural violation (untyped field,
 * empty enum, duplicate field name, dangling object) so tests and the
 * diagnostics tool can machine-verify "0 untyped fields".
 *
 * Storage encoding and migrations are owned by SAV (ADR-0006); this
 * module owns only the record shapes, their validators and the document.
 *
 * Determinism: pure validation over frozen data — no clock, no entropy,
 * no Map/Set iteration (LINT-DET-DATE/RAND/ORDER).
 */
import { validateProvinceRecord, validateBorderRecord, type ProvinceRecord, type BorderRecord } from "./loader-errors.ts";
import {
  validateSettlementRecord,
  type SettlementRecord,
  type SettlementValidationOptions,
} from "./settlement.ts";

/** The consolidated schema document's own version (bumps on ANY record-shape change). */
export const GEO_SCHEMA_VERSION = 1;

/** The province record's own version (the WBS-008016/WBS-008040 envelope). */
export const PROVINCE_RECORD_VERSION = 1;

/** The settlement record's own version (the GEO.043 model, WBS-008049). */
export const SETTLEMENT_RECORD_VERSION = 1;

/** The border record's own version (the WBS-008027 dissolve envelope). */
export const BORDER_RECORD_VERSION = 1;

/** The three consolidated record kinds, frozen order. */
export const GEO_RECORD_KINDS = ["province", "settlement", "border"] as const;

export type GeoRecordKind = (typeof GEO_RECORD_KINDS)[number];

// ---------------------------------------------------------------------------
// The type-descriptor language of the schema document
// ---------------------------------------------------------------------------

/** A primitive field type (the closed primitive set of the record shapes). */
export type SchemaPrimitive =
  | "uint32"
  | "int32"
  | "float64"
  | "string"
  | "boolean";

/** One field's type descriptor — a primitive or exactly one compound kind. */
export type SchemaType =
  | { kind: "primitive"; primitive: SchemaPrimitive }
  | { kind: "nullable"; inner: SchemaType; note: string }
  | { kind: "array"; inner: SchemaType; note: string }
  | { kind: "enum"; values: readonly string[]; note: string }
  | { kind: "object"; fields: readonly GeoSchemaField[]; note: string }
  | { kind: "geometry"; geometryTypes: readonly ("Polygon" | "MultiPolygon")[]; note: string }
  | { kind: "tuple"; items: readonly SchemaType[]; note: string };

/** One named field of a record (or of a nested object field). */
export interface GeoSchemaField {
  readonly name: string;
  readonly type: SchemaType;
  /** Must the field be present (an explicit null needs a nullable type)? */
  readonly required: boolean;
  readonly note: string;
}

/** One record type's schema: version + identity field + validated fields. */
export interface GeoRecordSchema {
  readonly recordKind: GeoRecordKind;
  /** The record's own version field (stamped into serialised payloads). */
  readonly version: number;
  /** The field that identifies the record (dotted path into the envelope). */
  readonly idField: string;
  /** Fields whose ownership belongs to another domain (always rejected). */
  readonly forbiddenFields: readonly { name: string; owner: string; note: string }[];
  readonly fields: readonly GeoSchemaField[];
}

/** The consolidated, machine-readable schema document (deep-frozen). */
export interface GeoSchemaDocument {
  readonly schemaVersion: number;
  readonly recordTypes: Readonly<Record<GeoRecordKind, GeoRecordSchema>>;
}

// ---- small descriptor builders (keep the document literal readable) ----

const prim = (primitive: SchemaPrimitive): SchemaType => ({ kind: "primitive", primitive });
const nullable = (inner: SchemaType, note: string): SchemaType => ({ kind: "nullable", inner, note });
const arrayOf = (inner: SchemaType, note: string): SchemaType => ({ kind: "array", inner, note });
const enumOf = (values: readonly string[], note: string): SchemaType => ({ kind: "enum", values, note });
const obj = (fields: readonly GeoSchemaField[], note: string): SchemaType => ({ kind: "object", fields, note });
const geometry = (note: string): SchemaType => ({
  kind: "geometry",
  geometryTypes: ["Polygon", "MultiPolygon"],
  note,
});

const CLOSED_RING_NOTE = "closed ring: >= 4 positions, first == last (RFC 7946)";

// ---------------------------------------------------------------------------
// The frozen document
// ---------------------------------------------------------------------------

const PROVINCE_SCHEMA: GeoRecordSchema = {
  recordKind: "province",
  version: PROVINCE_RECORD_VERSION,
  idField: "properties.neId",
  forbiddenFields: [],
  fields: [
    {
      name: "properties",
      required: true,
      note: "the GeoJSON Feature properties object of the committed provinces.geojson",
      type: obj(
        [
          { name: "neId", required: true, note: "Natural Earth admin-1 identity; positive uint32", type: prim("uint32") },
          { name: "name", required: true, note: "non-empty display name", type: prim("string") },
          {
            name: "admin",
            required: false,
            note: "the admin-0 name carried verbatim; null is legitimate in the committed data",
            type: nullable(prim("string"), "string or the explicit null"),
          },
        ],
        "the Feature envelope's properties member",
      ),
    },
    {
      name: "geometry",
      required: true,
      note: "non-null Polygon/MultiPolygon; every ring " + CLOSED_RING_NOTE,
      type: geometry("province land geometry (WGS84 lon/lat)"),
    },
  ],
};

const SETTLEMENT_SCHEMA: GeoRecordSchema = {
  recordKind: "settlement",
  version: SETTLEMENT_RECORD_VERSION,
  idField: "settlementId",
  forbiddenFields: [
    { name: "population", owner: "POP", note: "settlement VALUES are owned by POP/URB (GEO.043 ownership guard)" },
    { name: "economy", owner: "URB", note: "settlement VALUES are owned by POP/URB (GEO.043 ownership guard)" },
  ],
  fields: [
    { name: "settlementId", required: true, note: "uint32 of the settlement namespace (monotonic, never recycled)", type: prim("uint32") },
    { name: "nameKey", required: true, note: "non-empty i18n name key", type: prim("string") },
    { name: "class", required: true, note: "the GEO.043 size class", type: enumOf(["city", "town", "village"], "frozen class enum") },
    {
      name: "point",
      required: false,
      note: "WGS84 point geometry — exactly one of point / footprint",
      type: obj(
        [
          { name: "lon", required: true, note: "WGS84 longitude", type: prim("float64") },
          { name: "lat", required: true, note: "WGS84 latitude", type: prim("float64") },
        ],
        "the point geometry form",
      ),
    },
    {
      name: "footprint",
      required: false,
      note: "polygonal footprint reference — exactly one of point / footprint; bbox mandatory",
      type: obj(
        [
          { name: "footprintRef", required: true, note: "reference into an audited polygon source (ASM-GEO-05)", type: prim("string") },
          {
            name: "bbox",
            required: true,
            note: "MANDATORY [west, south, east, north]",
            type: {
              kind: "tuple",
              items: [prim("float64"), prim("float64"), prim("float64"), prim("float64")],
              note: "west, south, east, north",
            },
          },
        ],
        "the footprint geometry form",
      ),
    },
    {
      name: "parentProvinceIds",
      required: true,
      note: "candidate parents resolved by the builder; EXACTLY ONE must survive (0 and 2+ are rejected)",
      type: arrayOf(prim("uint32"), "candidate parent province ids"),
    },
    {
      name: "flags",
      required: false,
      note: "builder-side flags; only the present keys are kept",
      type: obj(
        [
          { name: "isCoastal", required: false, note: "coastal settlement marker", type: prim("boolean") },
          { name: "isCapitalOf", required: false, note: "entity key this settlement is the capital of", type: prim("string") },
        ],
        "optional flags object",
      ),
    },
  ],
};

const BORDER_SCHEMA: GeoRecordSchema = {
  recordKind: "border",
  version: BORDER_RECORD_VERSION,
  idField: "properties.countryKey",
  forbiddenFields: [],
  fields: [
    {
      name: "properties",
      required: true,
      note: "the GeoJSON Feature properties object of the committed borders.geojson",
      type: obj(
        [
          { name: "countryKey", required: true, note: "the dissolve identity (unique per country)", type: prim("string") },
          { name: "name", required: true, note: "non-empty display name", type: prim("string") },
          { name: "provinceCount", required: true, note: "integer >= 1 (the dissolved province count)", type: prim("int32") },
          {
            name: "source",
            required: true,
            note: "complete provenance record",
            type: obj(
              [
                { name: "dataset", required: true, note: "source dataset name", type: prim("string") },
                { name: "version", required: true, note: "source dataset version", type: prim("string") },
                { name: "auditId", required: true, note: "licence-audit row id", type: prim("string") },
                { name: "derivation", required: true, note: "derivation rule reference", type: prim("string") },
              ],
              "the four non-empty provenance fields",
            ),
          },
          { name: "confidence", required: true, note: "confidence tier (non-empty)", type: prim("string") },
        ],
        "the Feature envelope's properties member",
      ),
    },
    {
      name: "geometry",
      required: true,
      note: "non-null Polygon/MultiPolygon; every ring " + CLOSED_RING_NOTE,
      type: geometry("country border geometry (WGS84 lon/lat, RFC 7946 winding)"),
    },
  ],
};

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/** The consolidated schema document — the single source of record shapes. */
export const GEO_RECORD_SCHEMA: GeoSchemaDocument = deepFreeze({
  schemaVersion: GEO_SCHEMA_VERSION,
  recordTypes: {
    province: PROVINCE_SCHEMA,
    settlement: SETTLEMENT_SCHEMA,
    border: BORDER_SCHEMA,
  },
});

/**
 * Structural self-check of the schema document: every field carries a
 * type descriptor with exactly one well-formed kind (0 untyped fields),
 * enums are non-empty, object/tuple members are non-empty and well-typed,
 * and no scope has duplicate field names. Returns the violation list
 * (empty = the document is complete — the acceptance's machine check).
 */
export function checkSchemaDocument(doc: GeoSchemaDocument = GEO_RECORD_SCHEMA): { scope: string; detail: string }[] {
  const violations: { scope: string; detail: string }[] = [];
  if (doc.schemaVersion < 1) violations.push({ scope: "document", detail: "schemaVersion must be >= 1" });
  for (const kind of GEO_RECORD_KINDS) {
    const rt = doc.recordTypes[kind];
    if (rt === undefined) {
      violations.push({ scope: `document.${kind}`, detail: "record type missing from the document" });
      continue;
    }
    if (rt.recordKind !== kind) violations.push({ scope: `document.${kind}`, detail: "recordKind does not match its key" });
    if (!Number.isInteger(rt.version) || rt.version < 1) {
      violations.push({ scope: `document.${kind}`, detail: "record version must be an integer >= 1" });
    }
    if (rt.idField.length === 0) violations.push({ scope: `document.${kind}`, detail: "idField is empty" });
    if (rt.fields.length === 0) violations.push({ scope: `document.${kind}`, detail: "record has no fields" });
    checkFields(`document.${kind}`, rt.fields);
  }
  return violations;

  function checkType(scope: string, type: SchemaType): void {
    if (type === null || typeof type !== "object" || typeof type.kind !== "string") {
      violations.push({ scope, detail: "field has no type descriptor (untyped field)" });
      return;
    }
    switch (type.kind) {
      case "primitive":
        if (!["uint32", "int32", "float64", "string", "boolean"].includes(type.primitive)) {
          violations.push({ scope, detail: `unknown primitive "${String(type.primitive)}"` });
        }
        return;
      case "nullable":
      case "array":
        checkType(`${scope}(${type.kind})`, type.inner);
        return;
      case "enum":
        if (type.values.length === 0) violations.push({ scope, detail: "enum type with no values" });
        return;
      case "object":
        if (type.fields.length === 0) violations.push({ scope, detail: "object type with no fields" });
        checkFields(`${scope}(object)`, type.fields);
        return;
      case "geometry":
        if (type.geometryTypes.length === 0) violations.push({ scope, detail: "geometry type with no geometry types" });
        return;
      case "tuple":
        if (type.items.length === 0) violations.push({ scope, detail: "tuple type with no items" });
        type.items.forEach((item, i) => checkType(`${scope}(tuple.${i})`, item));
        return;
      default:
        // defensive only — the descriptor language above is closed; a
        // value here means the SchemaType union grew without a checker case
        violations.push({ scope, detail: "unknown type kind (the descriptor language is closed — extend checkType with the new kind)" });
    }
  }

  function checkFields(scope: string, fields: readonly GeoSchemaField[]): void {
    const seen = new Set<string>();
    for (const f of fields) {
      if (typeof f.name !== "string" || f.name.length === 0) {
        violations.push({ scope, detail: "field with an empty name" });
      } else if (seen.has(f.name)) {
        violations.push({ scope, detail: `duplicate field name "${f.name}"` });
      }
      seen.add(f.name);
      if (typeof f.required !== "boolean") {
        violations.push({ scope: `${scope}.${f.name}`, detail: "required must be a boolean" });
      }
      checkType(`${scope}.${f.name}`, f.type);
    }
  }
}

// ---------------------------------------------------------------------------
// The uniform per-record validator (the consolidated gate)
// ---------------------------------------------------------------------------

/** Typed schema-gate errors (named codes, CS-09). */
export type GeoSchemaErrorCode =
  | "GEO-SCHEMA-KIND-UNKNOWN"
  | "GEO-SCHEMA-VERSION-UNKNOWN"
  | "GEO-SCHEMA-RECORD-INVALID";

export interface GeoSchemaError {
  code: GeoSchemaErrorCode;
  recordKind: string;
  recordId: string;
  rule: string;
  detail: string;
}

/** Options of the consolidated gate (passed through where relevant). */
export interface GeoSchemaValidationOptions {
  /** Known province ids — the settlement parent's "existing" rule. */
  knownProvinceIds?: ReadonlySet<number> | readonly number[];
}

/** A validated record of any of the three kinds, with its kind + version. */
export type GeoValidatedRecord =
  | { ok: true; kind: "province"; version: number; record: ProvinceRecord }
  | { ok: true; kind: "settlement"; version: number; record: SettlementRecord }
  | { ok: true; kind: "border"; version: number; record: BorderRecord }
  | { ok: false; error: GeoSchemaError };

const VERSION_KEYS = ["recordVersion", "schemaVersion"] as const;

function schemaError(
  code: GeoSchemaErrorCode,
  recordKind: string,
  recordId: string,
  rule: string,
  detail: string,
): GeoSchemaError {
  return { code, recordKind, recordId, rule, detail };
}

/**
 * Validate one record of any consolidated kind through the underlying
 * per-record validator, behind ONE uniform typed envelope.
 *
 * The optional version gate: a row MAY carry `recordVersion` (or the
 * alias `schemaVersion`); when present and unequal to the record kind's
 * frozen version, the typed GEO-SCHEMA-VERSION-UNKNOWN refusal fires
 * BEFORE the record body is validated — a foreign-version record is
 * never silently reinterpreted (the WBS-008039 decoder reuses this
 * contract for whole payloads).
 */
export function validateGeoRecord(
  kind: unknown,
  row: unknown,
  options: GeoSchemaValidationOptions = {},
): GeoValidatedRecord {
  if (kind !== "province" && kind !== "settlement" && kind !== "border") {
    return {
      ok: false,
      error: schemaError(
        "GEO-SCHEMA-KIND-UNKNOWN",
        String(kind),
        "unknown",
        "schema.kind",
        `record kind "${String(kind)}" is not one of province|settlement|border`,
      ),
    };
  }
  const expected = GEO_RECORD_SCHEMA.recordTypes[kind].version;

  // the version gate (both accepted key spellings; a present-but-invalid
  // value is the typed refusal, an absent key means "current by default")
  if (typeof row === "object" && row !== null && !Array.isArray(row)) {
    const obj = row as Record<string, unknown>;
    for (const key of VERSION_KEYS) {
      if (obj[key] === undefined) continue;
      const found = obj[key];
      if (typeof found !== "number" || !Number.isInteger(found) || found !== expected) {
        return {
          ok: false,
          error: schemaError(
            "GEO-SCHEMA-VERSION-UNKNOWN",
            kind,
            "unknown",
            `schema.${kind}.recordVersion`,
            `${kind} record carries ${key} ${String(found)} but the frozen ${kind} record version is ${expected} — refusing a foreign-version record`,
          ),
        };
      }
    }
  }

  if (kind === "province") {
    const r = validateProvinceRecord(row);
    if (!r.ok) {
      return {
        ok: false,
        error: schemaError(
          "GEO-SCHEMA-RECORD-INVALID",
          kind,
          r.error.recordId,
          r.error.rule,
          `${r.error.code}: ${r.error.detail}`,
        ),
      };
    }
    return { ok: true, kind, version: expected, record: r.record };
  }

  if (kind === "border") {
    const r = validateBorderRecord(row);
    if (!r.ok) {
      return {
        ok: false,
        error: schemaError(
          "GEO-SCHEMA-RECORD-INVALID",
          kind,
          r.error.recordId,
          r.error.rule,
          `${r.error.code}: ${r.error.detail}`,
        ),
      };
    }
    return { ok: true, kind, version: expected, record: r.record };
  }

  // settlement — the parent's knownProvinceIds option is passed through
  const settleOptions: SettlementValidationOptions = {};
  if (options.knownProvinceIds !== undefined) {
    settleOptions.knownProvinceIds = options.knownProvinceIds;
  }
  const r = validateSettlementRecord(row as never, settleOptions);
  const recordId =
    typeof row === "object" && row !== null && typeof (row as { settlementId?: unknown }).settlementId === "number"
      ? String((row as { settlementId: number }).settlementId)
      : "unknown";
  if (!r.ok) {
    return {
      ok: false,
      error: schemaError(
        "GEO-SCHEMA-RECORD-INVALID",
        kind,
        recordId,
        `settlement.${r.error.code}`,
        `${r.error.code}: ${r.error.detail}`,
      ),
    };
  }
  return { ok: true, kind, version: expected, record: r.record };
}

/** The frozen record version of a kind (the document's single source). */
export function recordVersionOf(kind: GeoRecordKind): number {
  return GEO_RECORD_SCHEMA.recordTypes[kind].version;
}
