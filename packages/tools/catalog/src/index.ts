/**
 * packages/tools/catalog/src/index.ts — test catalogue generator from test
 * metadata headers (WBS-006037; catalogue fields from TST#test-catalogue,
 * task WBS-006019).
 *
 * Every test file carries its catalogue row in a metadata header block
 * (`@tst-*` comments at the top of the file). The generator parses those
 * headers and produces the six mandatory catalogue fields — id, layer,
 * scenario class, evidence code, requirement id, owner, status — plus the
 * file path. Files with missing or invalid fields are REPORTED as
 * problems, never silently skipped: the catalogue must never drift from
 * the tests it describes (the anti-drift rule of TST#test-catalogue —
 * a catalogue/test mismatch fails the catalogue job).
 *
 * Enums are the frozen sets of the TST design:
 *   - 10 layers        (#test-layers)
 *   - 10 scenario classes (#scenario-classes)
 *   - 14 evidence codes   (#evidence-standard)
 *   - 4 statuses       planned / active / quarantined / retired (ASM-TST-10)
 *
 * Dev-only leaf (ADR-0002 amendment): no workspace dependencies.
 */

/** The 10 test layers of TST#test-layers. */
export const TEST_LAYERS = [
  "unit",
  "integration",
  "data-validation",
  "ai-behaviour",
  "economic-reconciliation",
  "long-run",
  "ui-workflows",
  "save-load",
  "performance",
  "user-acceptance",
] as const;

export type TestLayer = (typeof TEST_LAYERS)[number];

/** The 10 scenario classes of TST#scenario-classes. */
export const SCENARIO_CLASSES = [
  "C-REPLAY",
  "C-GOLDEN",
  "C-PROPERTY",
  "C-CHAIN",
  "C-RECON",
  "C-SAVE",
  "C-AI",
  "C-LR",
  "C-E2E",
  "C-PERF",
] as const;

export type CatalogScenarioClass = (typeof SCENARIO_CLASSES)[number];

/** The frozen 14 evidence codes of TST#evidence-standard. */
export const EVIDENCE_CODES = [
  "UT", "PT", "GR", "IT", "LR", "PB", "SS", "E2E",
  "RV", "DA", "DOC", "LG", "BA", "MAN",
] as const;

export type CatalogEvidenceCode = (typeof EVIDENCE_CODES)[number];

/** Test statuses (proposed ASM-TST-10). */
export const TEST_STATUSES = ["planned", "active", "quarantined", "retired"] as const;

export type TestStatus = (typeof TEST_STATUSES)[number];

/** One catalogue row — the six mandatory fields of TST#test-catalogue. */
export interface CatalogEntry {
  /** Test id, pattern TC-<NNNN>. Unique and immutable; ids are never recycled. */
  testId: string;
  layer: TestLayer;
  scenarioClass: CatalogScenarioClass;
  /** Evidence codes claimed by the test (subset of the 14, at least one). */
  evidenceCodes: CatalogEvidenceCode[];
  /** Requirement reference (WBS-NNNNNN, DEC-/AUTO- id or P39.nn) — at least one. */
  requirements: string[];
  owner: string;
  status: TestStatus;
  /** Repo path of the test file (orientation for the central sheet). */
  file: string;
}

/** Named problem kinds — a file with a problem is reported, never skipped. */
export type CatalogProblemKind =
  | "missing-header"
  | "missing-field"
  | "bad-test-id"
  | "bad-layer"
  | "bad-class"
  | "bad-evidence-code"
  | "bad-status"
  | "duplicate-test-id";

export interface CatalogProblem {
  kind: CatalogProblemKind;
  file: string;
  detail: string;
}

export interface Catalog {
  entries: CatalogEntry[];
  problems: CatalogProblem[];
  /** Summary counts for the central sheet (10_TEST_CATALOG). */
  summary: {
    total: number;
    byLayer: Record<string, number>;
    byStatus: Record<string, number>;
    byClass: Record<string, number>;
  };
}

const TEST_ID_PATTERN = /^TC-\d{4,}$/;
// requirement refs come from the workbook format — pipes optional: WBS-006021 / |P39.02|
const REQUIREMENT_PATTERN = /^\|?(WBS-\d{6}|DEC-\d+|AUTO-\d+|P39\.\d+)\|?$/;

const LAYER_SET = new Set<string>(TEST_LAYERS);
const CLASS_SET = new Set<string>(SCENARIO_CLASSES);
const CODE_SET = new Set<string>(EVIDENCE_CODES);
const STATUS_SET = new Set<string>(TEST_STATUSES);

/** Parsed metadata header of one file (raw string values). */
export interface TestMetadata {
  testId: string;
  layer: string;
  scenarioClass: string;
  evidenceCodes: string[];
  requirements: string[];
  owner: string;
  status: string;
}

/**
 * Parse the `@tst-*` metadata header block from a test file's source.
 * Recognised keys: id, layer, class, evidence, requirement, owner, status
 * (e.g. `* @tst-id TC-0001`). Returns null when the file has NO metadata
 * header at all (reported as missing-header by the generator).
 */
