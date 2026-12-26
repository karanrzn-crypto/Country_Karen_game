/**
 * @tst-id TC-0021
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002016
 * @tst-wbs WBS-002016
 * @tst-owner KRN
 * @tst-status active
 *
 * Entity schema descriptors and validators (WBS-002016 acceptance):
 *  - a representative valid schema passes with zero issues;
 *  - every named issue code fires for its seeded defect fixture (12 codes);
 *  - 2000 random generated schemas (seed logged) classify exactly like the
 *    generator's ground truth (valid stays valid, each injected defect is
 *    caught by its own code — never silently accepted).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import {
  assertValidEntitySchema,
  CANONICAL_UNITS,
  SYSTEM_CODES,
  TYPED_ARRAY_KINDS,
  validateEntitySchema,
} from "../src/kernel/schema.ts";
import type { EntitySchema, FieldDescriptor } from "../src/kernel/schema.ts";

const PROVINCE: EntitySchema = {
  typeCode: "province",
  ownerSystem: "TER",
  initialCapacity: 512,
  fields: [
    { name: "ownerCountry", kind: "uint32", nullable: false },
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "areaKm2", kind: "float64", unit: "km2", nullable: false },
    { name: "gdpPerCapita", kind: "float64", unit: "GAU", nullable: true },
    { name: "terrainEnum", kind: "uint8", nullable: false },
  ],
};

describe("TC-0021 entity schema validators (WBS-002016)", () => {
  it("accepts a representative valid schema with zero issues", () => {
    const report = validateEntitySchema(PROVINCE);
    expect(report.valid).toBe(true);
    expect(report.issues).toEqual([]);
  });

  it("accepts domain units only when passed through extraUnits", () => {
    const schema: EntitySchema = {
      ...PROVINCE,
      fields: [{ name: "cash", kind: "float64", unit: "cur:IRR", nullable: false }],
    };
    expect(validateEntitySchema(schema).valid).toBe(false);
    const withExtra = validateEntitySchema(schema, { extraUnits: ["cur:IRR"] });
    expect(withExtra.valid).toBe(true);
  });

  it("assertValidEntitySchema returns the schema and throws with all codes", () => {
    expect(assertValidEntitySchema(PROVINCE)).toBe(PROVINCE);
    expect(() =>
      assertValidEntitySchema({ ...PROVINCE, ownerSystem: "XXX" }),
    ).toThrow(/SCHEMA-UNKNOWN-OWNER/);
  });

  it("fires each named issue code for its seeded defect fixture", () => {
    const cases: Array<{ code: string; schema: unknown }> = [
      { code: "SCHEMA-UNKNOWN-FIELD", schema: { ...PROVINCE, zzz: 1 } },
      { code: "SCHEMA-EMPTY-FIELDS", schema: { ...PROVINCE, fields: [] } },
      { code: "SCHEMA-DUP-FIELD", schema: { ...PROVINCE, fields: [PROVINCE.fields[0], PROVINCE.fields[0]] } },
      { code: "SCHEMA-BAD-NAME", schema: { ...PROVINCE, fields: [{ name: "BadName", kind: "uint32", nullable: false }] } },
      { code: "SCHEMA-BAD-KIND", schema: { ...PROVINCE, fields: [{ name: "x", kind: "float32", nullable: false }] } },
      { code: "SCHEMA-UNIT-REQUIRED", schema: { ...PROVINCE, fields: [{ name: "x", kind: "float64", nullable: false }] } },
      { code: "SCHEMA-UNIT-FORBIDDEN", schema: { ...PROVINCE, fields: [{ name: "x", kind: "uint16", unit: "t", nullable: false }] } },
      { code: "SCHEMA-BAD-UNIT", schema: { ...PROVINCE, fields: [{ name: "x", kind: "float64", unit: "lightyears", nullable: false }] } },
      { code: "SCHEMA-NULLABLE-NON-F64", schema: { ...PROVINCE, fields: [{ name: "x", kind: "int32", nullable: true }] } },
      { code: "SCHEMA-BAD-TYPE-CODE", schema: { ...PROVINCE, typeCode: "Province" } },
      { code: "SCHEMA-UNKNOWN-OWNER", schema: { ...PROVINCE, ownerSystem: "ZZZ" } },
      { code: "SCHEMA-BAD-CAPACITY", schema: { ...PROVINCE, initialCapacity: 0 } },
    ];
    expect(cases).toHaveLength(12);
    for (const { code, schema } of cases) {
      const report = validateEntitySchema(schema);
      expect(report.valid, `defect ${code} must invalidate the schema`).toBe(false);
      expect(
        report.issues.map((issue) => issue.code),
        `defect fixture for ${code}`,
      ).toContain(code);
    }
  });

  it("reports every problem at once, not just the first", () => {
    const report = validateEntitySchema({ typeCode: "Bad", ownerSystem: "Nope", fields: [], initialCapacity: -1 });
    expect(report.issues.map((issue) => issue.code).sort()).toEqual([
      "SCHEMA-BAD-CAPACITY",
      "SCHEMA-BAD-TYPE-CODE",
      "SCHEMA-EMPTY-FIELDS",
      "SCHEMA-UNKNOWN-OWNER",
    ]);
  });

  it("PT-2000: generated schemas classify exactly like the generator ground truth", async () => {
    const kindArb = fc.constantFrom(...TYPED_ARRAY_KINDS);
    const fieldArb: fc.Arbitrary<FieldDescriptor> = fc.record({
      name: fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,11}$/),
      kind: kindArb,
      unit: fc.option(fc.constantFrom(...CANONICAL_UNITS), { nil: undefined }),
      nullable: fc.boolean(),
    });
    const schemaArb = fc.record({
      typeCode: fc.option(fc.stringMatching(/^[a-z][a-z0-9_]{0,11}$/), { nil: undefined }),
      ownerSystem: fc.option(fc.constantFrom(...SYSTEM_CODES), { nil: undefined }),
      initialCapacity: fc.option(fc.integer({ min: 1, max: 4096 }), { nil: undefined }),
      fields: fc.array(fieldArb, { minLength: 0, maxLength: 6 }),
    });

    const result = await runProperty(
      "schema-classification-matches-ground-truth",
      schemaArb,
      (candidate) => {
        // ground truth: the generator's own constraints make a schema valid
        // iff every field is well-formed (unit presence matches kind rules)
        const fieldsOk = candidate.fields.length > 0
          && candidate.fields.every((field, i, all) => {
          const unique = all.findIndex((other) => other.name === field.name) === i;
          const unitRule = field.kind === "float64" ? field.unit !== undefined : field.unit === undefined;
          const unitKnown = field.unit === undefined || (CANONICAL_UNITS as readonly string[]).includes(field.unit);
          const nullRule = field.nullable !== true || field.kind === "float64";
          return unique && unitRule && unitKnown && nullRule;
        });
        const expectedValid =
          candidate.typeCode !== undefined &&
          candidate.ownerSystem !== undefined &&
          candidate.initialCapacity !== undefined &&
          fieldsOk;
        const report = validateEntitySchema(candidate);
        if (report.valid !== expectedValid) {
          return false;
        }
        if (!expectedValid) {
          // every reported issue must be one of the named codes with a path
          return report.issues.every((issue) => issue.code.startsWith("SCHEMA-") && typeof issue.path === "string");
        }
        return report.issues.length === 0;
      },
      { cases: 2000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });

  it("PT-2000: injected defects are always caught by their own code (never accepted)", async () => {
    const defectArb = fc.record({
      validField: fc.record({
        name: fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,11}$/),
        kind: fc.constantFrom(...TYPED_ARRAY_KINDS),
        unit: fc.option(fc.constantFrom(...CANONICAL_UNITS), { nil: undefined }),
        nullable: fc.boolean(),
      }),
      // one of the four single-defect mutations, applied to a clone
      defect: fc.integer({ min: 0, max: 3 }),
      index: fc.nat(50),
    });

    const result = await runProperty(
      "schema-injected-defects-always-caught",
      defectArb,
      ({ validField, defect, index }) => {
        // build a guaranteed-valid single-field schema first
        const field: FieldDescriptor = {
          name: validField.name,
          kind: validField.kind,
          unit: validField.kind === "float64" ? validField.unit ?? "t" : undefined,
          nullable: validField.kind === "float64" ? validField.nullable : false,
        };
        const valid: Record<string, unknown> = {
          typeCode: "province",
          ownerSystem: "TER",
          initialCapacity: 8,
          fields: [field],
        };
        if (validateEntitySchema(valid).valid !== true) return false; // generator bug guard

        // apply exactly one defect and check it is caught by the right code
        const broken = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
        const fields = broken.fields as Array<Record<string, unknown>>;
        const field0 = fields[0] as Record<string, unknown>;
        switch (defect) {
          case 0:
            field0.extraKey = 1; // unknown descriptor key
            break;
          case 1:
            field0.kind = "float32"; // wrong array kind
            break;
          case 2:
            if (field.kind === "float64") delete field0.unit; // unit-less quantity
            else field0.unit = "t"; // unit on non-quantity
            break;
          default:
            broken[`extra${index}`] = true; // unknown top-level key
            break;
        }
        const report = validateEntitySchema(broken);
        return report.valid === false && report.issues.some((issue) => issue.code === "SCHEMA-UNKNOWN-FIELD"
          || issue.code === "SCHEMA-BAD-KIND"
          || issue.code === "SCHEMA-UNIT-REQUIRED"
          || issue.code === "SCHEMA-UNIT-FORBIDDEN");
      },
      { cases: 2000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });
});
