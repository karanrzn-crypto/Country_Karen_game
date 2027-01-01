/**
 * @farmandeh/ui — the React/Zustand shell package (ADR-0002; owner UIX).
 *
 * P05 wave 19 opens the package's public surface with four modules:
 *   state/viewModel  the read-only view-model stores fed by Worker
 *                    snapshots/deltas with sequence checks (WBS-038043);
 *   format           the consistent number/unit/date/GAU formatters
 *                    (WBS-038061);
 *   i18n/catalog     the externalized string catalogue with the English
 *                    base + the completeness check (WBS-038062);
 *   shell            the top-level 5-region shell component + its pure
 *                    layout model (WBS-038039).
 * No game logic here: the UI owns layout, subscription and display only
 * (FND#truth-vs-ui — the simulation truth stays in the Worker).
 */
export {
  VIEW_MESSAGE_VERSION,
  DELTA_OP_KINDS,
  ViewModelRefusal,
  createViewModelStore,
  tablesFromSnapshot,
  tablesAfterDelta,
} from "./state/viewModel.ts";
export type {
  DeltaOp,
  DeltaOpKind,
  DeltaEnvelope,
  DeltaMessage,
  RowPatch,
  SnapshotEnvelope,
  TableState,
  ViewRow,
  ViewModelSnapshot,
  ViewModelState,
  ViewModelStore,
  ViewModelRefusalCode,
} from "./state/viewModel.ts";

export {
  FormatRefusal,
  UNIT_SYMBOLS,
  MAX_FRACTION_DIGITS,
  SCENARIO_YEAR_MIN,
  SCENARIO_YEAR_MAX,
  GAU_DEFAULT_FRACTION_DIGITS,
  fmtNumber,
  fmtUnit,
  fmtDate,
  fmtGau,
  gauEquivalenceLabel,
} from "./format/index.ts";
export type { CalendarDate, FormatRefusalCode, UiLocale, UnitSymbol } from "./format/index.ts";

export {
  CATALOG_KEY_PATTERN,
  EN_CATALOG,
  EN_CATALOG_KEYS,
  CatalogRefusal,
  isCatalogKey,
  loadCatalog,
  checkCatalogCompleteness,
  resolveString,
} from "./i18n/catalog.ts";
export type { CatalogCompleteness, CatalogRefusalCode } from "./i18n/catalog.ts";

export {
  SHELL_REGION_IDS,
  DOCK_STATES,
  MIN_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  TOP_BAR_HEIGHT_PX,
  TIME_BAR_HEIGHT_PX,
  DOCK_COLLAPSED_WIDTH_PX,
  DOCK_DEFAULT_WIDTH_PX,
  DEFAULT_DOCK_STATES,
  ShellLayoutRefusal,
  computeShellLayout,
} from "./shell/layout.ts";
export type {
  DockState,
  RegionBox,
  ShellLayout,
  ShellLayoutRefusalCode,
  ShellRegionId,
} from "./shell/layout.ts";

export { Shell, SHELL_LABEL_KEYS, shellRegionDomId } from "./shell/Shell.tsx";
export type { ShellCatalog, ShellLabelKey, ShellProps } from "./shell/Shell.tsx";
