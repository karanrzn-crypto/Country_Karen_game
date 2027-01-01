/**
 * packages/ui/src/nav/router.ts — the navigation router between screen
 * groups and contextual panels (WBS-038041, UIX#Information-architecture,
 * P27.02, DEC-036, AUTO-047).
 *
 * THE CATALOGUE (UIX#Information-architecture table — 17 screen groups,
 * requirement >= 12): every row has EXACTLY ONE parent, a click depth from
 * the map (max 3 for content groups, proposed) and one owning domain code
 * for the CONTENT — zero rows without an owner. UIX builds the shell and
 * the navigation only; screen CONTENT belongs to the owning domains
 * (FND#truth-vs-ui).
 *
 * THE LOCATION MODEL: a route target is one of
 *   - the MAP root       — the shell's root screen (region 1): navigation
 *                          starts here and every group hangs off it;
 *   - a SCREEN location  — one of the 17 catalogue groups; or
 *   - a PANEL location   — one of the 8 selectable entity types
 *                          (UIX#Contextual-panels) keyed by the STABLE
 *                          entity id (GEO#zoom-transitions rule 3: the
 *                          selection survives on the stable id, never on
 *                          a symbol index or display name). The panel
 *                          CONTENT is supplied by the domain modules;
 *                          the router only tracks which panel + entity
 *                          is focused.
 *
 * HISTORY (the task's own words): "back and forward restore the previous
 * screen" — browser semantics: navigate() pushes the current location on
 * the back stack and clears the forward stack; back() moves the current
 * location to the forward stack and pops the back stack; forward() is the
 * mirror. A navigate() to the CURRENT location is a no-op (it changes
 * nothing and pushes nothing — the documented dedupe).
 *
 * FAILURE DISCIPLINE (CS-09): every rejection is a typed RouterRefusal
 * (UIX-NAV-*) and every mutation is ATOMIC — a refused action leaves the
 * router state byte-identical (the reducer either returns the state
 * unchanged or commits a fully built successor exactly once).
 *
 * DETERMINISM: the catalogue arrays are frozen and walked in their
 * declared (ascending catalogue) order; the reducer is a pure function of
 * (state, action) — no clock, no randomness, no DOM (the React wiring is
 * WBS-038044's subscription layer, not this module).
 */

/** The typed refusal (CS-09) — every rejection carries a stable code. */
export type RouterRefusalCode =
  | "UIX-NAV-GROUP" // unknown screen-group id
  | "UIX-NAV-PANEL-TYPE" // unknown contextual-panel entity type
  | "UIX-NAV-ENTITY-ID" // a panel target with an invalid stable entity id
  | "UIX-NAV-LOCATION" // a location object that is not a valid route target
  | "UIX-NAV-EMPTY"; // back()/forward() with an empty stack

export class RouterRefusal extends Error {
  readonly code: RouterRefusalCode;
  constructor(code: RouterRefusalCode, message: string) {
    super(message);
    this.name = "RouterRefusal";
    this.code = code;
  }
}

// ------------------------------------------------------------ the catalogue

/**
 * The shell root a parent chain terminates at (besides the map itself):
 * the top bar (region 2) hosts its own menu entries — the parent column
 * of the spec table names it directly.
 */
export const NAVIGATION_ROOTS = ["map", "top-bar"] as const;
export type NavigationRootId = (typeof NAVIGATION_ROOTS)[number];

/** The 17 screen groups of the catalogue (UIX#Information-architecture). */
export interface ScreenGroup {
  /** Stable group id (kebab-case, unique across the catalogue). */
  readonly id: string;
  /** The parent row: the map root, the top-bar root or another group id. */
  readonly parent: string;
  /** Clicks from the map (proposed; 3 max for content groups). */
  readonly clicksFromMap: number;
  /** The owning domain of the CONTENT (zero rows without an owner). */
  readonly ownerDomain: string;
}

/**
 * The frozen screen-group catalogue — the 17 rows of the spec table in
 * catalogue order. The requirement is >= 12 router-supported groups
 * (WBS-038041); all 17 are supported, which meets it with margin and
 * leaves "no screen unreachable" true for the WHOLE catalogue.
 */
