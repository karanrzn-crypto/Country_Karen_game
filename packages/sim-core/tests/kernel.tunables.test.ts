/**
 * @tst-id TC-0032
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-002035
 * @tst-wbs WBS-002035
 * @tst-owner KRN
 * @tst-status active
 *
 * Kernel tunables loader (WBS-002035 acceptance):
 *  - the shape is frozen: exactly 6 keys, each a { value, unit } entry;
 *  - DEFAULT_KERNEL_TUNABLES validates; data/kernel/tunables.json (the
 *    runtime file) validates AND mirrors the defaults;
 *  - 20 of 20 malformed variants are rejected by the validator (missing
 *    key, extra key, non-numeric value, NaN, Infinity, zero, negative,
 *    non-integer cadence, wrong unit, missing unit, extra entry field, …);
 *  - assertKernelTunables throws with the named issue codes.
 */
import { describe, expect, it } from "vitest";
import tunablesJson from "../../../data/kernel/tunables.json";
import {
  DEFAULT_KERNEL_TUNABLES,
  KERNEL_TUNABLE_KEYS,
  TUNABLE_SPECS,
  assertKernelTunables,
  validateKernelTunables,
} from "../src/kernel/tunables.ts";

function defaultsShape(): Record<string, { value: number; unit: string }> {
  return {
    conservationRelTol: { value: 1e-9, unit: "ratio" },
    conservationAbsFloor: { value: 1e-12, unit: "ratio" },
    stateHashCadenceDays: { value: 30, unit: "day" },
    diagnosticsBufferCap: { value: 20000, unit: "record" },
    diagnosticsDailySampleCap: { value: 2000, unit: "record" },
    commandQueueCap: { value: 10000, unit: "command" },
  };
}

describe("TC-0032 kernel tunables loader (WBS-002035)", () => {
  it("freezes the shape: exactly 6 keys, each with a numeric value and a unit", () => {
    expect(KERNEL_TUNABLE_KEYS.length).toBe(6);
    expect(new Set(KERNEL_TUNABLE_KEYS).size).toBe(6);
    for (const key of KERNEL_TUNABLE_KEYS) {
      const spec = TUNABLE_SPECS[key];
      expect(typeof spec.unit, `${key} unit`).toBe("string");
      expect(typeof DEFAULT_KERNEL_TUNABLES[key], `${key} default`).toBe("number");
    }
    // every default validates
    const report = validateKernelTunables(defaultsShape());
    expect(report.valid).toBe(true);
    expect(report.issues).toEqual([]);
  });

  it("validates the runtime file data/kernel/tunables.json and mirrors the defaults", () => {
    const report = validateKernelTunables(tunablesJson);
    expect(report.valid, JSON.stringify(report.issues)).toBe(true);
    const parsed = assertKernelTunables(tunablesJson);
    expect(parsed).toEqual(DEFAULT_KERNEL_TUNABLES);
  });

  it("rejects 20 of 20 malformed variants with named issue codes", () => {
    const good = defaultsShape();
    const malformed: Array<[string, unknown]> = [
      ["not an object", "nope"],
      ["null", null],
      ["array", [good]],
      ["missing key (stateHashCadenceDays)", (() => { const v = defaultsShape(); (v as Record<string, unknown>).stateHashCadenceDays = undefined; return v; })()],
      ["unknown extra key", { ...good, extraKnob: { value: 1, unit: "ratio" } }],
      ["empty object", {}],
      ["value is a string", { ...good, commandQueueCap: { value: "10000", unit: "command" } }],
      ["value is a boolean", { ...good, commandQueueCap: { value: true, unit: "command" } }],
      ["value is NaN", { ...good, conservationRelTol: { value: Number.NaN, unit: "ratio" } }],
      ["value is +Infinity", { ...good, conservationRelTol: { value: Number.POSITIVE_INFINITY, unit: "ratio" } }],
      ["value is -Infinity", { ...good, conservationAbsFloor: { value: Number.NEGATIVE_INFINITY, unit: "ratio" } }],
      ["value is zero", { ...good, conservationRelTol: { value: 0, unit: "ratio" } }],
      ["value is negative", { ...good, diagnosticsBufferCap: { value: -5, unit: "record" } }],
      ["cadence is not an integer", { ...good, stateHashCadenceDays: { value: 30.5, unit: "day" } }],
      ["relTol out of range (>= 1)", { ...good, conservationRelTol: { value: 1, unit: "ratio" } }],
      ["absFloor out of range (>= 1)", { ...good, conservationAbsFloor: { value: 2, unit: "ratio" } }],
      ["entry is not an object", { ...good, commandQueueCap: 10000 }],
      ["unit missing", { ...good, diagnosticsDailySampleCap: { value: 2000 } }],
      ["unit is wrong", { ...good, stateHashCadenceDays: { value: 30, unit: "daycount" } }],
      ["extra entry field", { ...good, commandQueueCap: { value: 10000, unit: "command", note: "x" } }],
    ];
    expect(malformed.length).toBe(20);
    for (const [label, variant] of malformed) {
      const report = validateKernelTunables(variant);
      expect(report.valid, `${label}: expected rejection`).toBe(false);
      expect(report.issues.length, `${label}: at least one named issue`).toBeGreaterThan(0);
      for (const issue of report.issues) {
        expect(issue.code.startsWith("TUN-"), `${label}: named code`).toBe(true);
      }
      expect(() => assertKernelTunables(variant), `${label}: assert throws`).toThrow();
    }
  });

  it("keeps the frozen defaults matching the spec anchors (1e-9 / 1e-12 / 30d / 20000)", () => {
    expect(DEFAULT_KERNEL_TUNABLES.conservationRelTol).toBe(1e-9);
    expect(DEFAULT_KERNEL_TUNABLES.conservationAbsFloor).toBe(1e-12);
    expect(DEFAULT_KERNEL_TUNABLES.stateHashCadenceDays).toBe(30);
    expect(DEFAULT_KERNEL_TUNABLES.diagnosticsBufferCap).toBe(20000);
  });
});
