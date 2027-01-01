/**
 * packages/ui/tests/shell-session-lock.test.ts — TC-0456 (session half):
 * the committed WBS-038039 shell-session artifact lock. This suite does
 * NOT re-run the browser session (that is the E2E driver's job, on
 * demand); it locks what was measured and committed, so any drift of the
 * artifact from the acceptance numbers fails the repo fast-test stage:
 *
 *   - the artifact is the committed report with the scenario identity and
 *     the honest environment fields;
 *   - the 5-region census at BOTH required sizes with 0 overlapping pairs;
 *   - the map dominance: >= 70% of the window area in the default layout;
 *   - every region's DOM box equals the PURE MODEL's box, recomputed HERE
 *     through computeShellLayout (the model is the source of truth — the
 *     artifact's numbers must match it exactly);
 *   - the screenshot set: 2 PNGs, magic + IHDR dimensions equal to the
 *     viewport size, the recorded sha256 of each recomputed and matched;
 *   - the extras: the collapse row (0 overlaps, the share only grows) and
 *     the RTL mirroring row (docks swap edges, the map box identical);
 *   - the artifact's own check rows all pass and the verdict is PASS.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeShellLayout, DOCK_COLLAPSED_WIDTH_PX } from "../src/shell/layout.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ARTIFACT_DIR = join(HERE, "artifacts", "shell-session");
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface ArtifactRegion {
  id: string;
  dom: { left: number; top: number; width: number; height: number };
  model: { inlineStart: number; blockStart: number; inlineSize: number; blockSize: number };
  equalsModel: boolean;
  label: string;
}
interface ArtifactRow {
  width: number;
  height: number;
  direction: string;
  leftDock: string;
  rightDock: string;
  regions: ArtifactRegion[];
  regionCount: number;
  overlappingPairs: number;
  mapAreaShare: number;
  error: string | null;
}
interface Artifact {
  scenario: string;
  environment: Record<string, string>;
  sizes: Array<{ width: number; height: number; measure: ArtifactRow; screenshot: { file: string; bytes: number; sha256: string } }>;
  extras: { collapsed: ArtifactRow; rtl: ArtifactRow };
  checks: Array<{ name: string; result: string; measured: string; note: string }>;
  verdict: string;
}

function loadArtifact(): Artifact {
  const path = join(ARTIFACT_DIR, "session.json");
  expect(existsSync(path), "the committed session.json must exist").toBe(true);
  return JSON.parse(readFileSync(path, "utf8")) as Artifact;
}

/** The IHDR dimensions of a PNG buffer (bytes 16..24 of the header). */
function pngDimensions(bytes: Buffer): { width: number; height: number } {
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

describe("TC-0456 (session half) the shell session artifact lock (WBS-038039)", () => {
  const artifact = loadArtifact();

  it("case 1 — the artifact is the committed shell-session report with the scenario identity and environment honesty", () => {
    expect(artifact.scenario).toContain("UIX-SHELL-SESSION");
    expect(artifact.scenario).toContain("React 19");
    expect(artifact.environment["engine"]).toContain("HeadlessChrome");
    expect(artifact.environment["hardwareClass"]).toContain("sandbox-headless");
    expect(artifact.verdict).toBe("PASS");
    expect(artifact.checks.length).toBe(8);
    expect(artifact.checks.every((c) => c.result === "pass")).toBe(true);
  });

  it("case 2 — the size census: BOTH required sizes, EXACTLY 5 regions each, 0 overlapping pairs", () => {
    expect(artifact.sizes).toHaveLength(2);
    const bySize = new Set(artifact.sizes.map((s) => `${String(s.width)}x${String(s.height)}`));
    expect(bySize.has("1280x720")).toBe(true);
    expect(bySize.has("1920x1080")).toBe(true);
    for (const size of artifact.sizes) {
      expect(size.measure.regionCount).toBe(5);
      expect(size.measure.overlappingPairs).toBe(0);
      expect(size.measure.direction).toBe("ltr");
      expect(size.measure.leftDock).toBe("expanded");
      expect(size.measure.rightDock).toBe("expanded");
      expect(size.measure.error).toBeNull();
      const ids = size.measure.regions.map((r) => r.id).sort();
      expect(ids).toEqual(["left-dock", "map", "right-dock", "time-bar", "top-bar"]);
    }
  });

  it("case 3 — the map dominance: >= 70% of the window area in the default layout at BOTH sizes", () => {
    for (const size of artifact.sizes) {
      expect(size.measure.mapAreaShare).toBeGreaterThanOrEqual(0.7);
    }
    // the documented arithmetic (1040*632/921600 and 1680*992/2073600)
    const shares = artifact.sizes.map((s) => s.measure.mapAreaShare);
    expect(shares[0]).toBeCloseTo(1040 * 632 / (1280 * 720), 9);
    expect(shares[1]).toBeCloseTo(1680 * 992 / (1920 * 1080), 9);
  });

  it("case 4 — the DOM boxes equal the PURE MODEL recomputed here (the model is the truth, not the artifact)", () => {
    for (const size of artifact.sizes) {
      const model = computeShellLayout({
        width: size.width,
        height: size.height,
        leftDock: "expanded",
        rightDock: "expanded",
      });
      for (const region of size.measure.regions) {
        const box = model.boxes[region.id as keyof typeof model.boxes];
        expect(box, `region ${region.id} in the model`).toBeDefined();
        expect(region.dom.left).toBe(box.inlineStart);
        expect(region.dom.top).toBe(box.blockStart);
        expect(region.dom.width).toBe(box.inlineSize);
        expect(region.dom.height).toBe(box.blockSize);
        expect(region.equalsModel).toBe(true);
      }
    }
  });

  it("case 5 — the screenshot set: 2 PNGs, IHDR equal to the viewport, sha256 recomputed and matched", () => {
    for (const size of artifact.sizes) {
      const shotPath = join(ARTIFACT_DIR, "shots", size.screenshot.file);
      expect(existsSync(shotPath), `${size.screenshot.file} must be committed`).toBe(true);
      const png = readFileSync(shotPath);
      expect(png.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);
      const dims = pngDimensions(png);
      expect(dims.width).toBe(size.width);
      expect(dims.height).toBe(size.height);
      expect(png.length).toBe(size.screenshot.bytes);
      expect(createHash("sha256").update(png).digest("hex")).toBe(size.screenshot.sha256);
      // non-blank render: a shell screenshot has real structure
      expect(png.length).toBeGreaterThan(4000);
    }
    expect(new Set(artifact.sizes.map((s) => s.screenshot.file)).size).toBe(2);
  });

  it("case 6 — the collapse row: the real control path shrinks the dock to its rail with 0 overlaps and a larger map share", () => {
    const collapsed = artifact.extras.collapsed;
    expect(collapsed.leftDock).toBe("collapsed");
    expect(collapsed.overlappingPairs).toBe(0);
    expect(collapsed.regionCount).toBe(5);
    const collapsedDock = collapsed.regions.find((r) => r.id === "left-dock");
    expect(collapsedDock?.dom.width).toBe(DOCK_COLLAPSED_WIDTH_PX);
    const defaultShare = artifact.sizes.find((s) => s.width === 1280)?.measure.mapAreaShare;
    expect(collapsed.mapAreaShare).toBeGreaterThan(defaultShare ?? 1);
  });

  it("case 7 — the RTL row: the docks mirror to the opposite edges and the map box is direction-independent", () => {
    const rtl = artifact.extras.rtl;
    expect(rtl.direction).toBe("rtl");
    expect(rtl.overlappingPairs).toBe(0);
    const left = rtl.regions.find((r) => r.id === "left-dock");
    const right = rtl.regions.find((r) => r.id === "right-dock");
    const map = rtl.regions.find((r) => r.id === "map");
    const ltrMap = artifact.sizes.find((s) => s.width === 1280)?.measure.regions.find((r) => r.id === "map");
    expect(left).toBeDefined();
    expect(right).toBeDefined();
    expect(map).toBeDefined();
    expect(ltrMap).toBeDefined();
    if (left === undefined || right === undefined || map === undefined || ltrMap === undefined) {
      throw new Error("rtl row regions incomplete");
    }
    expect(left.dom.left + left.dom.width).toBe(1280);
    expect(right.dom.left).toBe(0);
    expect(map.dom.left).toBe(ltrMap.dom.left);
    expect(map.dom.width).toBe(ltrMap.dom.width);
    expect(map.dom.height).toBe(ltrMap.dom.height);
  });

  it("case 8 — the labels come from the catalogue (every region renders its own label text)", () => {
    const ltr = artifact.sizes.find((s) => s.width === 1280)?.measure;
    expect(ltr).toBeDefined();
    const textByRegion = new Map((ltr as ArtifactRow).regions.map((r) => [r.id, r.label]));
    // the expected catalogue strings per region (the shell renders the
    // labels of its five regions — textContent concatenates the spans)
    const expectedByRegion: Record<string, string[]> = {
      "top-bar": ["Search", "Screens", "Notifications", "Player country"],
      "left-dock": ["Screens"],
      map: ["Map"],
      "right-dock": ["Panels"],
      "time-bar": ["Date", "Pause", "Speed", "Active events", "Upcoming events"],
    };
    for (const [regionId, expected] of Object.entries(expectedByRegion)) {
      const text = textByRegion.get(regionId) ?? "";
      for (const label of expected) {
        expect(text.includes(label), `region ${regionId} must render "${label}" from the catalogue`).toBe(true);
      }
    }
  });
});
