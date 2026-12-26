/**
 * packages/test-utils/src/snapshot/golden.ts — golden snapshot update workflow
 * with named approval (WBS-006026).
 *
 * Golden snapshots only change through THIS workflow: an update is refused
 * unless an approval record names the reviewer id and the diff hash of the
 * new value. The approval policy itself lives in the evidence standard
 * (TST#evidence-standard); the golden DATA is domain-owned. File IO is
 * injected so tests can run the workflow against memory.
 */
import { stateHash } from "./hash.ts";

/** Missing/invalid approval — the update is refused. */
export class UnapprovedGoldenUpdateError extends Error {
  constructor(path: string, reason: string) {
    super(`UnapprovedGoldenUpdateError for "${path}": ${reason}`);
    this.name = "UnapprovedGoldenUpdateError";
  }
}

/** No golden file yet — tests should create it via an approved update. */
export class NoGoldenError extends Error {
  constructor(path: string) {
    super(`NoGoldenError: no golden file at "${path}"`);
    this.name = "NoGoldenError";
  }
}

/** Named approval: reviewer id + diff hash are both mandatory. */
export interface GoldenApproval {
  /** Who reviewed the diff (must differ from the implementer per TST.008 RV). */
  reviewerId: string;
  /** SHA-256 of the NEW value — binds the approval to exactly one payload. */
  diffHash: string;
  /** Optional note recorded with the approval. */
  note?: string;
}

/** Stored approval record (what lands next to the golden file). */
export interface GoldenApprovalRecord extends GoldenApproval {
  goldenPath: string;
  approvedValueHash: string;
}

/** Minimal file IO seam — memory in tests, node:fs in the CLI adapter. */
export interface GoldenFileIo {
  exists(path: string): boolean;
  read(path: string): string;
  write(path: string, content: string): void;
}

export interface GoldenWorkflow {
  /** Load a golden value; throws NoGoldenError when absent. */
  loadGolden<T = unknown>(path: string): { value: T; hash: string };
  /**
   * Update a golden file. WITHOUT a valid approval this ALWAYS throws
   * (10/10 rejection acceptance). WITH a valid approval the new value is
   * written and an approval record is stored next to it (reviewer id +
   * diff hash), and the approval is logged (LG evidence trail).
   */
  updateGolden<T = unknown>(path: string, newValue: T, approval: GoldenApproval): { hash: string; record: GoldenApprovalRecord };
  /** Read the stored approval record for a golden path (if any). */
  approvalRecord(path: string): GoldenApprovalRecord | undefined;
}

function approvalPathFor(goldenPath: string): string {
  return `${goldenPath}.approval.json`;
}

export function createGoldenWorkflow(io: GoldenFileIo, logLine: (line: string) => void = console.log): GoldenWorkflow {
  return {
    loadGolden<T = unknown>(path: string): { value: T; hash: string } {
      if (!io.exists(path)) throw new NoGoldenError(path);
      const value = JSON.parse(io.read(path)) as T;
      return { value, hash: stateHash(value) };
    },

    updateGolden<T = unknown>(path: string, newValue: T, approval: GoldenApproval): { hash: string; record: GoldenApprovalRecord } {
      if (approval === null || typeof approval !== "object") {
        throw new UnapprovedGoldenUpdateError(path, "no approval record supplied");
      }
      if (!approval.reviewerId || typeof approval.reviewerId !== "string") {
        throw new UnapprovedGoldenUpdateError(path, "approval.reviewerId is required (named approval)");
      }
      const hash = stateHash(newValue);
      if (approval.diffHash !== hash) {
        throw new UnapprovedGoldenUpdateError(path, `approval.diffHash ${String(approval.diffHash)} does not match the new value hash ${hash}`);
      }
      const record: GoldenApprovalRecord = {
        goldenPath: path,
        reviewerId: approval.reviewerId,
        diffHash: approval.diffHash,
        approvedValueHash: hash,
        ...(approval.note !== undefined ? { note: approval.note } : {}),
      };
      io.write(path, JSON.stringify(newValue, null, 2) + "\n");
      io.write(approvalPathFor(path), JSON.stringify(record, null, 2) + "\n");
      logLine(`[test-utils][golden] approved update file=${path} reviewer=${record.reviewerId} diffHash=${record.diffHash}`);
      return { hash, record };
    },

    approvalRecord(path: string): GoldenApprovalRecord | undefined {
      const recordPath = approvalPathFor(path);
      if (!io.exists(recordPath)) return undefined;
      return JSON.parse(io.read(recordPath)) as GoldenApprovalRecord;
    },
  };
}
