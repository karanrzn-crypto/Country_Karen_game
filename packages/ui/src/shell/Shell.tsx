/**
 * packages/ui/src/shell/Shell.tsx — the top-level window shell: the central
 * map region, the docked panel slots and the top/bottom bars (WBS-038039,
 * UIX#Layout, P27.01, DEC-009, AUTO-047).
 *
 * WHAT RENDERS: EXACTLY the 5 top-level regions of the layout spec —
 *   (2) top bar  — the global search, screen menu, notifications and
 *       player-country SLOTS (always visible; the content is WBS-038054's
 *       work — this wave renders the labelled slots);
 *   (4) left dock / (5) right dock — the screen-group navigation and the
 *       contextual panel SLOTS, collapsible to their title rails;
 *   (1) map canvas — the dominant central slot (the map binding itself is
 *       WBS-038049);
 *   (3) time bar — the date/pause/speed/events SLOTS.
 * Screen content and domain panels are NOT included (the task boundary).
 *
 * GEOMETRY: every region box comes from the pure layout model
 * (computeShellLayout) and is applied through CSS LOGICAL properties
 * (inset-inline-start / inset-block-start / inline-size / block-size), so
 * a direction: rtl document mirrors the whole shell with zero layout
 * changes (UIX#I18n rule 1: physical direction is forbidden in code; the
 * map region itself is a single direction-independent box — rule 7).
 *
 * STRINGS: 100% externalized (UIX#I18n, AUTO-060) — every label resolves
 * from the loaded catalogue via resolveString (a missing key is the typed
 * UIX-I18N-KEY refusal, never a silent fallback).
 *
 * COLOURS: none are hardcoded (UIX#Consistency category 6) — the regions
 * take their backgrounds from the --uix-shell-* CSS custom properties
 * (undefined → transparent), which the ART theme-token layer (WBS-009016)
 * will define; outlines use currentColor only.
 *
 * NUMBERS: no number is rendered raw (WBS-038061) — the shell renders
 * only catalogue strings; dimensions are style values, not text.
 *
 * ACCESSIBILITY (UIX#Accessibility basics): the regions carry the
 * landmark roles (banner / navigation / complementary / main /
 * contentinfo); the dock collapse controls are labelled buttons with
 * aria-expanded + aria-controls.
 */
import type { ReactNode } from "react";
import { resolveString } from "../i18n/catalog.ts";
import {
  computeShellLayout,
  SHELL_REGION_IDS,
  type DockState,
  type RegionBox,
  type ShellRegionId,
} from "./layout.ts";

/** The catalogue keys the shell resolves (the label surface of this wave). */
export const SHELL_LABEL_KEYS = [
  "uix.shell.search",
  "uix.shell.screen-menu",
  "uix.shell.notifications",
  "uix.shell.player-country",
  "uix.shell.dock-left.title",
  "uix.shell.dock-left.collapse",
  "uix.shell.dock-left.expand",
  "uix.shell.dock-right.title",
  "uix.shell.dock-right.collapse",
  "uix.shell.dock-right.expand",
  "uix.shell.map.label",
  "uix.shell.time-bar.date",
  "uix.shell.time-bar.pause",
  "uix.shell.time-bar.speed",
  "uix.shell.time-bar.active-events",
  "uix.shell.time-bar.upcoming-events",
  "uix.shell.stale-data",
] as const;
export type ShellLabelKey = (typeof SHELL_LABEL_KEYS)[number];

/** A loaded catalogue (key → resolved string). */
export type ShellCatalog = Readonly<Record<string, string>>;

/** The shell props: geometry + dock states + the content slots. */
export interface ShellProps {
  /** The window size the layout is computed for (>= 1280x720). */
  readonly width: number;
  readonly height: number;
  /** The left dock state (controlled; the persistence layer is WBS-038040). */
  readonly leftDock: DockState;
  /** The right dock state (controlled). */
  readonly rightDock: DockState;
  /** Called when a dock collapse control is activated. */
  readonly onToggleLeftDock?: (() => void) | undefined;
  /** Called when a dock collapse control is activated. */
  readonly onToggleRightDock?: (() => void) | undefined;
  /** The loaded string catalogue (every SHELL_LABEL_KEYS key must be in). */
  readonly catalog: ShellCatalog;
  /** The stale-data indicator (UIX#Data-flow resync rule). */
  readonly staleData?: boolean;
  /** Region content slots — the owning waves fill these. */
  readonly topBarSlot?: ReactNode | undefined;
  readonly leftDockSlot?: ReactNode | undefined;
  readonly mapSlot?: ReactNode | undefined;
  readonly rightDockSlot?: ReactNode | undefined;
  readonly timeBarSlot?: ReactNode | undefined;
}

/** The DOM id of one region (stable, for aria-controls). */
export function shellRegionDomId(region: ShellRegionId): string {
  return `uix-shell-region-${region}`;
}

