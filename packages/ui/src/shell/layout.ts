/**
 * packages/ui/src/shell/layout.ts — the pure region-geometry model of the
 * top-level shell (WBS-038039, UIX#Layout, P27.01, DEC-009, AUTO-047):
 * the main window has EXACTLY 5 top-level regions —
 *
 *   1. map canvas   — the central, dominant region (interactive 2D map);
 *   2. top bar      — global search, the screen-group menu, notifications,
 *                     the player country (always visible);
 *   3. time bar     — the date, pause/speed controls, active/upcoming
 *                     events (always visible);
 *   4. left dock    — the screen-group navigation (collapsible);
 *   5. right dock   — the contextual panels of the current selection
 *                     (collapsible).
 *
 * THE ACCEPTANCE ARITHMETIC (documented, checked by the unit tests and by
 * the browser session on the REAL rendered DOM): the map region holds at
 * least 70% of the window area in the DEFAULT layout (proposed) at BOTH
 * required window sizes, with the two docks at their default expanded
 * width:
 *
 *   1280x720 (the minimum window): map = (1280 - 2*120) x (720 - 48 - 40)
 *            = 1040 x 632 = 657,280 px of 921,600 px  = 71.33%  >= 70%
 *   1920x1080:                       map = 1680 x 992 = 1,666,560 px of
 *            2,073,600 px           = 80.38%  >= 70%
 *
 * The default dock width (120 px — a slim rail the panels grow beyond via
 * the resize persistence of WBS-038040) is what keeps the dominance rule
 * honest at the minimum window; a collapsed dock shrinks to its 44 px
 * title rail and the map share only grows.
 *
 * RTL READINESS (UIX#I18n rule 1): the model speaks LOGICAL coordinates —
 * inline-start/inline-size, block-start/block-size — never physical
 * left/right. The component maps them onto the CSS logical properties
 * (inset-inline-start and friends), so a direction: rtl document mirrors
 * the whole shell without any layout change (the map and charts never
 * mirror — UIX#I18n rule 7 — and they do not, being a single central
 * region whose geometry is direction-independent).
 *
 * MINIMUM WINDOW: 1280x720 (proposed — UIX#Layout); anything smaller is a
 * typed refusal (ShellLayoutRefusal, UIX-SHELL-WINDOW): at the minimum
 * size no critical control may be hidden or clipped (the always-visible
 * coverage table), and the model refuses to compute a layout that would
 * violate that contract.
 */

/** The typed refusal (CS-09). */
export type ShellLayoutRefusalCode =
  | "UIX-SHELL-WINDOW" // below the minimum window
  | "UIX-SHELL-STATE"; // an unknown dock state

export class ShellLayoutRefusal extends Error {
  readonly code: ShellLayoutRefusalCode;
  constructor(code: ShellLayoutRefusalCode, message: string) {
    super(message);
    this.name = "ShellLayoutRefusal";
    this.code = code;
  }
}

/** The EXACTLY-5 top-level regions (UIX#Layout). */
export const SHELL_REGION_IDS = ["map", "top-bar", "time-bar", "left-dock", "right-dock"] as const;
export type ShellRegionId = (typeof SHELL_REGION_IDS)[number];

/** The dock collapse states. */
export const DOCK_STATES = ["expanded", "collapsed"] as const;
export type DockState = (typeof DOCK_STATES)[number];

// ------------------------------------------------- the frozen tuning values

/** The minimum window (UIX#Layout, proposed). */
export const MIN_WINDOW_WIDTH = 1280;
export const MIN_WINDOW_HEIGHT = 720;

/** Top bar height (px) — always visible. */
export const TOP_BAR_HEIGHT_PX = 48;

/** Time bar height (px) — always visible (compact in full-screen pages). */
export const TIME_BAR_HEIGHT_PX = 40;

/** The dock rail width when COLLAPSED to its title bar (px). */
export const DOCK_COLLAPSED_WIDTH_PX = 44;

/**
 * The dock width in the DEFAULT layout (px) — the slim default that keeps
 * the map >= 70% at the minimum window (see the module header arithmetic);
 * WBS-038040 adds the player-resizable + persisted width beyond it.
 */
export const DOCK_DEFAULT_WIDTH_PX = 120;

/** One region box in LOGICAL coordinates (px, direction-independent). */
export interface RegionBox {
  readonly id: ShellRegionId;
  /** Distance from the inline start edge (left in LTR, right in RTL). */
  readonly inlineStart: number;
  /** Distance from the block start edge (top in horizontal writing). */
  readonly blockStart: number;
  /** The inline-axis size (width in horizontal writing). */
  readonly inlineSize: number;
  /** The block-axis size (height in horizontal writing). */
  readonly blockSize: number;
}

