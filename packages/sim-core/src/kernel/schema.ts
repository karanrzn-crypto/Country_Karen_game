/**
 * packages/sim-core/src/kernel/schema.ts — typed-array entity schema
 * descriptors and validators (WBS-002016, KRN#entity-stores).
 *
 * Every entity type declares one EntitySchema: a stable `typeCode`, the
 * `ownerSystem` that holds its writeSet, and an ordered list of field
 * descriptors (name + typed-array kind + canonical unit + nullable flag).
 *
 * Validation rules enforced here (all named, all runtime — schemas may arrive
 * from scenario data, so TypeScript types alone are not enough):
 *   SCHEMA-UNKNOWN-FIELD     extra keys on the schema or a descriptor
 *   SCHEMA-EMPTY-FIELDS      zero fields declared
 *   SCHEMA-DUP-FIELD         two fields with the same name
 *   SCHEMA-BAD-NAME          field name not lowerCamelCase [a-z][a-zA-Z0-9]*
 *   SCHEMA-BAD-KIND          kind outside the allowed typed-array table
 *   SCHEMA-UNIT-REQUIRED     float64 (quantitative) field without a unit
 *   SCHEMA-UNIT-FORBIDDEN    integer (id/index/enum/flag) field with a unit
 *   SCHEMA-BAD-UNIT          unit not in the canonical table (nor extraUnits)
 *   SCHEMA-NULLABLE-NON-F64  nullable flag on a non-float64 field
 *   SCHEMA-BAD-TYPE-CODE     typeCode not lower snake_case [a-z][a-z0-9_]*
 *   SCHEMA-UNKNOWN-OWNER     ownerSystem outside the 40-system registry table
 *   SCHEMA-BAD-CAPACITY      initial capacity < 1 or not an integer
 *
 * Domain-specific field content and persistence are out of scope (they land
 * with their owning phases); this module only describes the store layout.
 *
 * Determinism: pure data description — no PRNG, no wall clock, no iteration
 * over unordered containers (field order is the declared array order).
 */

/** Allowed typed-array kinds (AUTO-049: quantities are float64). */
export const TYPED_ARRAY_KINDS = [
  "float64",
  "int32",
  "uint32",
  "int16",
  "uint16",
  "int8",
  "uint8",
] as const;

export type TypedArrayKind = (typeof TYPED_ARRAY_KINDS)[number];

/**
 * Canonical units for quantitative (float64) fields — KRN#entity-stores
 * (AUTO-049). Extra units (e.g. national currencies, AUTO-021) are accepted
 * through `extraUnits` so domains can extend without editing this table.
 */
export const CANONICAL_UNITS = [
  "t", // mass / physical goods — tonnes
  "MWh", // energy / electricity
  "Mm3", // fresh-water volume — million cubic metres
  "km", // length
  "km2", // area
  "day", // time — base step is 1 day (AUTO-051)
  "GAU", // money — reserve asset (AUTO-021)
  "person", // population
  "ratio", // dimensionless share expressed 0..1
] as const;

export type CanonicalUnit = (typeof CANONICAL_UNITS)[number];

/**
 * The 40 system codes that may own an entity store (mirrors the KRN#PRNG
 * stream registry table; ownerSystem must match the declared writeSet owner
 * at registration — WBS-002031 checks that in a later wave).
 */
export const SYSTEM_CODES = [
  "FND", "KRN", "TIM", "SAV", "PRF", "TST", "REL", "GEO",
  "ART", "URB", "SCN", "CTY", "TER", "POP", "HHD", "RES",
  "AGR", "CLM", "INF", "IND", "TEC", "LOG", "ECO", "FIN",
  "MKT", "TRD", "GOV", "POL", "ELE", "DIP", "ORG", "MIL",
  "WAR", "AIC", "KNW", "EVT", "GAM", "UIX", "BAL", "INT",
] as const;

export type SystemCode = (typeof SYSTEM_CODES)[number];

/** One column of the SoA store (KRN#entity-stores template field 3). */
export interface FieldDescriptor {
  /** Column name — lowerCamelCase, unique within the schema. */
  readonly name: string;
  /** Typed-array kind — float64 for quantities, integer kinds for ids/enums/flags. */
  readonly kind: TypedArrayKind;
  /**
   * Canonical unit (AUTO-049). REQUIRED for float64 fields; FORBIDDEN for
   * integer kinds (ids, indices, enums and flags are not quantities).
   * An explicit undefined is treated as absent (exactOptionalPropertyTypes).
   */
  readonly unit?: string | undefined;
  /**
   * true = NaN is allowed in this column as "no value" (RISK-056).
   * Only float64 columns may be nullable.
   */
  readonly nullable: boolean;
}