export const SCREEN_GROUPS: readonly ScreenGroup[] = Object.freeze([
  { id: "country", parent: "map", clicksFromMap: 1, ownerDomain: "CTY" },
  { id: "province", parent: "map", clicksFromMap: 1, ownerDomain: "CTY" },
  { id: "city", parent: "map", clicksFromMap: 1, ownerDomain: "CTY" },
  { id: "market", parent: "map", clicksFromMap: 2, ownerDomain: "MKT" },
  { id: "budget", parent: "country", clicksFromMap: 2, ownerDomain: "ECO" },
  { id: "politics", parent: "country", clicksFromMap: 2, ownerDomain: "POL" },
  { id: "parliament", parent: "politics", clicksFromMap: 3, ownerDomain: "GOV" },
  { id: "diplomacy", parent: "top-bar", clicksFromMap: 1, ownerDomain: "DIP" },
  { id: "military", parent: "top-bar", clicksFromMap: 1, ownerDomain: "MIL" },
  { id: "logistics", parent: "military", clicksFromMap: 2, ownerDomain: "LOG" },
  { id: "technology", parent: "country", clicksFromMap: 2, ownerDomain: "TEC" },
  { id: "event-archive", parent: "top-bar", clicksFromMap: 1, ownerDomain: "EVT" },
  { id: "comparison", parent: "global-statistics", clicksFromMap: 2, ownerDomain: "UIX" },
  { id: "global-statistics", parent: "top-bar", clicksFromMap: 1, ownerDomain: "UIX" },
  { id: "rankings", parent: "global-statistics", clicksFromMap: 2, ownerDomain: "UIX" },
  { id: "history-timeline", parent: "event-archive", clicksFromMap: 2, ownerDomain: "UIX" },
  { id: "decision-inbox", parent: "top-bar", clicksFromMap: 1, ownerDomain: "UIX" },
]);

/** The minimum router support floor (the task acceptance names 12). */
export const MIN_ROUTER_SCREEN_GROUPS = 12;

/**
 * The 8 selectable entity types of the contextual-panel catalogue
 * (UIX#Contextual-panels — zero types without a panel rule).
 */
export const PANEL_TYPES = [
  "country",
  "province",
  "city",
  "unit",
  "trade-route",
  "treaty",
  "commodity",
  "event",
] as const;
export type PanelType = (typeof PANEL_TYPES)[number];

// --------------------------------------------------------------- locations

/** The map root — the shell's root screen (region 1). */
export interface MapLocation {
  readonly kind: "map";
}

/** A screen location — one of the 17 catalogue groups. */
export interface ScreenLocation {
  readonly kind: "screen";
  readonly group: string;
}

/** A contextual-panel location — entity type + STABLE entity id. */
export interface PanelLocation {
  readonly kind: "panel";
  readonly panelType: PanelType;
  readonly entityId: string;
}

/** A route target (the union the history stores). */
export type NavLocation = MapLocation | ScreenLocation | PanelLocation;

/** The map root location (navigation starts here). */
export const MAP_LOCATION: MapLocation = Object.freeze({ kind: "map" });

/** Build a screen location (throws UIX-NAV-GROUP on an unknown id). */
export function screen(group: string): ScreenLocation {
  if (typeof group !== "string" || !SCREEN_GROUPS.some((g) => g.id === group)) {
    throw new RouterRefusal(
      "UIX-NAV-GROUP",
      `unknown screen group ${JSON.stringify(group)} (the catalogue has ${SCREEN_GROUPS.length})`,
    );
  }
  return { kind: "screen", group };
}

/** Build a panel location (typed entity id, UIX#zoom-transitions rule 3). */
export function panel(panelType: PanelType, entityId: string): PanelLocation {
  if (typeof panelType !== "string" || !PANEL_TYPES.includes(panelType as PanelType)) {
    throw new RouterRefusal(
      "UIX-NAV-PANEL-TYPE",
      `unknown contextual-panel type ${JSON.stringify(String(panelType))} (the catalogue has ${PANEL_TYPES.length})`,
    );
  }
  if (typeof entityId !== "string" || entityId.length === 0 || entityId.length > 64) {
    throw new RouterRefusal(
      "UIX-NAV-ENTITY-ID",
      `a panel target needs a non-empty stable entity id (1..64 chars), got ${JSON.stringify(entityId)}`,
    );
  }
  return { kind: "panel", panelType: panelType as PanelType, entityId };
}

/** Validate an unknown value as a location (the input boundary check). */
export function checkLocation(value: unknown): NavLocation {
  if (typeof value !== "object" || value === null) {
    throw new RouterRefusal("UIX-NAV-LOCATION", "a location must be a plain object");
  }
  const kind = (value as Record<string, unknown>)["kind"];
  if (kind === "map") {
    return { kind: "map" };
  }
  if (kind === "screen") {
    const group = (value as Record<string, unknown>)["group"];
    if (typeof group !== "string") {
      throw new RouterRefusal("UIX-NAV-LOCATION", "a screen location needs a string group id");
    }
    return screen(group);
  }
  if (kind === "panel") {
    const panelType = (value as Record<string, unknown>)["panelType"];
    const entityId = (value as Record<string, unknown>)["entityId"];
    if (typeof panelType !== "string" || typeof entityId !== "string") {
      throw new RouterRefusal("UIX-NAV-LOCATION", "a panel location needs string panelType and entityId fields");
    }
    return panel(panelType as PanelType, entityId);
  }
  throw new RouterRefusal(
    "UIX-NAV-LOCATION",
    `location.kind must be "map", "screen" or "panel", got ${JSON.stringify(kind)}`,
  );
}

// --------------------------------------------------------------- the model

