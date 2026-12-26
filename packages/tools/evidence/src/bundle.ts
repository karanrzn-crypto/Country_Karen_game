/**
 * packages/tools/evidence/src/bundle.ts — evidence bundle writer with a
 * hashed manifest (WBS-006033; standard from TST#evidence-standard,
 * requirement P39.10).
 *
 * A bundle collects the artifacts of one verified task — run logs, data
 * snapshots, test results — together with a manifest that carries:
 *   - one SHA-256 content hash per file (+ byte length, so truncation is
 *     detected too, not just edits);
 *   - the bundle's evidence codes (subset of the frozen 14) with one line
 *     per code, so a tick can be checked against exactly the artifacts it
 *     claims;
 *   - a self-hash (`manifestSha256`) over the manifest's own canonical
 *     content without that field, so manifest EDITS are detected as well.
 *
 * `verifyBundle` recomputes everything and reports named problems — a
 * tampered file is detected, never silently accepted. The storage/retention
 * policy (30/90 days, proposed ASM-TST-07) is owned by the evidence
 * standard, not this writer.
 *
 * Dev-only leaf (ADR-0002 amendment): no workspace dependencies; the small
 * canonical-JSON + SHA-256 helpers are local on purpose (test-utils is a
 * sibling leaf, not an import).
 */
import { createHash } from "node:crypto";

/** The frozen 14 evidence codes of TST#evidence-standard — additions need a CHG record. */
export const EVIDENCE_CODES = [
  "UT", "PT", "GR", "IT", "LR", "PB", "SS", "E2E",
  "RV", "DA", "DOC", "LG", "BA", "MAN",
] as const;

export type EvidenceCode = (typeof EVIDENCE_CODES)[number];

/** Artifact roles of TST#evidence-standard (7 artifact kinds). */
export const ARTIFACT_ROLES = [
  "log",            // لاگ اجرا — LG (+LR)
  "snapshot",       // اسنپ‌شات داده — GR, DA
  "result",         // نتیجهٔ آزمون — UT, PT, IT
  "chart",          // نمودار/داشبورد — PB, LR, BA
  "screenshot",     // اسکرین‌شات — SS
  "repro",          // مراحل بازتولید — MAN, RV
  "comparison",     // مقایسهٔ قبل/بعد — BA (+GR)
] as const;

export type ArtifactRole = (typeof ARTIFACT_ROLES)[number];

/** One artifact going into a bundle. */
export interface BundleFile {
  /** Path inside the bundle, e.g. "results/TC-0001.json". */
  path: string;
  /** Artifact role (see ARTIFACT_ROLES). */
  role: ArtifactRole;
  /** The artifact content. */
  content: string;
  /** The evidence code(s) this artifact serves (subset of the 14). */
  evidenceCodes: readonly EvidenceCode[];
}

/** One manifest file row. */
export interface ManifestFileRow {
  path: string;
  role: ArtifactRole;
  bytes: number;
  sha256: string;
  evidenceCodes: string[];
}

/** The manifest — hashes per file + the bundle's evidence codes + self-hash. */
export interface BundleManifest {
  bundleId: string;
  /** Task (WBS id) the evidence belongs to. */
  taskRef: string;
  /** ISO timestamp of bundle creation (wall clock of the writer run). */
  createdAt: string;
  /** All evidence codes claimed by this bundle, sorted, no duplicates. */
  evidenceCodes: string[];
  /** One required-artifact line per evidence code (the checklist surface). */
  evidenceLines: string[];
  files: ManifestFileRow[];
  /** SHA-256 of the manifest's canonical content WITHOUT this field. */
  manifestSha256: string;
}

/** A written bundle: manifest + the files themselves (in-memory here). */
export interface EvidenceBundle {
  manifest: BundleManifest;
  /** path → content, exactly the files listed in the manifest. */
  files: Record<string, string>;
}

/** Named verification problems — one per detected defect, never silent. */
export type BundleProblem =
  | { kind: "hash-mismatch"; path: string; expected: string; actual: string }
  | { kind: "size-mismatch"; path: string; expected: number; actual: number }
  | { kind: "missing-file"; path: string }
  | { kind: "unlisted-file"; path: string }
  | { kind: "manifest-tampered"; expected: string; actual: string }
  | { kind: "unknown-evidence-code"; code: string }
  | { kind: "empty-bundle" };

export interface BundleVerification {
  ok: boolean;
  problems: BundleProblem[];
}

export class BundleError extends Error {
  constructor(message: string) {
    super(`BundleError: ${message}`);
    this.name = "BundleError";
  }
}

// -- local canonical JSON + sha256 (leaf package: no sibling imports) ------

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

const CODE_SET = new Set<string>(EVIDENCE_CODES);

/** Human name per evidence code — used in the one-line-per-code listing. */
export const EVIDENCE_CODE_NAMES: Record<EvidenceCode, string> = {
  UT: "unit test report",
  PT: "property test report (seeded, with shrink report)",
  GR: "golden/replay hash comparison",
  IT: "integration test report",
  LR: "long-run report with world-health metrics",
  PB: "performance benchmark JSON",
  SS: "screenshot with scenario/state ids",
  E2E: "Playwright trace of a user workflow",
  RV: "signed independent review checklist",
  DA: "data audit report (validator, source, confidence layer)",
  DOC: "repo document with completed checklist",
  LG: "structured run log stamped with game days",
  BA: "before/after numeric comparison",
  MAN: "manual steps with visual evidence",
};

