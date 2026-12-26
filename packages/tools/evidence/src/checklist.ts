/**
 * packages/tools/evidence/src/checklist.ts — tick-verification checklist
 * generator from task evidence fields (WBS-006034; requirement P39.11,
 * status definitions from TST#status-definitions).
 *
 * The generator produces ONE checklist line per evidence code found in a
 * task's verification field, so a ☑ COMPLETED & VERIFIED tick can be
 * checked against exactly the evidence it claims. It NEVER sets ticks
 * itself: the output is `- [ ]` (unchecked) — ticking is the owner's
 * recorded decision, not a generator side effect (AUTO-004: progress
 * counts only ticks with non-empty evidence).
 *
 * Verification fields follow the workbook format: `[UT,PT,RV]` /
 * `UT,PT` / `[UT,PT,RV] plus fast-check 2000 mutated fixtures`.
 * Codes outside the frozen 14 are rejected with a named error (they
 * cannot silently pass as evidence).
 */
import { EVIDENCE_CODES } from "./bundle.ts";
import type { EvidenceCode } from "./bundle.ts";

/** What each code's line asks for (from the TST#evidence-standard table). */
const CODE_REQUIREMENTS: Record<EvidenceCode, string> = {
  UT: "attach the Vitest report naming the test with pass/fail counts",
  PT: "attach the fast-check report with seed, case count and shrink report",
  GR: "attach the replay/golden hash comparison (reference vs computed, checkpoint)",
  IT: "attach the integration report listing the involved systems",
  LR: "attach the multi-decade run report with world-health metrics and verdict",
  PB: "attach the benchmark JSON (benchmarkId, baseline, measured, delta/verdict, environment, runStatistics)",
  SS: "attach the screenshot with scenario id and state id/day and buildId",
  E2E: "attach the Playwright trace with workflow name and executed steps",
  RV: "attach the signed review checklist (reviewer ≠ implementer) referencing each item's evidence",
  DA: "attach the data audit report (validator, source, confidence layer)",
  DOC: "attach the repo document path and version with its checklist complete",
  LG: "attach the structured run log (game-day stamped, no wall clock)",
  BA: "attach the before/after comparison (two values with unit, two run/commit ids)",
  MAN: "attach the manual steps with visual evidence per step",
};

export class ChecklistError extends Error {
  constructor(message: string) {
    super(`ChecklistError: ${message}`);
    this.name = "ChecklistError";
  }
}

/** A task row as it appears in the workbook (only the fields we need). */
export interface TaskEvidenceRow {
  /** WBS id, e.g. "WBS-006021". */
  id: string;
  /** Task title (orientation in the report). */
  title?: string;
  /** The verification-method field, e.g. "[UT,PT] Vitest reference sequence plus lint rule count". */
  verification: string;
}

/** One generated checklist line. */
export interface ChecklistLine {
  code: EvidenceCode;
  line: string;
}

export interface TaskChecklist {
  taskId: string;
  /** Parsed codes in the order they appear in the verification field. */
  codes: EvidenceCode[];
  /** One line per code — 0 missing. */
  lines: ChecklistLine[];
  /** The full checklist block (markdown), ready to paste into a review record. */
  block: string;
}

const CODE_MATCH = /[A-Z][A-Z0-9]{1,3}(?![-\w])/g;

/** Parse the evidence codes out of a verification field; unknown codes are rejected. */
export function parseEvidenceCodes(verification: string): EvidenceCode[] {
  if (typeof verification !== "string" || verification.length === 0) {
    throw new ChecklistError("verification field is required");
  }
  const frozen = new Set<string>(EVIDENCE_CODES);
  const found: EvidenceCode[] = [];
  for (const match of verification.matchAll(CODE_MATCH)) {
    const candidate = match[0];
    if (!frozen.has(candidate)) {
      // ALL-CAPS tokens outside the frozen 14 are only fatal in code
      // position (inside the bracketed verification list, e.g. "[UT,XY]");
      // prose like "benchmark JSON plus unit test" or ids like "TC-0001"
      // are not evidence codes
      if (isCodeLike(verification, match.index ?? 0)) {
        throw new ChecklistError(`unknown evidence code "${candidate}" in "${verification}" — codes are the frozen 14; additions need a CHG record`);
      }
      continue;
    }
    if (!found.includes(candidate as EvidenceCode)) {
      found.push(candidate as EvidenceCode);
    }
  }
  if (found.length === 0) {
    throw new ChecklistError(`no evidence code found in "${verification}" — a tick needs at least one`);
  }
  return found;
}

function isCodeLike(source: string, index: number): boolean {
  // an unknown ALL-CAPS token only fails the parse when it sits in code
  // position: inside the bracketed verification list, e.g. "[UT,XY]"
  const before = source.lastIndexOf("[", index);
  const after = source.indexOf("]", index);
  return before !== -1 && (after !== -1 || source.slice(index).includes(","));
}

/**
 * Generate the tick-verification checklist for one task. Emits exactly one
 * `- [ ]` line per evidence code in the task's verification field —
 * unchecked by design (the generator never sets ticks).
 */
export function generateChecklist(task: TaskEvidenceRow): TaskChecklist {
  if (!task.id || typeof task.id !== "string") {
    throw new ChecklistError("task id is required");
  }
  const codes = parseEvidenceCodes(task.verification);
  const lines: ChecklistLine[] = codes.map((code) => ({
    code,
    line: `- [ ] ${code}: ${CODE_REQUIREMENTS[code]} — evidence for ${task.id}${task.title ? ` ("${task.title}")` : ""}`,
  }));
  const header = `### Tick verification — ${task.id}${task.title ? ` — ${task.title}` : ""}`;
  const block = [header, ...lines.map((l) => l.line)].join("\n");
  return { taskId: task.id, codes, lines, block };
}

/**
 * Generate checklists for a batch of tasks (the workbook export shape).
 * Every task yields its checklist — a task without codes is a named
 * failure, not a skipped row.
 */
export function generateChecklists(tasks: readonly TaskEvidenceRow[]): TaskChecklist[] {
  return tasks.map((task) => generateChecklist(task));
}
