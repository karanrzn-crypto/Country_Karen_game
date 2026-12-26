/**
 * @tst-id TC-0013
 * @tst-layer unit
 * @tst-class C-GOLDEN
 * @tst-evidence UT
 * @tst-requirement WBS-006034
 * @tst-wbs WBS-006034
 * @tst-owner TST
 * @tst-status active
 *
 * Tick-verification checklist generator (WBS-006034 acceptance): emits a
 * checklist for each of 30 sample tasks with no missing code line
 * (0 missing); the output matches the 30/30 references (the reference
 * table below pins, per task, the exact code set and line count, and the
 * literal block format is snapshot-asserted on three representative
 * tasks); the generator never sets ticks and rejects unknown codes.
 */
import { describe, expect, it } from "vitest";
import { ChecklistError, generateChecklist, generateChecklists, parseEvidenceCodes } from "../src/index.ts";
import type { TaskEvidenceRow } from "../src/index.ts";

/** 30 sample task rows (workbook shape) + the reference code sets. */
const SAMPLES: { row: TaskEvidenceRow; referenceCodes: string[] }[] = [
  { row: { id: "WBS-006021", title: "seeded test PRNG helper", verification: "[UT,PT] Vitest reference sequence plus lint rule count" }, referenceCodes: ["UT", "PT"] },
  { row: { id: "WBS-006022", title: "shared Vitest base settings", verification: "[UT] Vitest sample run over 3 test files" }, referenceCodes: ["UT"] },
  { row: { id: "WBS-006023", title: "fixture loader", verification: "[UT,PT] accept/reject tables plus fast-check 2000 mutated fixtures" }, referenceCodes: ["UT", "PT"] },
  { row: { id: "WBS-006024", title: "mini-scenario registry", verification: "[UT,PT] duplicate table plus fast-check 1000 random registries" }, referenceCodes: ["UT", "PT"] },
  { row: { id: "WBS-006025", title: "canonical state hash", verification: "[UT,PT,RV] 10000 orderings, 1000 mutations, plus independent review of canonicalisation" }, referenceCodes: ["UT", "PT", "RV"] },
  { row: { id: "WBS-006026", title: "golden snapshot workflow", verification: "[UT,LG] rejection cases plus run log of approvals" }, referenceCodes: ["UT", "LG"] },
  { row: { id: "WBS-006027", title: "property wrapper", verification: "[UT,PT] injected-failure tests plus fast-check run" }, referenceCodes: ["UT", "PT"] },
  { row: { id: "WBS-006028", title: "invariant registry", verification: "[UT] Vitest registry tests" }, referenceCodes: ["UT"] },
  { row: { id: "WBS-006029", title: "mutation sanity injector", verification: "[UT,PT,RV] mutation table plus seeded variants, plus review of injector isolation" }, referenceCodes: ["UT", "PT", "RV"] },
  { row: { id: "WBS-006030", title: "fast test stage", verification: "[UT,LG] CI run log with duration and exit code" }, referenceCodes: ["UT", "LG"] },
  { row: { id: "WBS-006031", title: "coverage gate", verification: "[UT,LG] coverage run on sample package with gate" }, referenceCodes: ["UT", "LG"] },
  { row: { id: "WBS-006032", title: "flaky detection tool", verification: "[UT,LG] synthetic flaky test plus run log" }, referenceCodes: ["UT", "LG"] },
  { row: { id: "WBS-006033", title: "evidence bundle writer", verification: "[UT,PT,RV] bundle round trip plus fast-check tamper cases, plus independent review" }, referenceCodes: ["UT", "PT", "RV"] },
  { row: { id: "WBS-006034", title: "tick checklist generator", verification: "[UT] Vitest snapshot on 30 sample tasks" }, referenceCodes: ["UT"] },
  { row: { id: "WBS-006035", title: "regression linkage checker", verification: "[UT,LG] seeded cases plus check run log" }, referenceCodes: ["UT", "LG"] },
  { row: { id: "WBS-006036", title: "bug report template", verification: "[DOC] repo template with completed checklist" }, referenceCodes: ["DOC"] },
  { row: { id: "WBS-006037", title: "test catalogue generator", verification: "[UT] Vitest generator run over 50 sample metadata files" }, referenceCodes: ["UT"] },
  { row: { id: "WBS-006038", title: "performance hook wrapper", verification: "[PB,UT] benchmark JSON plus unit test" }, referenceCodes: ["PB", "UT"] },
  { row: { id: "WBS-006039", title: "frozen test API surface", verification: "[UT,RV] export snapshot plus independent API review" }, referenceCodes: ["UT", "RV"] },
  { row: { id: "WBS-006040", title: "domain smoke fixtures", verification: "[UT,GR] hash comparison against the frozen golden set" }, referenceCodes: ["UT", "GR"] },
  { row: { id: "WBS-006041", title: "save round-trip harness", verification: "[GR,LG] hash chain before/after each round trip" }, referenceCodes: ["GR", "LG"] },
  { row: { id: "WBS-006042", title: "anomaly detector", verification: "[LR,RV] multi-decade report with verdicts plus review" }, referenceCodes: ["LR", "RV"] },
  { row: { id: "WBS-006043", title: "map render benchmark", verification: "[PB,SS] benchmark JSON plus screenshot with ids" }, referenceCodes: ["PB", "SS"] },
  { row: { id: "WBS-006044", title: "user workflow trace", verification: "[E2E,SS] Playwright trace with steps plus screenshots" }, referenceCodes: ["E2E", "SS"] },
  { row: { id: "WBS-006045", title: "scenario data audit", verification: "[DA] validator + source + confidence layer report" }, referenceCodes: ["DA"] },
  { row: { id: "WBS-006046", title: "before/after balance comparison", verification: "[BA,GR] two values with unit, two run ids" }, referenceCodes: ["BA", "GR"] },
  { row: { id: "WBS-006047", title: "manual repro recording", verification: "[MAN,SS] steps with visual evidence per step" }, referenceCodes: ["MAN", "SS"] },
  { row: { id: "WBS-006048", title: "nightly catalogue sync", verification: "[LG,DOC] job log plus policy document" }, referenceCodes: ["LG", "DOC"] },
  { row: { id: "WBS-006049", title: "integration chain runner", verification: "[IT,GR] systems involved plus checkpoint hashes" }, referenceCodes: ["IT", "GR"] },
  { row: { id: "WBS-006050", title: "invariant family probes", verification: "[PT,IT] seeded property runs plus integration report" }, referenceCodes: ["PT", "IT"] },
];

