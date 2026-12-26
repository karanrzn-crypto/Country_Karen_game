/**
 * @tst-id TC-0003
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement WBS-006023
 * @tst-wbs WBS-006023
 * @tst-owner TST
 * @tst-status active
 *
 * Fixture loader (WBS-006023 acceptance): accepts 10 valid fixtures and
 * rejects 10 malformed ones (missing field, unknown field, wrong type) each
 * with a NAMED error; 0 silently ignored fields (strict schema). Plus a
 * 2000-case property run over seeded fixture mutations.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createSeededPrng,
  FixtureValidationError,
  loadFixture,
} from "../src/index.ts";
import type { FixtureSchema } from "../src/index.ts";

const schema: FixtureSchema = {
  name: "mini-province",
  fields: {
    id: { type: "string", required: true },
    population: { type: "integer", required: true },
    isCoastal: { type: "boolean", required: false },
    terrain: {
      type: "object",
      required: false,
      properties: {
        kind: { type: "string", required: true },
        elevation: { type: "integer", required: false },
      },
    },
    neighbours: { type: "array", required: false, items: { type: "string", required: true } },
  },
};

const VALID: unknown[] = [
  { id: "p1", population: 1000 },
  { id: "p2", population: 2000, isCoastal: true },
  { id: "p3", population: 3000, terrain: { kind: "plain" } },
  { id: "p4", population: 4000, terrain: { kind: "hill", elevation: 1200 } },
  { id: "p5", population: 5000, neighbours: ["p1", "p2"] },
  { id: "p6", population: 6000, isCoastal: false, neighbours: [] },
  { id: "p7", population: 0, terrain: { kind: "desert" }, neighbours: ["p6"] },
  { id: "p8", population: 7, isCoastal: true, terrain: { kind: "coast" }, neighbours: ["p1"] },
  { id: "p9", population: 900000000, neighbours: ["p2", "p3", "p4"] },
  { id: "p10", population: 10, isCoastal: true, terrain: { kind: "marsh", elevation: 3 }, neighbours: ["p9"] },
];

const MALFORMED: { name: string; raw: unknown; code: string }[] = [
  { name: "missing required id", raw: { population: 100 }, code: "MISSING_FIELD" },
  { name: "missing required population", raw: { id: "p1" }, code: "MISSING_FIELD" },
  { name: "unknown top-level field", raw: { id: "p1", population: 1, ruler: "x" }, code: "UNKNOWN_FIELD" },
  { name: "unknown nested field", raw: { id: "p1", population: 1, terrain: { kind: "plain", colour: 4 } }, code: "UNKNOWN_FIELD" },
  { name: "wrong type: population string", raw: { id: "p1", population: "1000" }, code: "WRONG_TYPE" },
  { name: "wrong type: id integer", raw: { id: 7, population: 100 }, code: "WRONG_TYPE" },
  { name: "wrong type: float for integer", raw: { id: "p1", population: 12.5 }, code: "WRONG_TYPE" },
  { name: "wrong type: null for string", raw: { id: null, population: 100 }, code: "WRONG_TYPE" },
  { name: "wrong array element type", raw: { id: "p1", population: 1, neighbours: ["p2", 3] }, code: "WRONG_TYPE" },
  { name: "root is an array", raw: [{ id: "p1", population: 1 }], code: "WRONG_TYPE" },
];

describe("TC-0003 fixture loader (WBS-006023)", () => {
  it("accepts 10 valid fixtures (10/10, 0 rejected)", () => {
    let accepted = 0;
    for (const raw of VALID) {
      const loaded = loadFixture(raw, schema);
      expect(loaded.schema).toBe("mini-province");
      accepted += 1;
    }
    expect(accepted).toBe(10);
  });

  it("rejects 10 malformed fixtures, each with the named error code", () => {
    for (const case_ of MALFORMED) {
      let caught: unknown;
      try {
        loadFixture(case_.raw, schema);
      } catch (e) {
        caught = e;
      }
      expect(caught, `case "${case_.name}" must throw`).toBeInstanceOf(FixtureValidationError);
      const error = caught as FixtureValidationError;
      expect(error.code, `case "${case_.name}" code`).toBe(case_.code);
    }
    expect(MALFORMED.length).toBe(10);
  });

  it("0 silently ignored fields: an unknown field NEVER loads", () => {
    const withUnknown = { ...((VALID[0]) as Record<string, unknown>), surprise: 1 };
    expect(() => loadFixture(withUnknown, schema)).toThrow(FixtureValidationError);
  });

  it("property: 2000 seeded mutations are accepted or rejected with a named code — never silently mutated", () => {
    const prng = createSeededPrng(20261226);
    let mutations = 0;
    let namedRejections = 0;
    let cleanAccepts = 0;
    while (mutations < 2000) {
      const base = JSON.parse(JSON.stringify(prng.pick(VALID))) as Record<string, unknown>;
      const kind = prng.int(3);
      let expectedCode: string | null = null;
      if (kind === 0) {
        base["extraField"] = prng.int(1000);
        expectedCode = "UNKNOWN_FIELD";
      } else if (kind === 1) {
        base["population"] = `mutated-${prng.int(1000)}`;
        expectedCode = "WRONG_TYPE";
      } else {
        // type-preserving value change: must still load cleanly
        base["population"] = prng.int(100000);
      }
      try {
        loadFixture(base, schema);
        expect(expectedCode).toBeNull();
        cleanAccepts += 1;
      } catch (e) {
        expect(e).toBeInstanceOf(FixtureValidationError);
        expect((e as FixtureValidationError).code).toBe(expectedCode);
        namedRejections += 1;
      }
      mutations += 1;
    }
    expect(mutations).toBe(2000);
    expect(namedRejections + cleanAccepts).toBe(2000);
  });

  it("fast-check sanity: arbitrary valid records always load", async () => {
    const arbitraryRecord = fc.record({
      id: fc.string({ minLength: 1 }),
      population: fc.integer({ min: 0, max: 1_000_000_000 }),
    });
    // fast-check 5.x: assert is promise-based — awaiting is what makes the
    // property check actually gate this test (a floating promise would pass
    // vacuously, which would defeat the PT part of the acceptance).
    await fc.assert(
      fc.property(arbitraryRecord, (record) => {
        const loaded = loadFixture(record, schema);
        expect(loaded.presentFields).toEqual(["id", "population"]);
        return true;
      }),
      { seed: 20261226, numRuns: 200 },
    );
  });
});
