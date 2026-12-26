/**
 * packages/test-utils/src/fixtures/loader.ts — mini-scenario fixture loader
 * with schema validation (WBS-006023).
 *
 * A fixture is a JSON-decoded mini-scenario: a fixed initial world plus
 * controlled inputs (class C-GOLDEN / C-PROPERTY inputs per TST.002). The
 * loader validates the raw value against a DECLARED schema and rejects:
 *   - missing required fields            (MISSING_FIELD, with the field path)
 *   - fields not in the schema            (UNKNOWN_FIELD — nothing is silently
 *                                           ignored; strict by design)
 *   - values of the wrong type            (WRONG_TYPE, expected vs actual)
 * Every rejection is a named error (FixtureValidationError.code), so tests
 * can assert the exact failure mode. Authoring scenario CONTENT is not part
 * of this task — that belongs to SCN and the data policy.
 */

/** Named failure codes — stable, assertable, exactly these three. */
export type FixtureErrorCode = "MISSING_FIELD" | "UNKNOWN_FIELD" | "WRONG_TYPE";

export class FixtureValidationError extends Error {
  readonly code: FixtureErrorCode;
  readonly path: string;
  readonly field: string;

  constructor(code: FixtureErrorCode, path: string, field: string, detail: string) {
    super(`FixtureValidationError [${code}] at "${path || "/"}": ${detail}`);
    this.name = "FixtureValidationError";
    this.code = code;
    this.path = path || "/";
    this.field = field;
  }
}

/** Field types the loader understands — deliberately small and explicit. */
export type FixtureFieldType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "object"
  | "array";

export interface FixtureFieldSchema {
  /** Declared type of the value. */
  type: FixtureFieldType;
  /** Required fields must be present (null is NOT presence — see WRONG_TYPE). */
  required: boolean;
  /** For type "object": nested fields (unknown nested keys are rejected too). */
  properties?: Record<string, FixtureFieldSchema>;
  /** For type "array": element schema (heterogeneous arrays are rejected). */
  items?: FixtureFieldSchema;
  /** Optional human note — carried in errors for reviewability. */
  note?: string;
}

export interface FixtureSchema {
  /** Schema name — appears in error messages for orientation. */
  name: string;
  /** Top-level fields. At least one field must be declared. */
  fields: Record<string, FixtureFieldSchema>;
}

export interface LoadedFixture<T> {
  /** The validated value — same object identity as the input on success. */
  value: T;
  /** Schema name that validated it. */
  schema: string;
  /** Fields the schema knows about that were present (sorted). */
  presentFields: string[];
}

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

function matchesType(value: unknown, expected: FixtureFieldType): boolean {
  const actual = typeOf(value);
  if (expected === "number") return actual === "integer" || actual === "number";
  return actual === expected;
}

function validateField(
  value: unknown,
  schema: FixtureFieldSchema,
  path: string,
  field: string,
): void {
  if (!matchesType(value, schema.type)) {
    throw new FixtureValidationError(
      "WRONG_TYPE",
      path,
      field,
      `expected ${schema.type}, got ${typeOf(value)}${schema.note ? ` (${schema.note})` : ""}`,
    );
  }
  if (schema.type === "object" && schema.properties) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return; // already WRONG_TYPE
    validateObject(value as Record<string, unknown>, schema.properties, path);
  }
  if (schema.type === "array" && schema.items) {
    if (!Array.isArray(value)) return; // already WRONG_TYPE
    for (let i = 0; i < value.length; i++) {
      const element = value[i];
      if (element === undefined) {
        throw new FixtureValidationError("WRONG_TYPE", `${path}[${i}]`, `${field}[${i}]`, "undefined is not a fixture value");
      }
      validateField(element, schema.items, `${path}[${i}]`, `${field}[${i}]`);
    }
  }
}

function validateObject(
  raw: Record<string, unknown>,
  fields: Record<string, FixtureFieldSchema>,
  path: string,
): void {
  // strict: reject anything the schema does not declare — 0 silently ignored fields
  for (const key of Object.keys(raw)) {
    if (!(key in fields)) {
      throw new FixtureValidationError("UNKNOWN_FIELD", path, key, "not declared in schema (strict: unknown fields are rejected)");
    }
  }
  for (const [key, fieldSchema] of Object.entries(fields)) {
    if (!(key in raw)) {
      if (fieldSchema.required) {
        throw new FixtureValidationError("MISSING_FIELD", path, key, `required field "${key}" is absent`);
      }
      continue;
    }
    const value = raw[key];
    if (value === undefined) {
      if (fieldSchema.required) {
        throw new FixtureValidationError("MISSING_FIELD", path, key, `required field "${key}" is undefined`);
      }
      continue;
    }
    validateField(value, fieldSchema, path ? `${path}.${key}` : key, key);
  }
}

/**
 * Validate a raw fixture value against a declared schema. Throws
 * FixtureValidationError (named code + path) on the FIRST problem; returns
 * the loaded fixture on success. `sourceId` only labels errors.
 */
export function loadFixture<T = Record<string, unknown>>(
  raw: unknown,
  schema: FixtureSchema,
  sourceId = "fixture",
): LoadedFixture<T> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new FixtureValidationError("WRONG_TYPE", "", sourceId, `fixture root must be an object, got ${typeOf(raw)}`);
  }
  if (!schema.name || typeof schema.name !== "string") {
    throw new RangeError("loadFixture: schema.name is required");
  }
  if (!schema.fields || Object.keys(schema.fields).length === 0) {
    throw new RangeError(`loadFixture: schema "${schema.name}" declares no fields`);
  }
  validateObject(raw as Record<string, unknown>, schema.fields, "");
  const present = Object.keys(raw).sort();
  return { value: raw as T, schema: schema.name, presentFields: present };
}