/** One region container: absolutely positioned by its LOGICAL box. */
function Region(props: { box: RegionBox; role: string; children: ReactNode }) {
  const { box, role, children } = props;
  return (
    <div
      id={shellRegionDomId(box.id)}
      role={role}
      data-uix-shell-region={box.id}
      style={{
        position: "absolute",
        insetInlineStart: `${String(box.inlineStart)}px`,
        insetBlockStart: `${String(box.blockStart)}px`,
        inlineSize: `${String(box.inlineSize)}px`,
        blockSize: `${String(box.blockSize)}px`,
        background: "var(--uix-shell-region-bg, transparent)",
        outline: "1px solid currentColor",
        outlineOffset: "-1px",
        overflow: "hidden",
      }}
    >
      {children}
    </div>
  );
}

/** A dock: its labelled title rail + the collapse control + the content slot. */
function Dock(props: {
  box: RegionBox;
  side: "left" | "right";
  state: DockState;
  title: string;
  collapseLabel: string;
  expandLabel: string;
  onToggle?: (() => void) | undefined;
  children?: ReactNode | undefined;
}) {
  const { box, side, state, title, collapseLabel, expandLabel, onToggle, children } = props;
  const collapsed = state === "collapsed";
  return (
    <Region box={box} role={side === "left" ? "navigation" : "complementary"}>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={shellRegionDomId(box.id)}
        aria-label={collapsed ? expandLabel : collapseLabel}
        onClick={onToggle}
        style={{ display: "block", inlineSize: "100%", textAlign: "start", cursor: "pointer" }}
      >
        {title}
      </button>
      {collapsed ? null : children}
    </Region>
  );
}

/**
 * The top-level shell. Renders the EXACTLY-5 regions with 0 overlaps and
 * the map region dominant (>= 70% at the default layout — the numbers the
 * browser session measures on the real DOM); every label comes from the
 * catalogue.
 */
export function Shell(props: ShellProps) {
  const {
    width,
    height,
    leftDock,
    rightDock,
    onToggleLeftDock,
    onToggleRightDock,
    catalog,
    staleData = false,
    topBarSlot,
    leftDockSlot,
    mapSlot,
    rightDockSlot,
    timeBarSlot,
  } = props;
  const layout = computeShellLayout({ width, height, leftDock, rightDock });
  const boxes = layout.boxes;
  return (
    <div
      data-uix-shell=""
      style={{ position: "relative", inlineSize: `${String(width)}px`, blockSize: `${String(height)}px` }}
    >
      {/* (2) top bar — always visible */}
      <Region box={boxes["top-bar"]} role="banner">
        <span>{resolveString(catalog, "uix.shell.search")}</span>
        <span>{resolveString(catalog, "uix.shell.screen-menu")}</span>
        <span>{resolveString(catalog, "uix.shell.notifications")}</span>
        <span>{resolveString(catalog, "uix.shell.player-country")}</span>
        {staleData ? <span>{resolveString(catalog, "uix.shell.stale-data")}</span> : null}
        {topBarSlot}
      </Region>

      {/* (4) left dock — the screen-group navigation, collapsible */}
      <Dock
        box={boxes["left-dock"]}
        side="left"
        state={leftDock}
        title={resolveString(catalog, "uix.shell.dock-left.title")}
        collapseLabel={resolveString(catalog, "uix.shell.dock-left.collapse")}
        expandLabel={resolveString(catalog, "uix.shell.dock-left.expand")}
        onToggle={onToggleLeftDock}
      >
        {leftDockSlot}
      </Dock>

      {/* (1) map canvas — the dominant central region */}
      <Region box={boxes["map"]} role="main">
        <span>{resolveString(catalog, "uix.shell.map.label")}</span>
        {mapSlot}
      </Region>

      {/* (5) right dock — the contextual panels, collapsible */}
      <Dock
        box={boxes["right-dock"]}
        side="right"
        state={rightDock}
        title={resolveString(catalog, "uix.shell.dock-right.title")}
        collapseLabel={resolveString(catalog, "uix.shell.dock-right.collapse")}
        expandLabel={resolveString(catalog, "uix.shell.dock-right.expand")}
        onToggle={onToggleRightDock}
      >
        {rightDockSlot}
      </Dock>

      {/* (3) time bar — always visible */}
      <Region box={boxes["time-bar"]} role="contentinfo">
        <span>{resolveString(catalog, "uix.shell.time-bar.date")}</span>
        <span>{resolveString(catalog, "uix.shell.time-bar.pause")}</span>
        <span>{resolveString(catalog, "uix.shell.time-bar.speed")}</span>
        <span>{resolveString(catalog, "uix.shell.time-bar.active-events")}</span>
        <span>{resolveString(catalog, "uix.shell.time-bar.upcoming-events")}</span>
        {timeBarSlot}
      </Region>
    </div>
  );
}

export { SHELL_REGION_IDS };