/** Schema of one entity type — the store layout contract (WBS-002004). */
export interface EntitySchema {
  /** Entity type code, lower snake_case, e.g. "province". */
  readonly typeCode: string;
  /** Owning system code — must be one of SYSTEM_CODES. */
  readonly ownerSystem: string;
  /** Ordered field descriptors (column order = serialisation order). */
  readonly fields: readonly FieldDescriptor[];
  /** Initial capacity (>= 1); growth policy itself lives in soa.ts. */
  readonly initialCapacity: number;
}

/** One named validation problem — never a bare string (E-FAULT hygiene). */
export interface SchemaIssue {
  readonly code:
    | "SCHEMA-UNKNOWN-FIELD"
    | "SCHEMA-EMPTY-FIELDS"
    | "SCHEMA-DUP-FIELD"
    | "SCHEMA-BAD-NAME"
    | "SCHEMA-BAD-KIND"
    | "SCHEMA-UNIT-REQUIRED"
    | "SCHEMA-UNIT-FORBIDDEN"
    | "SCHEMA-BAD-UNIT"
    | "SCHEMA-NULLABLE-NON-F64"
    | "SCHEMA-BAD-TYPE-CODE"
    | "SCHEMA-UNKNOWN-OWNER"
    | "SCHEMA-BAD-CAPACITY";
  /** Where: "typeCode" | "ownerSystem" | "initialCapacity" | "fields[i]" | "fields[i].unit" … */
  readonly path: string;
  readonly message: string;
}

/** Result of validateEntitySchema — every problem is reported, not just the first. */
export interface SchemaValidationReport {
  readonly valid: boolean;
  readonly issues: readonly SchemaIssue[];
}

/** Options for validateEntitySchema. */
export interface SchemaValidationOptions {
  /**
   * Additional accepted units beyond CANONICAL_UNITS (e.g. "cur:IRR"
   * national currencies, AUTO-021). Keys are compared exactly.
   */
  readonly extraUnits?: readonly string[];
}