function manifestSelfHash(manifest: Omit<BundleManifest, "manifestSha256">): string {
  return sha256(canonicalJson(manifest));
}

/**
 * Write a bundle: validates codes and file rows, then returns the bundle
 * with its hashed manifest. The bundle lists its evidence codes with one
 * line per code.
 */
export function writeEvidenceBundle(input: {
  bundleId: string;
  taskRef: string;
  createdAt: string;
  files: readonly BundleFile[];
}): EvidenceBundle {
  if (!input.bundleId || typeof input.bundleId !== "string") {
    throw new BundleError("bundleId is required");
  }
  if (!input.taskRef || typeof input.taskRef !== "string") {
    throw new BundleError("taskRef (WBS id) is required");
  }
  if (input.files.length === 0) {
    throw new BundleError("an evidence bundle needs at least one artifact file");
  }
  const seenPaths = new Set<string>();
  const codes = new Set<EvidenceCode>();
  const rows: ManifestFileRow[] = [];
  const files: Record<string, string> = {};
  for (const file of input.files) {
    if (!file.path || typeof file.path !== "string") {
      throw new BundleError("every bundle file needs a path");
    }
    if (seenPaths.has(file.path)) {
      throw new BundleError(`duplicate bundle path "${file.path}"`);
    }
    seenPaths.add(file.path);
    if (!(ARTIFACT_ROLES as readonly string[]).includes(file.role)) {
      throw new BundleError(`file "${file.path}": unknown artifact role "${String(file.role)}"`);
    }
    for (const code of file.evidenceCodes) {
      if (!CODE_SET.has(code)) {
        throw new BundleError(`file "${file.path}": evidence code "${code}" is not one of the frozen 14 (additions need a CHG record)`);
      }
      codes.add(code);
    }
    const bytes = Buffer.byteLength(file.content, "utf8");
    rows.push({
      path: file.path,
      role: file.role,
      bytes,
      sha256: sha256(file.content),
      evidenceCodes: [...file.evidenceCodes],
    });
    files[file.path] = file.content;
  }
  const evidenceCodes = [...codes].sort();
  const evidenceLines = evidenceCodes.map((code) => {
    const name = EVIDENCE_CODE_NAMES[code as EvidenceCode];
    return `${code} — ${name}: required artifact present in this bundle`;
  });
  const manifestBody: Omit<BundleManifest, "manifestSha256"> = {
    bundleId: input.bundleId,
    taskRef: input.taskRef,
    createdAt: input.createdAt,
    evidenceCodes,
    evidenceLines,
    files: rows,
  };
  return {
    manifest: { ...manifestBody, manifestSha256: manifestSelfHash(manifestBody) },
    files,
  };
}

/**
 * Verify a bundle end-to-end: every manifest row is matched against the
 * actual file (hash + byte length), no unlisted files exist, the manifest
 * self-hash is intact, and all listed codes are among the frozen 14.
 * Returns every problem found — ok === true only when problems is empty.
 */
export function verifyBundle(bundle: EvidenceBundle): BundleVerification {
  const problems: BundleProblem[] = [];
  const { manifest } = bundle;
  if (manifest.files.length === 0) {
    problems.push({ kind: "empty-bundle" });
  }
  const listedPaths = new Set<string>();
  for (const row of manifest.files) {
    listedPaths.add(row.path);
    const content = bundle.files[row.path];
    if (content === undefined) {
      problems.push({ kind: "missing-file", path: row.path });
      continue;
    }
    const actualBytes = Buffer.byteLength(content, "utf8");
    if (actualBytes !== row.bytes) {
      problems.push({ kind: "size-mismatch", path: row.path, expected: row.bytes, actual: actualBytes });
    }
    const actualHash = sha256(content);
    if (actualHash !== row.sha256) {
      problems.push({ kind: "hash-mismatch", path: row.path, expected: row.sha256, actual: actualHash });
    }
  }
  for (const path of Object.keys(bundle.files)) {
    if (!listedPaths.has(path)) {
      problems.push({ kind: "unlisted-file", path });
    }
  }
  for (const code of manifest.evidenceCodes) {
    if (!CODE_SET.has(code)) {
      problems.push({ kind: "unknown-evidence-code", code });
    }
  }
  const { manifestSha256, ...body } = manifest;
  const actualSelfHash = manifestSelfHash(body as Omit<BundleManifest, "manifestSha256">);
  if (actualSelfHash !== manifestSha256) {
    problems.push({ kind: "manifest-tampered", expected: manifestSha256, actual: actualSelfHash });
  }
  return { ok: problems.length === 0, problems };
}

/** Tamper helper for tests and reviews: replace a file's content in a copy. */
export function tamperFile(bundle: EvidenceBundle, path: string, newContent: string): EvidenceBundle {
  return {
    manifest: structuredClone(bundle.manifest),
    files: { ...bundle.files, [path]: newContent },
  };
}
