/**
 * @tst-id TC-0450
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,SS
 * @tst-requirement WBS-008060
 * @tst-wbs WBS-008060
 * @tst-owner GEO
 * @tst-status active
 *
 * The repo-suite lock of the WBS-008060 zoom-identity sweep: the E2E
 * driver (packages/render-map/tests/zoom-identity.e2e.ts — Playwright +
 * the real MapLibre map over SwiftShader) produces the committed evidence
 * artifact packages/render-map/tests/artifacts/zoom-identity/session.json
 * plus the 80-PNG screenshot set in shots/; this suite locks the
 * ACCEPTANCE NUMBERS against the committed files, independently of the
 * driver's own verdict:
 *
 *  - the artifact is the committed 5-field PRF report with the frozen
 *    scenario seed and the environment honesty fields;
 *  - identity 20 of 20: every province's four scenes all picked the SAME
 *    stable id (kind province, id === expectedId) — the acceptance row 1;
 *  - the screenshot set: exactly 80 rows / 80 files / 80 unique scene ids,
 *    4 files per province, every PNG present with a valid PNG header and
 *    IHDR dimensions of 800x500, and the recorded sha256 of every file
 *    recomputed and matched — the acceptance row 2;
 *  - 0 zoom levels without a rendered outline: every scene's outline check
 *    passed with >= 3 sampled anchors — the acceptance row 3;
 *  - the tier at every scene is the tier of its zoom class, and the
 *    controller actually switched tiers through the sweep;
 *  - the per-scene tier vertex counts agree with the COMMITTED tier
 *    artifacts (data/geo/tiers/<tier>.geojson.br, order-paired with the
 *    source provinces): the in-page re-derivation the page measured with
 *    is the committed geometry;
 *  - the artifact's own verdict row set carries the five named checks,
 *    all pass, and the overall verdict is PASS.
 *
 * This suite does NOT re-run the browser sweep (that is the E2E driver's
 * job, on demand); it locks what was measured and committed, so any drift
 * of the artifact from the acceptance numbers fails the repo fast-test
 * stage.
 */
import { describe, expect, it } from "vitest";
import { brotliDecompressSync } from "node:zlib";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "..", "..", "..");
const ARTIFACT_DIR = join(HERE, "artifacts", "zoom-identity");
const SESSION_PATH = join(ARTIFACT_DIR, "session.json");
const SHOTS_DIR = join(ARTIFACT_DIR, "shots");

interface SceneRow {
  sceneId: string;
  provinceNeId: number;
  expectedId: string;
  provinceName: string;
  admin: string;
  zoomClass: number;
  tierName: string;
  pick: { query: { x: number; y: number }; result: { kind: string; id?: string }; onScreen: boolean; identical: boolean };
  outline: { anchorsTotal: number; anchorsSampled: number; skippedOverlay: number; skippedOffscreen: number; anchorsHit: number; pixelsMatched: number; pass: boolean };
  tierVertexCount: number;
  controllerSwitched: boolean;
  screenshot: { file: string; bytes: number; sha256: string };
}

interface SessionArtifact {
  benchmarkId: string;
  seed: { hex: string; scenarioId: string };
  environment: { hardwareClass: string; platform: string; gpuDriver: string; buildId: string };
  runStatistics: {
    provinces: number;
    boot: { provinces: number; tierFeatureCounts: Record<string, number> } | null;
    sample: { seedHex: string; candidates: number; provinces: Array<{ neId: number; id: string; name: string; admin: string; poleDistanceKm: number }> };
    scenes: SceneRow[];
    controllerEvents: number;
  };
  verdict: { overall: string; checks: Array<{ name: string; result: string; measured: string; note: string }> };
}

const SESSION_EXISTS = existsSync(SESSION_PATH);
const session: SessionArtifact | null = SESSION_EXISTS
  ? JSON.parse(readFileSync(SESSION_PATH, "utf8")) as SessionArtifact
  : null;