/** The computed layout of all 5 regions + the acceptance numbers. */
export interface ShellLayout {
  readonly boxes: Readonly<Record<ShellRegionId, RegionBox>>;
  /** The map region's share of the window area, 0..1. */
  readonly mapAreaShare: number;
  /** The number of overlapping region pairs (the acceptance: 0). */
  readonly overlappingPairs: number;
  /** The window size the layout was computed for. */
  readonly width: number;
  readonly height: number;
}

function checkDockState(state: DockState, which: string): DockState {
  if (state !== "expanded" && state !== "collapsed") {
    throw new ShellLayoutRefusal(
      "UIX-SHELL-STATE",
      `${which} dock state must be "expanded" | "collapsed" (got ${String(state)})`,
    );
  }
  return state;
}

/** Do two boxes overlap with positive area? */
function boxesOverlap(a: RegionBox, b: RegionBox): boolean {
  return (
    a.inlineStart < b.inlineStart + b.inlineSize &&
    b.inlineStart < a.inlineStart + a.inlineSize &&
    a.blockStart < b.blockStart + b.blockSize &&
    b.blockStart < a.blockStart + a.blockSize
  );
}

/**
 * Compute the 5-region shell layout for a window size and the two dock
 * states. Pure: same inputs → the same boxes, ascending region order in
 * the record. Refuses windows below the 1280x720 minimum.
 */
export function computeShellLayout(input: {
  readonly width: number;
  readonly height: number;
  readonly leftDock: DockState;
  readonly rightDock: DockState;
}): ShellLayout {
  const { width, height } = input;
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < MIN_WINDOW_WIDTH ||
    height < MIN_WINDOW_HEIGHT
  ) {
    throw new ShellLayoutRefusal(
      "UIX-SHELL-WINDOW",
      `the window ${String(width)}x${String(height)} is below the minimum ${String(MIN_WINDOW_WIDTH)}x${String(MIN_WINDOW_HEIGHT)}`,
    );
  }
  const leftDock = checkDockState(input.leftDock, "left");
  const rightDock = checkDockState(input.rightDock, "right");

  const leftWidth = leftDock === "collapsed" ? DOCK_COLLAPSED_WIDTH_PX : DOCK_DEFAULT_WIDTH_PX;
  const rightWidth = rightDock === "collapsed" ? DOCK_COLLAPSED_WIDTH_PX : DOCK_DEFAULT_WIDTH_PX;
  const bodyHeight = height - TOP_BAR_HEIGHT_PX - TIME_BAR_HEIGHT_PX;
  const mapWidth = width - leftWidth - rightWidth;

  const boxes: Record<ShellRegionId, RegionBox> = {
    "top-bar": { id: "top-bar", inlineStart: 0, blockStart: 0, inlineSize: width, blockSize: TOP_BAR_HEIGHT_PX },
    "left-dock": {
      id: "left-dock",
      inlineStart: 0,
      blockStart: TOP_BAR_HEIGHT_PX,
      inlineSize: leftWidth,
      blockSize: bodyHeight,
    },
    map: {
      id: "map",
      inlineStart: leftWidth,
      blockStart: TOP_BAR_HEIGHT_PX,
      inlineSize: mapWidth,
      blockSize: bodyHeight,
    },
    "right-dock": {
      id: "right-dock",
      inlineStart: leftWidth + mapWidth,
      blockStart: TOP_BAR_HEIGHT_PX,
      inlineSize: rightWidth,
      blockSize: bodyHeight,
    },
    "time-bar": {
      id: "time-bar",
      inlineStart: 0,
      blockStart: TOP_BAR_HEIGHT_PX + bodyHeight,
      inlineSize: width,
      blockSize: TIME_BAR_HEIGHT_PX,
    },
  };

  const ids = SHELL_REGION_IDS;
  let overlappingPairs = 0;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (boxesOverlap(boxes[ids[i] as ShellRegionId], boxes[ids[j] as ShellRegionId])) {
        overlappingPairs++;
      }
    }
  }
  const mapBox = boxes["map"];
  const mapAreaShare = (mapBox.inlineSize * mapBox.blockSize) / (width * height);
  return { boxes, mapAreaShare, overlappingPairs, width, height };
}

/** The DEFAULT dock states of the boot layout (both expanded at the slim default). */
export const DEFAULT_DOCK_STATES: Readonly<{ leftDock: DockState; rightDock: DockState }> = Object.freeze({
  leftDock: "expanded",
  rightDock: "expanded",
});
