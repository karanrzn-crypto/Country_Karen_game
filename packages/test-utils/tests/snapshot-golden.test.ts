/**
 * @tst-id TC-0006
 * @tst-layer unit
 * @tst-class C-GOLDEN
 * @tst-evidence UT
 * @tst-requirement WBS-006026
 * @tst-wbs WBS-006026
 * @tst-owner TST
 * @tst-status active
 *
 * Golden update workflow (WBS-006026 acceptance): unapproved golden updates
 * are rejected in 10 of 10 attempts; approved updates store the reviewer id
 * and diff hash in 10 of 10 cases.
 */
import { describe, expect, it } from "vitest";
import {
  createGoldenWorkflow,
  NoGoldenError,
  stateHash,
  UnapprovedGoldenUpdateError,
} from "../src/index.ts";
import type { GoldenApproval, GoldenFileIo } from "../src/index.ts";

function memoryIo(initial: Record<string, string> = {}): GoldenFileIo & { files: Map<string, string> } {
  const files = new Map<string, string>(Object.entries(initial));
  return {
    files,
    exists: (path) => files.has(path),
    read: (path) => {
      const content = files.get(path);
      if (content === undefined) throw new NoGoldenError(path);
      return content;
    },
    write: (path, content) => {
      files.set(path, content);
    },
  };
}

const APPROVALS: GoldenApproval[] = [
  { reviewerId: "reviewer-a", diffHash: "" }, // diffHash filled per case below
  { reviewerId: "reviewer-b", diffHash: "" },
  { reviewerId: "reviewer-c", diffHash: "" },
  { reviewerId: "reviewer-d", diffHash: "" },
  { reviewerId: "reviewer-e", diffHash: "" },
  { reviewerId: "reviewer-f", diffHash: "" },
  { reviewerId: "reviewer-g", diffHash: "" },
  { reviewerId: "reviewer-h", diffHash: "" },
  { reviewerId: "reviewer-i", diffHash: "" },
  { reviewerId: "reviewer-j", diffHash: "" },
];

describe("TC-0006 golden workflow (WBS-006026)", () => {
  it("unapproved golden update rejected in 10 of 10 attempts", () => {
    const badAttempts: (GoldenApproval | null | undefined)[] = [
      undefined, // no approval at all
      null, // null approval
      { reviewerId: "", diffHash: "x" }, // empty reviewer
      { reviewerId: "r", diffHash: "" }, // empty diff hash
      { reviewerId: "r", diffHash: "deadbeef" }, // wrong diff hash
      { reviewerId: "r" } as unknown as GoldenApproval, // missing diff hash (deliberately malformed input)
      { reviewerId: "  ", diffHash: "x" }, // whitespace reviewer
      { reviewerId: "r", diffHash: "X".repeat(64) }, // 64 chars but wrong
      { reviewerId: "r", diffHash: "0".repeat(63) }, // one char short
      { reviewerId: "r", diffHash: "00000000000000000000000000000000000000000000000000000000000000000" }, // all zeros, wrong
    ];
    expect(badAttempts.length).toBe(10);
    for (const attempt of badAttempts) {
      const io = memoryIo();
      const workflow = createGoldenWorkflow(io, () => {});
      const value = { golden: "state", day: 30 };
      let caught: unknown;
      try {
        workflow.updateGolden("golden/day-30.json", value, attempt as GoldenApproval);
      } catch (e) {
        caught = e;
      }
      expect(caught, `attempt ${JSON.stringify(attempt)} must be rejected`).toBeInstanceOf(UnapprovedGoldenUpdateError);
      expect(io.files.size).toBe(0); // nothing was written
    }
  });

  it("approved update stores reviewer id and diff hash in 10 of 10 accepted updates", () => {
    for (let i = 0; i < APPROVALS.length; i++) {
      const approval = APPROVALS[i];
      if (!approval) throw new Error("test bug");
      const io = memoryIo();
      const workflow = createGoldenWorkflow(io, () => {});
      const value = { golden: `state-${i}`, day: i * 30 };
      const { hash, record } = workflow.updateGolden(`golden/case-${i}.json`, value, {
        reviewerId: approval.reviewerId,
        diffHash: stateHash(value),
      });
      expect(hash).toBe(stateHash(value));
      expect(record.reviewerId).toBe(approval.reviewerId);
      expect(record.diffHash).toBe(stateHash(value));
      expect(record.goldenPath).toBe(`golden/case-${i}.json`);
      // the stored approval record is readable back and matches
      const stored = workflow.approvalRecord(`golden/case-${i}.json`);
      expect(stored?.reviewerId).toBe(approval.reviewerId);
      expect(stored?.diffHash).toBe(stateHash(value));
      // and the golden itself reloads with the right hash
      const reloaded = workflow.loadGolden(`golden/case-${i}.json`);
      expect(reloaded.hash).toBe(stateHash(value));
    }
    expect(APPROVALS.length).toBe(10);
  });

  it("loadGolden on a missing file throws NoGoldenError (nothing auto-created)", () => {
    const workflow = createGoldenWorkflow(memoryIo(), () => {});
    expect(() => workflow.loadGolden("golden/absent.json")).toThrow(NoGoldenError);
  });

  it("approvals are logged (LG trail)", () => {
    const lines: string[] = [];
    const workflow = createGoldenWorkflow(memoryIo(), (line) => lines.push(line));
    const value = { v: 1 };
    workflow.updateGolden("golden/log.json", value, { reviewerId: "reviewer-x", diffHash: stateHash(value) });
    expect(lines.some((line) => line.includes("[test-utils][golden]") && line.includes("reviewer=reviewer-x"))).toBe(true);
  });
});
