/**
 * packages/ui/tests/shell-layout.test.ts — the pure region-geometry half of
 * TC-0456 (WBS-038039): the 5-region layout model. The rendered-DOM half
 * (the browser session at 1280x720 and 1920x1080 with screenshots) is the
 * shell-session lock suite; this file locks the model the DOM is measured
 * against.
 */
import { describe, expect, it } from "vitest";
import {
  DOCK_COLLAPSED_WIDTH_PX,
  DOCK_DEFAULT_WIDTH_PX,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  SHELL_REGION_IDS,
  ShellLayoutRefusal,
  TIME_BAR_HEIGHT_PX,
  TOP_BAR_HEIGHT_PX,
  computeShellLayout,
} from "../src/shell/layout.ts";

describe("TC-0456 (model half) the 5-region shell layout (WBS-038039)", () => {
  it("computes exactly 5 regions at 1280x720 with 0 overlapping pairs", () => {
    const layout = computeShellLayout({ width: 1280, height: 720, leftDock: "expanded", rightDock: "expanded" });
    expect(Object.keys(layout.boxes).sort()).toEqual([...SHELL_REGION_IDS].sort());
    expect(layout.overlappingPairs).toBe(0);
  });

  it("computes exactly 5 regions at 1920x1080 with 0 overlapping pairs", () => {
    const layout = computeShellLayout({ width: 1920, height: 1080, leftDock: "expanded", rightDock: "expanded" });
    expect(Object.keys(layout.boxes)).toHaveLength(5);
    expect(layout.overlappingPairs).toBe(0);
  });

  it("the exact 1280x720 boxes (the model the DOM must equal)", () => {
    const layout = computeShellLayout({ width: 1280, height: 720, leftDock: "expanded", rightDock: "expanded" });
    expect(layout.boxes["top-bar"]).toEqual({ id: "top-bar", inlineStart: 0, blockStart: 0, inlineSize: 1280, blockSize: 48 });
    expect(layout.boxes["left-dock"]).toEqual({
      id: "left-dock",
      inlineStart: 0,
      blockStart: 48,
      inlineSize: DOCK_DEFAULT_WIDTH_PX,
      blockSize: 632,
    });
    expect(layout.boxes["map"]).toEqual({
      id: "map",
      inlineStart: DOCK_DEFAULT_WIDTH_PX,
      blockStart: 48,
      inlineSize: 1040,
      blockSize: 632,
    });
    expect(layout.boxes["right-dock"]).toEqual({
      id: "right-dock",
      inlineStart: 1160,
      blockStart: 48,
      inlineSize: DOCK_DEFAULT_WIDTH_PX,
      blockSize: 632,
    });
    expect(layout.boxes["time-bar"]).toEqual({ id: "time-bar", inlineStart: 0, blockStart: 680, inlineSize: 1280, blockSize: 40 });
  });

  it("the exact 1920x1080 boxes", () => {
    const layout = computeShellLayout({ width: 1920, height: 1080, leftDock: "expanded", rightDock: "expanded" });
    expect(layout.boxes["map"]).toEqual({ id: "map", inlineStart: 120, blockStart: 48, inlineSize: 1680, blockSize: 992 });
    expect(layout.boxes["time-bar"].blockStart).toBe(1040);
    expect(layout.boxes["right-dock"].inlineStart).toBe(1800);
  });

  it("the map region holds at least 70% of the window area in the default layout at BOTH sizes", () => {
    const small = computeShellLayout({ width: 1280, height: 720, leftDock: "expanded", rightDock: "expanded" });
    const large = computeShellLayout({ width: 1920, height: 1080, leftDock: "expanded", rightDock: "expanded" });
    expect(small.mapAreaShare).toBeGreaterThanOrEqual(0.7);
    expect(large.mapAreaShare).toBeGreaterThanOrEqual(0.7);
    // the documented arithmetic: 1040*632/921600 and 1680*992/2073600
    expect(small.mapAreaShare).toBeCloseTo(1040 * 632 / (1280 * 720), 12);
    expect(large.mapAreaShare).toBeCloseTo(1680 * 992 / (1920 * 1080), 12);
  });

  it("collapsing a dock shrinks it to the 44px rail and grows the map share", () => {
    const bothCollapsed = computeShellLayout({ width: 1280, height: 720, leftDock: "collapsed", rightDock: "collapsed" });
    expect(bothCollapsed.boxes["left-dock"].inlineSize).toBe(DOCK_COLLAPSED_WIDTH_PX);
    expect(bothCollapsed.boxes["right-dock"].inlineSize).toBe(DOCK_COLLAPSED_WIDTH_PX);
    expect(bothCollapsed.boxes["map"].inlineSize).toBe(1280 - 2 * DOCK_COLLAPSED_WIDTH_PX);
    expect(bothCollapsed.mapAreaShare).toBeGreaterThan(
      computeShellLayout({ width: 1280, height: 720, leftDock: "expanded", rightDock: "expanded" }).mapAreaShare,
    );
    expect(bothCollapsed.overlappingPairs).toBe(0);
    const oneCollapsed = computeShellLayout({ width: 1920, height: 1080, leftDock: "collapsed", rightDock: "expanded" });
    expect(oneCollapsed.boxes["map"].inlineStart).toBe(DOCK_COLLAPSED_WIDTH_PX);
    expect(oneCollapsed.boxes["right-dock"].inlineStart).toBe(1920 - DOCK_DEFAULT_WIDTH_PX);
    expect(oneCollapsed.overlappingPairs).toBe(0);
  });

  it("every layout is a full partition: the regions cover the window exactly (sum of areas, no overlap)", () => {
    for (const spec of [
      { width: 1280, height: 720, leftDock: "expanded", rightDock: "expanded" },
      { width: 1920, height: 1080, leftDock: "expanded", rightDock: "expanded" },
      { width: 1920, height: 1080, leftDock: "collapsed", rightDock: "expanded" },
      { width: 2560, height: 1440, leftDock: "collapsed", rightDock: "collapsed" },
    ] as const) {
      const layout = computeShellLayout(spec);
      let area = 0;
      for (const id of SHELL_REGION_IDS) {
        const box = layout.boxes[id];
        area += box.inlineSize * box.blockSize;
      }
      expect(area).toBe(spec.width * spec.height);
      expect(layout.overlappingPairs).toBe(0);
    }
  });

  it("a window below the 1280x720 minimum is the typed UIX-SHELL-WINDOW refusal", () => {
    expect(() =>
      computeShellLayout({ width: 1279, height: 720, leftDock: "expanded", rightDock: "expanded" }),
    ).toThrowError(expect.objectContaining({ code: "UIX-SHELL-WINDOW" }));
    expect(() =>
      computeShellLayout({ width: 1280, height: 719, leftDock: "expanded", rightDock: "expanded" }),
    ).toThrowError(expect.objectContaining({ code: "UIX-SHELL-WINDOW" }));
    expect(() =>
      computeShellLayout({ width: 1024, height: 640, leftDock: "expanded", rightDock: "expanded" }),
    ).toThrow(ShellLayoutRefusal);
  });

  it("an unknown dock state is the typed UIX-SHELL-STATE refusal", () => {
    expect(() =>
      computeShellLayout({ width: 1280, height: 720, leftDock: "mystery" as never, rightDock: "expanded" }),
    ).toThrowError(expect.objectContaining({ code: "UIX-SHELL-STATE" }));
  });

  it("the tuning constants match the documented layout contract", () => {
    expect(MIN_WINDOW_WIDTH).toBe(1280);
    expect(MIN_WINDOW_HEIGHT).toBe(720);
    expect(TOP_BAR_HEIGHT_PX).toBe(48);
    expect(TIME_BAR_HEIGHT_PX).toBe(40);
    expect(DOCK_DEFAULT_WIDTH_PX).toBe(120);
    expect(DOCK_COLLAPSED_WIDTH_PX).toBe(44);
  });
});