const NAME_RE = /^[a-z][a-zA-Z0-9]*$/;
const TYPE_CODE_RE = /^[a-z][a-z0-9_]*$/;
const KINDS: ReadonlySet<string> = new Set<string>(TYPED_ARRAY_KINDS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate one entity schema. Pure: no exceptions for invalid input — the
 * report lists every named issue instead (callers decide whether to throw).
 */
export function validateEntitySchema(
  input: unknown,
  options: SchemaValidationOptions = {},
): SchemaValidationReport {
  const issues: SchemaIssue[] = [];
  const extraUnits = options.extraUnits ?? [];
  const units: ReadonlySet<string> = new Set<string>([...CANONICAL_UNITS, ...extraUnits]);

  if (!isPlainObject(input)) {
    return { valid: false, issues: [{ code: "SCHEMA-UNKNOWN-FIELD", path: "", message: "schema must be a plain object" }] };
  }

  const knownTopKeys = new Set(["typeCode", "ownerSystem", "fields", "initialCapacity"]);
  for (const key of Object.keys(input)) {
    if (!knownTopKeys.has(key)) {
      issues.push({ code: "SCHEMA-UNKNOWN-FIELD", path: key, message: `unknown schema key "${key}"` });
    }
  }

  const typeCode = input.typeCode;
  if (typeof typeCode !== "string" || !TYPE_CODE_RE.test(typeCode)) {
    issues.push({ code: "SCHEMA-BAD-TYPE-CODE", path: "typeCode", message: `typeCode must match ${TYPE_CODE_RE.toString()}, got ${JSON.stringify(typeCode)}` });
  }

  const ownerSystem = input.ownerSystem;
  if (typeof ownerSystem !== "string" || !(SYSTEM_CODES as readonly string[]).includes(ownerSystem)) {
    issues.push({ code: "SCHEMA-UNKNOWN-OWNER", path: "ownerSystem", message: `ownerSystem must be one of the 40 system codes, got ${JSON.stringify(ownerSystem)}` });
  }

  const capacity = input.initialCapacity;
  if (typeof capacity !== "number" || !Number.isInteger(capacity) || capacity < 1) {
    issues.push({ code: "SCHEMA-BAD-CAPACITY", path: "initialCapacity", message: `initialCapacity must be an integer >= 1, got ${JSON.stringify(capacity)}` });
  }

  const fields = input.fields;
  if (!Array.isArray(fields) || fields.length === 0) {
    issues.push({ code: "SCHEMA-EMPTY-FIELDS", path: "fields", message: "fields must be a non-empty array of field descriptors" });
    return { valid: issues.length === 0, issues };
  }

  const seen = new Set<string>();
  fields.forEach((field, i) => {
    const path = `fields[${i}]`;
    if (!isPlainObject(field)) {
      issues.push({ code: "SCHEMA-UNKNOWN-FIELD", path, message: "field descriptor must be a plain object" });
      return;
    }
    const knownKeys = new Set(["name", "kind", "unit", "nullable"]);
    for (const key of Object.keys(field)) {
      if (!knownKeys.has(key)) {
        issues.push({ code: "SCHEMA-UNKNOWN-FIELD", path: `${path}.${key}`, message: `unknown field descriptor key "${key}"` });
      }
    }

    const name = field.name;
    if (typeof name !== "string" || !NAME_RE.test(name)) {
      issues.push({ code: "SCHEMA-BAD-NAME", path: `${path}.name`, message: `field name must be lowerCamelCase, got ${JSON.stringify(name)}` });
    } else if (seen.has(name)) {
      issues.push({ code: "SCHEMA-DUP-FIELD", path: `${path}.name`, message: `duplicate field name "${name}"` });
    } else {
      seen.add(name);
    }

    const kind = field.kind;
    if (typeof kind !== "string" || !KINDS.has(kind)) {
      issues.push({ code: "SCHEMA-BAD-KIND", path: `${path}.kind`, message: `kind must be one of ${TYPED_ARRAY_KINDS.join(" | ")}, got ${JSON.stringify(kind)}` });
      return;
    }

    const unit = field.unit;
    if (kind === "float64") {
      if (unit === undefined) {
        issues.push({ code: "SCHEMA-UNIT-REQUIRED", path: `${path}.unit`, message: `float64 field "${String(name)}" is quantitative and requires a canonical unit` });
      } else if (typeof unit !== "string" || !units.has(unit)) {
        issues.push({ code: "SCHEMA-BAD-UNIT", path: `${path}.unit`, message: `unit ${JSON.stringify(unit)} is not canonical (pass extraUnits for domain units like national currencies)` });
      }
    } else if (unit !== undefined) {
      issues.push({ code: "SCHEMA-UNIT-FORBIDDEN", path: `${path}.unit`, message: `integer kind "${kind}" holds ids/indices/enums/flags, not quantities — unit is forbidden` });
    }

    const nullable = field.nullable;
    if (nullable !== undefined && nullable !== true && nullable !== false) {
      issues.push({ code: "SCHEMA-UNKNOWN-FIELD", path: `${path}.nullable`, message: `nullable must be a boolean, got ${JSON.stringify(nullable)}` });
    } else if (nullable === true && kind !== "float64") {
      issues.push({ code: "SCHEMA-NULLABLE-NON-F64", path: `${path}.nullable`, message: `NaN is only representable in float64 — nullable is forbidden on kind "${kind}"` });
    }
  });

  return { valid: issues.length === 0, issues };
}

/**
 * Assert-and-throw convenience for internal kernel callers: converts a
 * failed report into a single Error carrying all issue codes (message stays
 * deterministic — issues are sorted by code then path before formatting).
 */
export function assertValidEntitySchema(
  input: unknown,
  options?: SchemaValidationOptions,
): EntitySchema {
  const report = validateEntitySchema(input, options);
  if (!report.valid) {
    const sorted = [...report.issues].sort((a, b) => (a.code + a.path).localeCompare(b.code + b.path));
    const lines = sorted.map((issue) => `${issue.code} at ${issue.path || "<root>"}: ${issue.message}`);
    throw new Error(`invalid entity schema (${sorted.length} issue(s)):\n- ${lines.join("\n- ")}`);
  }
  return input as EntitySchema;
}