describe("TC-0013 tick-verification checklist generator (WBS-006034)", () => {
  it("emits a checklist for each of 30 sample tasks — one line per code, 0 missing", () => {
    expect(SAMPLES.length).toBe(30);
    const checklists = generateChecklists(SAMPLES.map((s) => s.row));
    expect(checklists.length).toBe(30);
    for (let i = 0; i < 30; i++) {
      const sample = SAMPLES[i];
      if (!sample) throw new Error("test bug: missing sample");
      const { row, referenceCodes } = sample;
      const checklist = checklists[i];
      if (!checklist) throw new Error("unreachable");
      // reference match: exact code set, exact line count, 0 missing
      expect(checklist.taskId).toBe(row.id);
      expect(checklist.codes).toEqual(referenceCodes);
      expect(checklist.lines.length).toBe(referenceCodes.length);
      for (let c = 0; c < referenceCodes.length; c++) {
        const line = checklist.lines[c];
        if (!line) throw new Error("unreachable");
        expect(line.code).toBe(referenceCodes[c]);
        expect(line.line.startsWith(`- [ ] ${referenceCodes[c]}: `)).toBe(true);
        expect(line.line.endsWith(`— evidence for ${row.id}${row.title ? ` ("${row.title}")` : ""}`)).toBe(true);
      }
      // the generator NEVER sets ticks
      expect(checklist.block.includes("- [x]")).toBe(false);
      expect(checklist.block.includes("- [X]")).toBe(false);
    }
  });

  it("literal snapshot: three representative blocks match the reference text exactly", () => {
    const single = generateChecklist(SAMPLES[1]!.row);
    expect(single.block).toBe(
      [
        "### Tick verification — WBS-006022 — shared Vitest base settings",
        '- [ ] UT: attach the Vitest report naming the test with pass/fail counts — evidence for WBS-006022 ("shared Vitest base settings")',
      ].join("\n"),
    );
    const triple = generateChecklist(SAMPLES[4]!.row);
    expect(triple.block).toBe(
      [
        "### Tick verification — WBS-006025 — canonical state hash",
        '- [ ] UT: attach the Vitest report naming the test with pass/fail counts — evidence for WBS-006025 ("canonical state hash")',
        '- [ ] PT: attach the fast-check report with seed, case count and shrink report — evidence for WBS-006025 ("canonical state hash")',
        '- [ ] RV: attach the signed review checklist (reviewer ≠ implementer) referencing each item\'s evidence — evidence for WBS-006025 ("canonical state hash")',
      ].join("\n"),
    );
    const noTitle = generateChecklist({ id: "WBS-009999", verification: "[DOC]" });
    expect(noTitle.block).toBe(
      [
        "### Tick verification — WBS-009999",
        "- [ ] DOC: attach the repo document path and version with its checklist complete — evidence for WBS-009999",
      ].join("\n"),
    );
  });

  it("parsing: order preserved without duplicates; unknown codes and empty fields rejected", () => {
    expect(parseEvidenceCodes("[PT,UT,PT] repeated and out of order")).toEqual(["PT", "UT"]);
    expect(parseEvidenceCodes("[E2E,SS] Playwright trace with steps plus screenshots")).toEqual(["E2E", "SS"]);
    expect(parseEvidenceCodes("[PB,UT] benchmark JSON plus unit test")).toEqual(["PB", "UT"]); // prose caps are not codes
    expect(() => parseEvidenceCodes("[UT,XY] bad code in list")).toThrow(ChecklistError);
    expect(() => parseEvidenceCodes("")).toThrow(ChecklistError);
    expect(() => parseEvidenceCodes("no codes here at all")).toThrow(ChecklistError);
    expect(() => parseEvidenceCodes("Vitest report with seed and counts, no codes")).toThrow(ChecklistError);
    expect(() => generateChecklist({ id: "", verification: "[UT]" })).toThrow(ChecklistError);
  });
});
