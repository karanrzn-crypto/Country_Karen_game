/**
 * @farmandeh/ui — the React/Zustand shell package (ADR-0002; owner UIX).
 *
 * P05 wave 19 opened the package's public surface with four modules:
 *   state/viewModel  the read-only view-model stores fed by Worker
 *                    snapshots/deltas with sequence checks (WBS-038043);
 *   format           the consistent number/unit/date/GAU formatters
 *                    (WBS-038061);
 *   i18n/catalog     the externalized string catalogue with the English
 *                    base + the completeness check (WBS-038062);
 *   shell            the top-level 5-region shell component + its pure
 *                    layout model (WBS-038039).
 * P05 wave 20 adds the navigation chain:
 *   nav/router       the screen-group/panel navigation router with the
 *                    back/forward history (WBS-038041);
 *   state/resync     the stale-snapshot detection + resync controller
 *                    (WBS-038045);
 *   commands/client  the Command Bus client — shape-validated command
 *                    packets, exactly one result each (WBS-038046);
 *   map/navigation   the pan/zoom/keyboard map input controller on the
 *                    GEO.API camera (WBS-038049).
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

export {
  NAVIGATION_ROOTS,
  SCREEN_GROUPS,
  MIN_ROUTER_SCREEN_GROUPS,
  PANEL_TYPES,
  MAP_LOCATION,
  RouterRefusal,
  screen,
  panel,
  checkLocation,
  routerReducer,
  initialRouterState,
  runRouterScript,
  checkReachability,
} from "./nav/router.ts";
export type {
  NavigationRootId,
  ScreenGroup,
  PanelType,
  MapLocation,
  ScreenLocation,
  PanelLocation,
  NavLocation,
  RouterRefusalCode,
  RouterState,
  RouterAction,
  ReachabilityReport,
} from "./nav/router.ts";

export {
  RESYNC_LABEL_KEYS,
  ResyncRefusal,
  createResyncController,
} from "./state/resync.ts";
export type {
  ResyncRefusalCode,
  StaleReason,
  SnapshotRequestChannel,
  SnapshotRequestMessage,
  StalenessStatus,
  ResyncLabelKey,
  ResyncController,
} from "./state/resync.ts";

export {
  ISSUER_KINDS,
  COMMAND_STATUSES,
  CommandClientRefusal,
  createCommandBusClient,
} from "./commands/client.ts";
export type {
  CommandClientRefusalCode,
  IssuerKind,
  CommandDraft,
  CommandEnvelope,
  CommandStatus,
  CommandResult,
  PayloadFieldKind,
  PayloadFieldDescriptor,
  UiCommandTypeSchema,
  CommandChannel,
  CommandMessage,
  CommandBusClient,
} from "./commands/client.ts";

export {
  ZOOM_CLASSES,
  ZOOM_CLASS_TIERS,
  PAN_DEGREES_PER_100PX,
  PAN_STEP_PX,
  LATITUDE_LIMIT,
  HANDLED_KEYS,
  MapNavigationRefusal,
  createMapNavigation,
} from "./map/navigation.ts";
export type {
  MapNavigationRefusalCode,
  ZoomClass,
  HandledKey,
  MapCameraPort,
  NavigationState,
  MapNavigation,
} from "./map/navigation.ts";