/** The frozen router state (deep-immutable: locations are frozen on push). */
export interface RouterState {
  /** Where the player is now. */
  readonly location: NavLocation;
  /** Where back() goes (index 0 = the oldest; top = the most recent). */
  readonly back: readonly NavLocation[];
  /** Where forward() goes (top = the most recently backed-out-of). */
  readonly forward: readonly NavLocation[];
}

/** The actions the reducer accepts. */
export type RouterAction =
  | { readonly kind: "navigate"; readonly to: NavLocation }
  | { readonly kind: "back" }
  | { readonly kind: "forward" };

function freezeLocation(location: NavLocation): NavLocation {
  return Object.freeze({ ...location }) as NavLocation;
}

function locationsEqual(a: NavLocation, b: NavLocation): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "screen" && b.kind === "screen") return a.group === b.group;
  if (a.kind === "panel" && b.kind === "panel") return a.panelType === b.panelType && a.entityId === b.entityId;
  return true; // both are the map root
}

/**
 * The pure reducer — a function of (state, action) only. ATOMIC: a refused
 * action returns the state unchanged (or throws the typed refusal before
 * any mutation); a valid action commits exactly one fully built successor.
 */
export function routerReducer(state: RouterState, action: RouterAction): RouterState {
  switch (action.kind) {
    case "navigate": {
      const target = freezeLocation(action.to);
      if (locationsEqual(state.location, target)) {
        return state; // the documented dedupe: same-place navigate is a no-op
      }
      return {
        location: target,
        back: Object.freeze([...state.back, freezeLocation(state.location)]),
        forward: Object.freeze([]),
      };
    }
    case "back": {
      if (state.back.length === 0) {
        throw new RouterRefusal("UIX-NAV-EMPTY", "back(): the back stack is empty");
      }
      const previous = state.back[state.back.length - 1]!;
      return {
        location: previous,
        back: Object.freeze(state.back.slice(0, -1)),
        forward: Object.freeze([freezeLocation(state.location), ...state.forward]),
      };
    }
    case "forward": {
      if (state.forward.length === 0) {
        throw new RouterRefusal("UIX-NAV-EMPTY", "forward(): the forward stack is empty");
      }
      const next = state.forward[0]!;
      return {
        location: next,
        back: Object.freeze([...state.back, freezeLocation(state.location)]),
        forward: Object.freeze(state.forward.slice(1)),
      };
    }
  }
}

/** The initial state: the map root (the shell opens on the map). */
export function initialRouterState(): RouterState {
  return {
    location: MAP_LOCATION,
    back: Object.freeze([]),
    forward: Object.freeze([]),
  };
}

/** Fold a scripted action sequence through the reducer (pure). */
export function runRouterScript(initial: RouterState, actions: readonly RouterAction[]): RouterState {
  return actions.reduce((state, action) => routerReducer(state, action), initial);
}

// ---------------------------------------------------------- reachability

/**
 * The reachability report: every screen group's parent chain must
 * terminate at a shell root without revisiting a group (no cycles) —
 * "no screen is unreachable" is the task's own acceptance line.
 */
export interface ReachabilityReport {
  /** The catalogue size (17 — the router supports all of them). */
  readonly groupCount: number;
  /** Groups whose parent chain broke on a dangling parent reference. */
  readonly unreachable: readonly string[];
  /** Groups whose parent chain revisits a group (a cycle). */
  readonly cyclic: readonly string[];
  /** Groups deeper than the 3-click content depth (must stay empty). */
  readonly tooDeep: readonly string[];
}

/** Check the whole catalogue at once (pure; walks groups in order). */
export function checkReachability(): ReachabilityReport {
  const groupIds = new Set(SCREEN_GROUPS.map((g) => g.id));
  const roots = new Set<string>(NAVIGATION_ROOTS);
  const unreachable: string[] = [];
  const cyclic: string[] = [];
  const tooDeep: string[] = [];
  for (const group of SCREEN_GROUPS) {
    const visited = new Set<string>();
    let cursor = group.parent;
    let terminated = false;
    let brokenParent = false;
    // A healthy chain is at most groupCount hops long; one extra lap proves
    // either a cycle or a dangling reference.
    for (let hop = 0; hop <= SCREEN_GROUPS.length + 1; hop += 1) {
      if (roots.has(cursor)) {
        terminated = true;
        break;
      }
      if (visited.has(cursor)) {
        break; // a cycle: the chain revisits a group
      }
      visited.add(cursor);
      const row = groupIds.has(cursor) ? SCREEN_GROUPS.find((g) => g.id === cursor)! : undefined;
      if (row === undefined) {
        brokenParent = true; // neither a root nor a catalogue row
        break;
      }
      cursor = row.parent;
    }
    if (!terminated) {
      if (brokenParent) {
        unreachable.push(group.id);
      } else {
        cyclic.push(group.id);
      }
    }
    if (group.clicksFromMap > 3) {
      tooDeep.push(group.id);
    }
  }
  return Object.freeze({
    groupCount: SCREEN_GROUPS.length,
    unreachable: Object.freeze(unreachable),
    cyclic: Object.freeze(cyclic),
    tooDeep: Object.freeze(tooDeep),
  });
}
