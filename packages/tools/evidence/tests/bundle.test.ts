/**
 * @tst-id TC-0012
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement WBS-006033
 * @tst-wbs WBS-006033
 * @tst-owner TST
 * @tst-status active
 *
 * Evidence bundle writer (WBS-006033 acceptance): manifest verification
 * passes on 20 of 20 clean bundles; 1 of 1 tampered file detected (0
 * undetected); every bundle lists its evidence codes with one line per
 * code; plus a seeded fast-check property: ANY content change to ANY file
 * breaks verification with a named hash-mismatch problem.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ARTIFACT_ROLES,
  BundleError,
  EVIDENCE_CODES,
  tamperFile,
  verifyBundle,
  writeEvidenceBundle,
} from "../src/index.ts";
import type { BundleFile, EvidenceBundle } from "../src/index.ts";

/** Deterministic 20-bundle table: varied tasks, roles, codes and contents. */
function buildBundle(index: number): EvidenceBundle {
  const role = ARTIFACT_ROLES[index % ARTIFACT_ROLES.length] ?? "result";
  const codes: BundleFile["evidenceCodes"] = index % 3 === 0
    ? ["UT", "LG"]
    : index % 3 === 1
      ? ["PT", "RV"]
      : ["UT", "PT", "BA"];
  const files: BundleFile[] = [
    {
      path: `results/TC-00${index}/run.json`,
      role,
      content: JSON.stringify({ test: `TC-00${index}`, passed: true, failures: 0, seed: 20261226 }),
      evidenceCodes: codes,
    },
    {
      path: `logs/run-${index}.log`,
      role: "log",
      content: `[game-day 0] bundle ${index} evidence line\n[game-day 30] checkpoint hash abc\n`,
      evidenceCodes: ["LG"],
    },
  ];
  return writeEvidenceBundle({
    bundleId: `EV-B${String(index).padStart(3, "0")}`,
    taskRef: `WBS-0060${20 + (index % 20)}`,
    createdAt: "2026-12-26T12:00:00.000Z",
    files,
  });
}

describe("TC-0012 evidence bundle writer (WBS-006033)", () => {
  it("manifest verification passes on 20 of 20 clean bundles", () => {
    for (let index = 0; index < 20; index++) {
      const bundle = buildBundle(index);
      const verification = verifyBundle(bundle);
      expect(verification.problems, `bundle ${index} must verify clean`).toEqual([]);
      expect(verification.ok).toBe(true);
    }
  });

  it("each bundle lists its evidence codes — one line per code, sorted, within the frozen 14", () => {
    for (let index = 0; index < 20; index++) {
      const { manifest } = buildBundle(index);
      expect(manifest.evidenceCodes.length).toBeGreaterThan(0);
      expect([...manifest.evidenceCodes].sort()).toEqual(manifest.evidenceCodes);
      expect(new Set(manifest.evidenceCodes).size).toBe(manifest.evidenceCodes.length);
      for (const code of manifest.evidenceCodes) {
        expect((EVIDENCE_CODES as readonly string[]).includes(code)).toBe(true);
      }
      expect(manifest.evidenceLines.length).toBe(manifest.evidenceCodes.length);
      for (let i = 0; i < manifest.evidenceCodes.length; i++) {
        expect(manifest.evidenceLines[i]).toContain(manifest.evidenceCodes[i]);
      }
    }
  });

  it("1 of 1 tampered file is detected — named hash-mismatch problem, never silent", () => {
    const bundle = buildBundle(7);
    const tampered = tamperFile(bundle, "logs/run-7.log", "[game-day 0] bundle 7 evidence line\n[game-day 30] checkpoint hash CHANGED\n");
    const verification = verifyBundle(tampered);
    expect(verification.ok).toBe(false);
    const hashProblems = verification.problems.filter((p) => p.kind === "hash-mismatch" && p.path === "logs/run-7.log");
    expect(hashProblems.length).toBe(1);
    expect(hashProblems[0]).toMatchObject({ kind: "hash-mismatch", path: "logs/run-7.log" });
  });

  it("property: ANY content change to ANY file breaks verification (seeded)", async () => {
    const bundle = buildBundle(3);
    const paths = Object.keys(bundle.files);
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: paths.length - 1 }),
        fc.string({ minLength: 1, maxLength: 40 }),
        (fileIndex, payload) => {
          const path = paths[fileIndex];
          if (path === undefined) return false;
          const tampered = tamperFile(bundle, path, payload);
          const verification = verifyBundle(tampered);
          return !verification.ok
            && verification.problems.some((p) => p.kind === "hash-mismatch" && p.path === path);
        },
      ),
      { seed: 20261226, numRuns: 2000 },
    );
  });

  it("manifest tampering, missing files, unlisted files and empty bundles are detected", () => {
    const bundle = buildBundle(11);
    // manifest row edited (bytes changed without re-hash)
    const manifestTampered: EvidenceBundle = {
      manifest: { ...bundle.manifest, files: bundle.manifest.files.map((row) => ({ ...row, bytes: row.bytes + 1 })) },
      files: { ...bundle.files },
    };
    expect(verifyBundle(manifestTampered).problems.some((p) => p.kind === "manifest-tampered")).toBe(true);
    // file removed
    const files = { ...bundle.files };
    delete files["logs/run-11.log"];
    expect(verifyBundle({ manifest: bundle.manifest, files }).problems.some((p) => p.kind === "missing-file")).toBe(true);
    // unlisted extra file
    expect(verifyBundle({ manifest: bundle.manifest, files: { ...bundle.files, "extra.txt": "smuggled" } })
      .problems.some((p) => p.kind === "unlisted-file")).toBe(true);
    // unknown code in the manifest code list
    expect(verifyBundle({ manifest: { ...bundle.manifest, evidenceCodes: ["XX"] }, files: { ...bundle.files } })
      .problems.some((p) => p.kind === "unknown-evidence-code")).toBe(true);
    // empty bundle
    expect(verifyBundle({ manifest: { ...bundle.manifest, files: [] }, files: {} })
      .problems.some((p) => p.kind === "empty-bundle")).toBe(true);
  });

  it("writing rejects unknown codes, duplicate paths, empty file sets and bad ids", () => {
    const goodFile: BundleFile = { path: "results/x.json", role: "result", content: "{}", evidenceCodes: ["UT"] };
    expect(() => writeEvidenceBundle({ bundleId: "", taskRef: "WBS-006033", createdAt: "t", files: [goodFile] })).toThrow(BundleError);
    expect(() => writeEvidenceBundle({ bundleId: "B", taskRef: "", createdAt: "t", files: [goodFile] })).toThrow(BundleError);
    expect(() => writeEvidenceBundle({ bundleId: "B", taskRef: "WBS-006033", createdAt: "t", files: [] })).toThrow(BundleError);
    expect(() => writeEvidenceBundle({
      bundleId: "B", taskRef: "WBS-006033", createdAt: "t",
      files: [{ ...goodFile, evidenceCodes: ["ZZ" as never] }],
    })).toThrow(/frozen 14/);
    expect(() => writeEvidenceBundle({
      bundleId: "B", taskRef: "WBS-006033", createdAt: "t",
      files: [goodFile, { ...goodFile }],
    })).toThrow(/duplicate/);
    expect(() => writeEvidenceBundle({
      bundleId: "B", taskRef: "WBS-006033", createdAt: "t",
      files: [{ ...goodFile, role: "nope" as never }],
    })).toThrow(/unknown artifact role/);
  });
});