const scenes: SceneRow[] = session?.runStatistics.scenes ?? [];
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** PNG IHDR width/height big-endian at byte offsets 16..23. */
function pngDimensions(bytes: Buffer): { width: number; height: number } {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** The committed tier artifacts, order-paired with the source provinces. */
function committedTierVertexCounts(tier: string): Map<number, number> | null {
  const path = join(REPO_ROOT, "data", "geo", "tiers", `${tier}.geojson.br`);
  if (!existsSync(path)) return null;
  const doc = JSON.parse(brotliDecompressSync(readFileSync(path)).toString("utf8")) as {
    features: Array<{ properties: { name?: string }; geometry: { type: string; coordinates: unknown } | null }>;
  };
  const provinces = JSON.parse(readFileSync(join(REPO_ROOT, "data", "geo", "provinces.geojson"), "utf8")) as {
    features: Array<{ properties: { neId: number; name: string } }>;
  };
  const out = new Map<number, number>();
  for (let i = 0; i < doc.features.length && i < provinces.features.length; i++) {
    const geometry = doc.features[i]!.geometry;
    let count = 0;
    if (geometry !== null) {
      const rings = geometry.type === "Polygon"
        ? (geometry.coordinates as number[][][])
        : (geometry.coordinates as number[][][][]).flat();
      for (const ring of rings) count += ring.length;
    }
    out.set(provinces.features[i]!.properties.neId, count);
  }
  return out;
}

describe("TC-0450 zoom identity sweep lock (WBS-008060)", () => {
  it("the committed evidence artifact exists as the 5-field report with the frozen scenario seed", () => {
    expect(SESSION_EXISTS).toBe(true);
    expect(session).not.toBeNull();
    expect(session!.benchmarkId).toBe("GEO-ZOOM-IDENTITY-E2E-v1");
    expect(session!.seed.hex).toBe("0x5f3759df");
    expect(session!.seed.scenarioId).toContain("GEO-ZOOM-IDENTITY-E2E-v1");
    expect(session!.environment.platform).toContain("Chromium headless");
    expect(session!.environment.gpuDriver.length).toBeGreaterThan(0);
    expect(session!.environment.hardwareClass).toContain("sandbox-headless");
  });

  it("identity 20 of 20: the fixed-pole pick returned the same stable province id at all 4 zoom classes", () => {
    expect(session!.runStatistics.provinces).toBe(20);
    expect(scenes.length).toBe(80);
    const byProvince = new Map<number, SceneRow[]>();
    for (const scene of scenes) {
      const list = byProvince.get(scene.provinceNeId) ?? [];
      list.push(scene);
      byProvince.set(scene.provinceNeId, list);
    }
    expect(byProvince.size).toBe(20);
    let provincesWithFourIdenticalPicks = 0;
    for (const rows of byProvince.values()) {
      expect(rows.map((r) => r.zoomClass).sort()).toEqual([1, 2, 3, 4]);
      const allSame = rows.length === 4
        && rows.every(
          (r) => r.pick.result.kind === "province" && r.pick.result.id === r.expectedId && r.pick.identical,
        );
      if (allSame) provincesWithFourIdenticalPicks += 1;
    }
    expect(provincesWithFourIdenticalPicks).toBe(20);
  });

  it("the screenshot set: 80 files, 4 per province, valid 800x500 PNGs, recorded sha256 all recomputed and matched", () => {
    expect(new Set(scenes.map((s) => s.sceneId)).size).toBe(80);
    expect(new Set(scenes.map((s) => s.provinceNeId)).size).toBe(20);
    const onDisk = readdirSync(SHOTS_DIR).filter((f) => f.endsWith(".png"));
    expect(onDisk.length).toBe(80);
    const byProvince = new Map<number, number>();
    for (const scene of scenes) {
      expect(scene.screenshot.file).toBe(`${scene.sceneId}.png`);
      const bytes = readFileSync(join(SHOTS_DIR, scene.screenshot.file));
      expect(bytes.length).toBe(scene.screenshot.bytes);
      expect(bytes.length).toBeGreaterThan(1000);
      expect(bytes.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);
      expect(pngDimensions(bytes)).toEqual({ width: 800, height: 500 });
      const hash = createHash("sha256").update(bytes).digest("hex");
      expect(hash).toBe(scene.screenshot.sha256);
      byProvince.set(scene.provinceNeId, (byProvince.get(scene.provinceNeId) ?? 0) + 1);
    }
    for (const count of byProvince.values()) expect(count).toBe(4);
    // every scene id names its province, class and the frozen seed
    for (const scene of scenes) {
      expect(scene.sceneId).toBe(`zi-${String(scene.provinceNeId)}-c${String(scene.zoomClass)}-5f3759df`);
    }
  });

  it("0 zoom levels without a rendered outline: every scene's outline check passed with at least 3 sampled anchors", () => {
    for (const scene of scenes) {
      expect(scene.outline.pass, scene.sceneId).toBe(true);
      expect(scene.outline.anchorsSampled, scene.sceneId).toBeGreaterThanOrEqual(3);
      // the pass rule: >= 85% of the sampled anchors hit (a 1px
      // anti-aliased outline under a software renderer legitimately grazes
      // some sample windows — the rule is documented in the artifact)
      expect(scene.outline.anchorsHit, scene.sceneId)
        .toBeGreaterThanOrEqual(Math.max(3, Math.ceil(0.85 * scene.outline.anchorsSampled)));
      expect(scene.outline.pixelsMatched, scene.sceneId).toBeGreaterThan(0);
    }
  });

  it("the active tier at every scene is the tier of the camera's zoom class, and the controller switched through the sweep", () => {
    const tierOfClass: Record<number, string> = { 1: "world", 2: "regional", 3: "province", 4: "city" };
    for (const scene of scenes) {
      expect(scene.tierName, scene.sceneId).toBe(tierOfClass[scene.zoomClass]);
    }
    // the class-major sweep switches tiers exactly at the class boundaries:
    // world->regional->province->city = 3 applied switches over the 80 scenes
    const switches = scenes.filter((s) => s.controllerSwitched);
    expect(switches.length).toBe(3);
    expect(switches.map((s) => s.tierName)).toEqual(["regional", "province", "city"]);
    expect(session!.runStatistics.controllerEvents).toBe(3);
  });

  it("the per-scene tier vertex counts agree with the committed tier artifacts (order-paired with the source provinces)", () => {
    const committed: Record<string, Map<number, number> | null> = {
      world: committedTierVertexCounts("world"),
      regional: committedTierVertexCounts("regional"),
      province: committedTierVertexCounts("province"),
      city: committedTierVertexCounts("city"),
    };
    for (const tier of Object.keys(committed)) {
      expect(committed[tier], `committed tier ${tier} readable`).not.toBeNull();
    }
    for (const scene of scenes) {
      const expected = committed[scene.tierName]!.get(scene.provinceNeId);
      expect(scene.tierVertexCount, `${scene.sceneId} vs committed ${scene.tierName} tier`).toBe(expected);
    }
  });

  it("the artifact's own verdict: the five named acceptance checks all pass and the overall verdict is PASS", () => {
    const names = session!.verdict.checks.map((c) => c.name).sort();
    expect(names).toEqual([
      "engine-clean",
      "identity-20-of-20",
      "outline-every-level",
      "screenshot-set-4-each",
      "tier-per-class",
    ].sort());
    for (const row of session!.verdict.checks) {
      expect(row.result, `${row.name}: ${row.note}`).toBe("pass");
    }
    expect(session!.verdict.overall).toBe("PASS");
  });
});
