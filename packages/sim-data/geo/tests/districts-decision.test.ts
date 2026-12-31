/**
 * @tst-id TC-0440
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008054
 * @tst-wbs WBS-008054
 * @tst-owner GEO
 * @tst-status active
 *
 * The district-source decision record (WBS-008054 acceptance):
 *
 *  - the committed data/geo/districts-source-decision.json is the EXACT
 *    serialization of the frozen DISTRICTS_SOURCE_DECISION TS constant
 *    (JSON.stringify(constant, null, 1) + "\n", byte-equal);
 *  - the validator passes the committed record and fails EVERY seeded
 *    mutation: missing licence status, no fallback, two fallbacks,
 *    non-procedural baseline, single external source class, empty reason;
 *  - structural locks: 5 candidates, unique ids, exactly ONE chosen
 *    fallback (procedural first-party), 2+ external source classes
 *    (districts + land-use), a licence status on every row, NE kept as
 *    the committed base layer (insufficient granularity, not a rejection
 *    of its licence), the baseline owned by URB;
 *  - the artifact is manifest-pinned: data/geo/manifest.json carries its
 *    sha256 + bytes and they match the file on disk.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DISTRICTS_SOURCE_DECISION,
  validateDistrictsDecision,
  type DistrictsSourceDecision,
} from "../src/index.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const DOC_PATH = join(REPO_ROOT, "data", "geo", "districts-source-decision.json");
const MANIFEST_PATH = join(REPO_ROOT, "data", "geo", "manifest.json");

function cloneDecision(): DistrictsSourceDecision {
  return JSON.parse(JSON.stringify(DISTRICTS_SOURCE_DECISION)) as DistrictsSourceDecision;
}

describe("TC-0440 districts source decision — the candidate evaluation record (WBS-008054)", () => {
  it("the committed JSON is the exact serialization of the frozen TS constant (byte-equal)", () => {
    const committed = readFileSync(DOC_PATH, "utf8");
    const fromConstant = JSON.stringify(DISTRICTS_SOURCE_DECISION, null, 1) + "\n";
    expect(committed).toBe(fromConstant);
  });

  it("the validator passes the committed record and fails every seeded mutation", () => {
    const report = validateDistrictsDecision(DISTRICTS_SOURCE_DECISION);
    expect(report.pass).toBe(true);
    expect(report.issues).toEqual([]);

    // mutation 1: a candidate loses its licence status
    const m1 = cloneDecision();
    m1.candidates[0]!.licenceStatus = "  ";
    expect(validateDistrictsDecision(m1).pass).toBe(false);
    expect(validateDistrictsDecision(m1).issues.some((i) => i.check === "licence-status")).toBe(true);

    // mutation 2: the chosen fallback is demoted — no fallback remains
    const m2 = cloneDecision();
    const fb2 = m2.candidates.find((c) => c.verdict === "chosen-fallback")!;
    fb2.verdict = "not-taken";
    const r2 = validateDistrictsDecision(m2);
    expect(r2.pass).toBe(false);
    expect(r2.fallbackCount).toBe(0);

    // mutation 3: a second chosen fallback appears
    const m3 = cloneDecision();
    m3.candidates[0]!.verdict = "chosen-fallback";
    const r3 = validateDistrictsDecision(m3);
    expect(r3.pass).toBe(false);
    expect(r3.fallbackCount).toBe(2);

    // mutation 4: the baseline goes non-procedural
    const m4 = cloneDecision();
    m4.baseline.mode = "external-dataset" as DistrictsSourceDecision["baseline"]["mode"];
    expect(validateDistrictsDecision(m4).issues.some((i) => i.check === "baseline-mode")).toBe(true);

    // mutation 5: every external candidate collapses onto one source class
    const m5 = cloneDecision();
    for (const c of m5.candidates) {
      if (c.sourceClass === "land-use" || c.sourceClass === "districts+land-use") c.sourceClass = "districts";
    }
    const r5 = validateDistrictsDecision(m5);
    expect(r5.pass).toBe(false);
    expect(r5.externalSourceClasses).toEqual(["districts"]);

    // mutation 6: the baseline reason empties
    const m6 = cloneDecision();
    m6.baseline.reasons = [""];
    expect(validateDistrictsDecision(m6).issues.some((i) => i.check === "baseline-reasons")).toBe(true);

    // guard: the record never decides the URB generation rules themselves
    const m7 = cloneDecision();
    (m7 as unknown as Record<string, unknown>).generationRules = { minDistricts: 3 };
    expect(validateDistrictsDecision(m7).issues.some((i) => i.check === "no-urb-rules")).toBe(true);
  });

  it("structural locks: 5 candidates, one procedural fallback owned by URB, 2+ external source classes, NE kept as the base layer", () => {
    const doc = DISTRICTS_SOURCE_DECISION;
    expect(doc.candidates.length).toBe(5);
    const ids = new Set(doc.candidates.map((c) => c.id));
    expect(ids.size).toBe(5);
    for (const c of doc.candidates) {
      expect(c.licenceStatus.trim().length).toBeGreaterThan(0);
      expect(c.reason.trim().length).toBeGreaterThan(0);
    }
    const fallbacks = doc.candidates.filter((c) => c.verdict === "chosen-fallback");
    expect(fallbacks.length).toBe(1);
    expect(fallbacks[0]!.sourceClass).toBe("procedural");
    expect(fallbacks[0]!.kind).toBe("procedural");
    const externalClasses = new Set(
      doc.candidates.filter((c) => c.kind === "data").map((c) => c.sourceClass),
    );
    expect(externalClasses.has("districts")).toBe(true);
    expect(externalClasses.has("land-use")).toBe(true);
    // the licence evaluation is recorded per candidate: two rejects, one
    // granularity refusal, one not-taken
    const verdicts = doc.candidates.map((c) => c.verdict).sort();
    expect(verdicts).toEqual(["chosen-fallback", "insufficient-granularity", "not-taken", "rejected-licence", "rejected-licence"]);
    // Natural Earth stays the committed base layer — its licence is fine,
    // its granularity is not
    const ne = doc.candidates.find((c) => c.id === "natural-earth-admin1")!;
    expect(ne.verdict).toBe("insufficient-granularity");
    expect(ne.licenceStatus.startsWith("ALLOWED")).toBe(true);
    expect(doc.baseline.mode).toBe("procedural");
    expect(doc.baseline.owner).toBe("URB");
    expect(doc.baseline.reasons.length).toBeGreaterThan(0);
    expect(doc.baseline.baseLayers.length).toBeGreaterThanOrEqual(4);
  });

  it("manifest-pinned: the root manifest entry's sha256 + bytes match the file on disk", () => {
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as {
      outputs: Record<string, { sha256: string; bytes: number; candidates?: number }>;
    };
    const pin = manifest.outputs["districts-source-decision.json"];
    expect(pin).toBeDefined();
    if (pin === undefined) return;
    const blob = readFileSync(DOC_PATH);
    const digest = createHash("sha256").update(blob).digest("hex");
    expect(pin.sha256).toBe(digest);
    expect(pin.bytes).toBe(blob.byteLength);
    expect(pin.candidates).toBe(5);
  });
});
