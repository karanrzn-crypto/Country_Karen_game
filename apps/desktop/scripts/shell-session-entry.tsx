/**
 * apps/desktop/scripts/shell-session-entry.tsx — the browser side of the
 * WBS-038039 shell session (bundled by the driver with esbuild and served
 * to a headless Chromium page).
 *
 * WHAT RUNS HERE: the REAL production shell of the UI package — the
 * packages/ui/src/shell/Shell.tsx React component over the PURE layout
 * model (computeShellLayout) with the REAL loaded English catalogue
 * (loadCatalog(EN_CATALOG)) and real React 19 rendering. No fakes, no
 * shims: this page is the assembled top-level shell itself, with empty
 * content slots (screen content and domain panels are outside the
 * WBS-038039 boundary).
 *
 * THE PAGE'S PART OF THE SCRIPTED SESSION. The driver loads this page at
 * each required window size (?w=1280&h=720, then ?w=1920&h=1080) and
 * polls the state window:
 *   ready              — the first render committed (or bootError)
 *   measure()          — the region boxes READ BACK from the live DOM
 *                        (getBoundingClientRect per region, pairwise
 *                        overlap areas, the map area share) SIDE BY SIDE
 *                        with the pure model's boxes for the same inputs
 *                        (the DOM must equal the model — that is the
 *                        CSS-logical-properties lock), plus the rendered
 *                        label census (every region's first label from
 *                        the catalogue);
 *   toggleLeft/Right() — the REAL collapse controls' handlers (React
 *                        state updates; the driver measures the
 *                        collapsed layout after them);
 *   setDirection(dir)  — flip documentElement.dir for the RTL mirroring
 *                        row: the docks swap inline positions, the map
 *                        box is IDENTICAL (direction-independent).
 */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Shell } from "../../../packages/ui/src/shell/Shell.tsx";
import { computeShellLayout } from "../../../packages/ui/src/shell/layout.ts";
import { EN_CATALOG, loadCatalog } from "../../../packages/ui/src/i18n/catalog.ts";
import type { DockState, ShellRegionId } from "../../../packages/ui/src/shell/layout.ts";

// ------------------------------------------------------------ the page state

interface MeasureRegion {
  id: ShellRegionId;
  dom: { left: number; top: number; width: number; height: number };
  model: { inlineStart: number; blockStart: number; inlineSize: number; blockSize: number };
  equalsModel: boolean;
  label: string;
}

interface MeasureRow {
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  leftDock: DockState;
  rightDock: DockState;
  regions: MeasureRegion[];
  regionCount: number;
  overlappingPairs: number;
  mapAreaShare: number;
  error: string | null;
}

function Session() {
  const params = new URLSearchParams(location.search);
  const width = Number.parseInt(params.get("w") ?? "1280", 10);
  const height = Number.parseInt(params.get("h") ?? "720", 10);
  const [leftDock, setLeftDock] = useState<DockState>("expanded");
  const [rightDock, setRightDock] = useState<DockState>("expanded");
  const catalog = loadCatalog(EN_CATALOG);

  const measure = (): MeasureRow => {
    try {
      const model = computeShellLayout({ width, height, leftDock, rightDock });
      const regions: MeasureRegion[] = [];
      for (const id of Object.keys(model.boxes) as ShellRegionId[]) {
        const el = document.getElementById(`uix-shell-region-${id}`);
        if (el === null) {
          return { width, height, direction: document.documentElement.dir === "rtl" ? "ltr" : "ltr", leftDock, rightDock, regions: [], regionCount: 0, overlappingPairs: -1, mapAreaShare: -1, error: `region ${id} missing from the DOM` };
        }
        const rect = el.getBoundingClientRect();
        const box = model.boxes[id];
        const equals = rect.left === box.inlineStart && rect.top === box.blockStart && rect.width === box.inlineSize && rect.height === box.blockSize;
        regions.push({
          id,
          dom: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          model: { inlineStart: box.inlineStart, blockStart: box.blockStart, inlineSize: box.inlineSize, blockSize: box.blockSize },
          equalsModel: equals,
          label: (el.textContent ?? "").trim().slice(0, 60),
        });
      }
      // pairwise overlaps over the DOM rects (positive-area intersections)
      let overlappingPairs = 0;
      for (let i = 0; i < regions.length; i++) {
        for (let j = i + 1; j < regions.length; j++) {
          const a = (regions[i] as MeasureRegion).dom;
          const b = (regions[j] as MeasureRegion).dom;
          if (a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height) {
            overlappingPairs++;
          }
        }
      }
      const map = regions.find((r) => r.id === "map");
      const mapAreaShare = map ? (map.dom.width * map.dom.height) / (width * height) : -1;
      return {
        width,
        height,
        direction: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
        leftDock,
        rightDock,
        regions,
        regionCount: regions.length,
        overlappingPairs,
        mapAreaShare,
        error: null,
      };
    } catch (err) {
      return { width, height, direction: "ltr", leftDock, rightDock, regions: [], regionCount: 0, overlappingPairs: -1, mapAreaShare: -1, error: String((err as Error)?.message ?? err) };
    }
  };

  // expose the state window (never a bare `window` identifier in strings)
  (globalThis as Record<string, unknown>)["__shellSession"] = {
    ready: true,
    bootError: null as string | null,
    measure,
    toggleLeft: () => setLeftDock((s) => (s === "expanded" ? "collapsed" : "expanded")),
    toggleRight: () => setRightDock((s) => (s === "expanded" ? "collapsed" : "expanded")),
    setDirection: (dir: string) => {
      document.documentElement.dir = dir;
    },
    catalogSize: Object.keys(EN_CATALOG).length,
  };

  return (
    <Shell
      width={width}
      height={height}
      leftDock={leftDock}
      rightDock={rightDock}
      onToggleLeftDock={() => setLeftDock((s) => (s === "expanded" ? "collapsed" : "expanded"))}
      onToggleRightDock={() => setRightDock((s) => (s === "expanded" ? "collapsed" : "expanded"))}
      catalog={catalog}
    />
  );
}

const rootEl = document.getElementById("root");
if (rootEl === null) {
  (globalThis as Record<string, unknown>)["__shellSession"] = {
    ready: false,
    bootError: "the host page has no #root element",
  };
} else {
  createRoot(rootEl).render(
    <StrictMode>
      <Session />
    </StrictMode>,
  );
}
