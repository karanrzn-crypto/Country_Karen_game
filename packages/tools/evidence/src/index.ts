/**
 * packages/tools/evidence/src/index.ts — public surface of the evidence
 * tools package (WBS-006033 bundle writer + WBS-006034 checklist
 * generator). Dev-only leaf; not part of the frozen test-utils API.
 */
export {
  ARTIFACT_ROLES,
  BundleError,
  EVIDENCE_CODES,
  EVIDENCE_CODE_NAMES,
  tamperFile,
  verifyBundle,
  writeEvidenceBundle,
} from "./bundle.ts";
export type {
  ArtifactRole,
  BundleFile,
  BundleManifest,
  BundleProblem,
  BundleVerification,
  EvidenceBundle,
  EvidenceCode,
  ManifestFileRow,
} from "./bundle.ts";
export {
  ChecklistError,
  generateChecklist,
  generateChecklists,
  parseEvidenceCodes,
} from "./checklist.ts";
export type { ChecklistLine, TaskChecklist, TaskEvidenceRow } from "./checklist.ts";