export function parseTestMetadata(source: string): TestMetadata | null {
  const keys = ["id", "layer", "class", "evidence", "requirement", "owner", "status"] as const;
  const found: Partial<Record<(typeof keys)[number], string>> = {};
  let sawHeaderLine = false;
  for (const line of source.split("\n")) {
    const trimmed = line.trimStart();
    const isCommentish = trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.length === 0;
    if (!isCommentish) {
      if (sawHeaderLine) break; // header block ended — the code starts here
      continue; // leading blank lines before the header are tolerated
    }
    if (trimmed.startsWith("/*") || trimmed.startsWith("//") || trimmed === "*" || trimmed === "*/") {
      sawHeaderLine = true;
      continue; // /** opener, // ruler, bare * and */ are header furniture
    }
    sawHeaderLine = true;
    const match = line.match(/@tst-([a-z]+)\s+(.+)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (!key || !rawValue) continue;
    if ((keys as readonly string[]).includes(key)) {
      found[key as (typeof keys)[number]] = rawValue.trim();
    }
  }
  if (Object.keys(found).length === 0) return null;
  return {
    testId: found.id ?? "",
    layer: found.layer ?? "",
    scenarioClass: found.class ?? "",
    evidenceCodes: (found.evidence ?? "").split(",").map((c) => c.trim()).filter(Boolean),
    requirements: (found.requirement ?? "").split(",").map((r) => r.trim()).filter(Boolean),
    owner: found.owner ?? "",
    status: found.status ?? "",
  };
}

/**
 * Generate the catalogue from a set of test files (path + source). Every
 * file must yield a complete, valid entry; anything else is a named
 * problem. Duplicate test ids are problems (ids are unique and never
 * recycled). The result is sorted by test id.
 */
export function generateCatalog(files: readonly { path: string; source: string }[]): Catalog {
  const entries: CatalogEntry[] = [];
  const problems: CatalogProblem[] = [];
  const seenIds = new Map<string, string>(); // testId → file

  for (const file of files) {
    const metadata = parseTestMetadata(file.source);
    if (metadata === null) {
      problems.push({ kind: "missing-header", file: file.path, detail: "no @tst-* metadata header block found" });
      continue;
    }
    const problemsBefore = problems.length;
    if (!TEST_ID_PATTERN.test(metadata.testId)) {
      problems.push({ kind: "bad-test-id", file: file.path, detail: `test id "${metadata.testId}" does not match TC-<NNNN>` });
    }
    if (!LAYER_SET.has(metadata.layer)) {
      problems.push({ kind: "bad-layer", file: file.path, detail: `layer "${metadata.layer}" is not one of the 10 test layers` });
    }
    if (!CLASS_SET.has(metadata.scenarioClass)) {
      problems.push({ kind: "bad-class", file: file.path, detail: `scenario class "${metadata.scenarioClass}" is not one of the 10 classes` });
    }
    const codes = metadata.evidenceCodes.filter((c) => CODE_SET.has(c));
    if (metadata.evidenceCodes.length === 0 || codes.length !== metadata.evidenceCodes.length) {
      problems.push({ kind: "bad-evidence-code", file: file.path, detail: `evidence codes [${metadata.evidenceCodes.join(", ")}] must be a non-empty subset of the frozen 14` });
    }
    const requirements = metadata.requirements
      .map((r) => (r.startsWith("|") && r.endsWith("|") && r.length > 2 ? r.slice(1, -1) : r))
      .filter((r) => REQUIREMENT_PATTERN.test(r));
    if (metadata.requirements.length === 0 || requirements.length !== metadata.requirements.length) {
      problems.push({ kind: "missing-field", file: file.path, detail: `requirements [${metadata.requirements.join(", ")}] — each must match WBS-NNNNNN / DEC-n / AUTO-n / P39.nn, at least one required` });
    }
    if (!metadata.owner) {
      problems.push({ kind: "missing-field", file: file.path, detail: "owner is required (orphan record = catalogue job failure)" });
    }
    if (!STATUS_SET.has(metadata.status)) {
      problems.push({ kind: "bad-status", file: file.path, detail: `status "${metadata.status}" is not one of planned/active/quarantined/retired` });
    }
    if (problems.length > problemsBefore) continue; // this file is reported, not catalogued

    const testId = metadata.testId;
    const previous = seenIds.get(testId);
    if (previous !== undefined) {
      problems.push({ kind: "duplicate-test-id", file: file.path, detail: `test id ${testId} already used by ${previous} (ids are unique and never recycled)` });
      continue;
    }
    seenIds.set(testId, file.path);
    entries.push({
      testId,
      layer: metadata.layer as TestLayer,
      scenarioClass: metadata.scenarioClass as CatalogScenarioClass,
      evidenceCodes: codes as CatalogEvidenceCode[],
      requirements,
      owner: metadata.owner,
      status: metadata.status as TestStatus,
      file: file.path,
    });
  }

  entries.sort((a, b) => (a.testId < b.testId ? -1 : a.testId > b.testId ? 1 : 0));
  const byLayer: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  const byClass: Record<string, number> = {};
  for (const entry of entries) {
    byLayer[entry.layer] = (byLayer[entry.layer] ?? 0) + 1;
    byStatus[entry.status] = (byStatus[entry.status] ?? 0) + 1;
    byClass[entry.scenarioClass] = (byClass[entry.scenarioClass] ?? 0) + 1;
  }
  return { entries, problems, summary: { total: entries.length, byLayer, byStatus, byClass } };
}
