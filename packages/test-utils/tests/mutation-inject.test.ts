/**
 * @tst-id TC-0009
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement WBS-006029
 * @tst-wbs WBS-006029
 * @tst-owner TST
 * @tst-status active
 *
 * Mutation sanity injector (WBS-006029 acceptance, risk H): the injector
 * produces 10 defect variants and the attached test detects 10 of 10
 * (0 escapes); the unmodified (reference) variant passes in 10 of 10 runs.
 * Independently reviewed (P03-RV-2, injector isolation).
 */
import { describe, expect, it } from "vitest";
import {
  injectMutation,
  mutationIds,
  MUTATION_VARIANTS,
  UnknownMutationError,
} from "../src/index.ts";
import type { ApplyAll } from "../src/index.ts";

interface Cell {
  v: number;
}

/** Order- and index-sensitive update: any structural defect changes the result. */
function update(cell: Cell, index: number): Cell {
  return { v: cell.v * 100 + index + 1 };
}

function states(): Cell[] {
  return Array.from({ length: 5 }, (_, i) => ({ v: i }));
}

/** The correct pipeline under test, typed to Cell (the reference of ApplyAll). */
const pipeline: ApplyAll<Cell> = (cells, update) => cells.map((cell, index) => update(cell, index));

function reference(): Cell[] {
  return pipeline(states(), update);
}

describe("TC-0009 mutation injector (WBS-006029)", () => {
  it("the injector produces exactly 10 defect variants", () => {
    expect(MUTATION_VARIANTS.length).toBe(10);
    expect(mutationIds().length).toBe(10);
    expect(new Set(mutationIds()).size).toBe(10); // ids unique
  });

  it("the attached test detects 10 of 10 defect variants (0 escapes)", () => {
    const expected = JSON.stringify(reference());
    let detected = 0;
    for (const id of mutationIds()) {
      const defective = injectMutation(pipeline, id);
      const result = JSON.stringify(defective(states(), update));
      if (result !== expected) detected += 1;
    }
    expect(detected).toBe(10);
  });

  it("the unmodified variant passes in 10 of 10 runs", () => {
    const expected = JSON.stringify(reference());
    let passes = 0;
    for (let i = 0; i < 10; i++) {
      const result = JSON.stringify(pipeline(states(), update));
      if (result === expected) passes += 1;
    }
    expect(passes).toBe(10);
  });

  it("every variant is described and deterministic (same input, same defect)", () => {
    for (const variant of MUTATION_VARIANTS) {
      expect(variant.id.length).toBeGreaterThan(0);
      expect(variant.description.length).toBeGreaterThan(10);
      const defective = injectMutation(pipeline, variant.id);
      const run1 = JSON.stringify(defective(states(), update));
      const run2 = JSON.stringify(defective(states(), update));
      expect(run1).toBe(run2); // defects are structural, never random
    }
  });

  it("unknown mutation ids are rejected", () => {
    expect(() => injectMutation(pipeline, "time-travel")).toThrow(UnknownMutationError);
  });

  it("empty-state edge: pipelines never crash on empty input", () => {
    for (const id of mutationIds()) {
      const defective = injectMutation(pipeline, id);
      expect(defective([], update)).toEqual([]);
    }
    expect(pipeline([], update)).toEqual([]);
  });
});
