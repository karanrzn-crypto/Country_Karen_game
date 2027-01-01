/**
 * zoom-controller.ts — the zoom transition controller (WBS-008059, P05).
 *
 * WHAT THIS MODULE IS. The tier-switching state machine between the
 * continuous camera zoom (0..22 cartographic zoom levels) and the four
 * geometry tiers of the GEO zoom-transition design (spec
 * GEO#zoom-transitions): it reads camera updates, selects the active
 * tier's zoom class 1..4 and tells the world WHEN the tier changed —
 * without ever touching a province identity:
 *
 *   class 1  world     band [min, worldMaxExclusive)            (spec row 1)
 *   class 2  regional  band [worldMaxExclusive, regionalMaxExclusive)   (row 2)
 *   class 3  province  band [regionalMaxExclusive, provinceMaxExclusive) (row 3)
 *   class 4  city      band [provinceMaxExclusive, max]          (row 4)
 *
 * The band edges are NOT hard-coded: the five zoom-family values of the
 * committed map tuning parameter file (data/geo/map-config.json,
 * WBS-008034) arrive as a REQUIRED constructor option — the same
 * discipline as the tile cache, the layer registry and the MapLibre
 * adapter (every tuning value injected, nothing defaults inside).
 *
 * HYSTERESIS. A boundary is where two bands meet (5/8/11 proposed).
 * Switching UP is immediate: at zoom >= the current class's upper edge
 * the next tier loads (the row-1 transition rule — deterministic, no
 * debounce). Switching DOWN waits: the tier is kept until the zoom
 * retreats MORE than the hysteresis arc below the band's lower edge
 * (zoom < lowerEdge - hysteresisZoomLevels). The half-open interval
 * [boundary - h, boundary) is the dead band — both tiers are stable
 * there and the controller keeps whatever it already shows, so a
 * camera hovering exactly at a boundary cannot thrash the view (the
 * "popping at level boundaries" risk this task exists to close). The
 * acceptance arc is 0.2 zoom levels per boundary (proposed, ASM-GEO-06;
 * P28 re-tunes by re-injecting, never by editing this file).
 *
 * RATE CAP. At most maxSwitchesPerSecond applied switches in ANY
 * half-open 1000 ms window (t - 1000, t] (4/second proposed). A switch
 * the cap blocks is DEFERRED, never dropped: the controller raises
 * pendingSwitch, keeps the current tier, and applies the switch at the
 * NEXT update whose window has room — recomputing the desired tier from
 * the CURRENT zoom of that later update, so a camera that moves back
 * inside the deferral cancels the switch instead of replaying a stale
 * one. Time is CALLER-SUPPLIED (onZoom(zoom, nowMs), finite and
 * non-decreasing): the module owns no clock (the package's no-clock,
 * no-entropy convention), a settled camera simply re-feeds its zoom and
 * a later timestamp to flush a deferred switch.
 *
 * IDENTITY (GEO-R12, the acceptance's core). The controller never
 * remaps, re-keys or renumbers anything: tier geometry is a VIEW of the
 * same entities, the tier-changed payload carries classes and tier
 * names only, and the pick path is untouched — the pick of a fixed
 * point keeps returning the same provinceId across every zoom change
 * (locked by the 1,000-random-zoom property test, TC-0449).
 *
 * WHAT THIS MODULE IS NOT. It is not the reveal policy assembly — which
 * LAYERS appear per class (borders dissolved at world, choropleth at
 * regional, all settlements at province, URB detail at city) is the
 * view's job (WBS-008058) reacting to tier-changed; not the tile
 * loading inside the engine (GEO.055, WBS-008066's later wiring); not
 * the projection or the camera (the MapLibre adapter, WBS-008057, owns
 * the engine camera); and not the click policy (UIX/WBS-008061).
 *
 * EVENTS. onTierChange subscribes to tier-changed with the hub
 * discipline (WBS-008033): handlers run in subscription order over a
 * SNAPSHOT of the subscriber list — a handler unsubscribing mid-emit
 * still receives the in-flight event, one subscribed mid-emit waits for
 * the next; unsubscribe is idempotent; every applied switch delivers
 * EXACTLY ONE event to EACH current subscriber. The payload is plain
 * JSON-serialisable data (zero engine objects, GEO-R12 rule 5).
 *
 * DETERMINISM. No clock, no entropy, no Map/Set iteration; a pure state
 * machine over the caller's (zoom, nowMs) sequence — the same sequence
 * always produces the same tier decisions and the same event stream.
 * Out-of-range zoom, non-finite or decreasing timestamps and malformed
 * configuration refuse with TYPED codes (CS-09); nothing clamps
 * silently and nothing throws.
 *
 * LIMITS. A MISCONFIGURED controller (non-ascending bands, negative
 * hysteresis, a non-integer/negative rate, an out-of-domain initial
 * zoom) is the always-refusing controller — the refused-cache pattern:
 * construction never throws, onZoom and getSnapshot answer through the
 * typed RM-ZOOM-BAD-CONFIG refusal while the event channel stays fully
 * functional (subscriptions are not data — they are the only
 * observability into the refusals).
 */
// ---- public types -----------------------------------------------------------------

/** The four GEO zoom classes (spec #zoom-transitions; CameraSpec zoom 1..4). */
export type ZoomClass = 1 | 2 | 3 | 4;

/** Tier names, one per zoom class (spec #zoom-transitions). */
export type TierName = "world" | "regional" | "province" | "city";

/**
 * The zoom family of the committed map tuning parameter file
 * (WBS-008034) — five values, injected as a REQUIRED option.
 */
export interface ZoomBandFamily {
  /** inclusive lower end of the continuous zoom domain */
  min: number;
  /** inclusive upper end of the continuous zoom domain */
  max: number;
  /** exclusive upper continuous zoom of the world class (class 1) */
  worldMaxExclusive: number;
  /** exclusive upper continuous zoom of the regional class (class 2) */
  regionalMaxExclusive: number;
  /** exclusive upper continuous zoom of the province class (class 3) */
  provinceMaxExclusive: number;
}

/** Every tuning value is a REQUIRED option — nothing defaults inside. */
export interface ZoomControllerOptions {
  /** the map-config zoom family (5 values) */
  bands: ZoomBandFamily;
  /**
   * The hysteresis arc in zoom levels: how far BELOW a band's lower edge
   * the zoom must retreat before the tier switches back down. Finite,
   * >= 0 (0.2 proposed, ASM-GEO-06; P28 re-tunes by re-injecting).
   */
  hysteresisZoomLevels: number;
  /**
   * The switch rate ceiling: at most this many APPLIED tier switches in
   * any half-open 1000 ms window. Integer >= 1 (4 proposed).
   */
  maxSwitchesPerSecond: number;
  /** the construction camera's continuous zoom (the initial tier is its base band class) */
  initialZoom: number;
}

/** One applied tier switch — plain data only (GEO-R12, rule 5). */
export interface TierChangeEvent {
  type: "tier-changed";
  fromClass: ZoomClass;
  fromTier: TierName;
  toClass: ZoomClass;
  toTier: TierName;
  /** the continuous zoom of the update that applied the switch */
  zoom: number;
  /** the caller timestamp (ms) of the update that applied the switch */
  nowMs: number;
}

/** Typed refusal codes (CS-09). */
export type ZoomControllerErrorCode =
  /** constructor options malformed (bands/hysteresis/rate/initialZoom) */
  | "RM-ZOOM-BAD-CONFIG"
  /** onZoom: zoom not finite within [bands.min, bands.max] */
  | "RM-ZOOM-BAD-ZOOM"
  /** onZoom: nowMs not finite, or earlier than the last accepted timestamp */
  | "RM-ZOOM-BAD-TIME"
  /** onTierChange: handler is not a function */
  | "RM-ZOOM-BAD-HANDLER";

export interface ZoomControllerError {
  ok: false;
  error: { code: ZoomControllerErrorCode; message: string };
}

/** One camera update's outcome: the applied state after the update. */
export type ZoomUpdateResult =
  | {
      ok: true;
      /** the ACTIVE class after the update (the old one when deferred) */
      zoomClass: ZoomClass;
      tier: TierName;
      /** a tier switch was applied by THIS update */
      switched: boolean;
      /** a switch was desired but the rate cap deferred it to a later update */
      deferred: boolean;
    }
  | ZoomControllerError;

/** The controller's current state (a defensive copy, never a live view). */
export interface ZoomSnapshot {
  zoomClass: ZoomClass;
  tier: TierName;
  /** the continuous zoom of the last ACCEPTED update */
  lastZoom: number;
  /** a switch is desired but rate-capped — applies at the next window with room */
  pendingSwitch: boolean;
  /** tier-changed events applied since construction */
  switchCount: number;
}

export type ZoomSnapshotResult = { ok: true; snapshot: ZoomSnapshot } | ZoomControllerError;
export type TierChangeSubscribeResult =
  | { ok: true; unsubscribe: () => void }
  | ZoomControllerError;

// ---- validation ---------------------------------------------------------------------

const TIER_NAME_BY_CLASS: Record<ZoomClass, TierName> = {
  1: "world",
  2: "regional",
  3: "province",
  4: "city",
};

/** The rate window: "per second" is the unit of the cap, not a tuning value. */
const RATE_WINDOW_MS = 1000;

function configIssue(options: ZoomControllerOptions): string | null {
  const b = options?.bands;
  if (b === undefined || b === null) {
    return "bands (the map-config zoom family) is required";
  }
  if (
    !Number.isFinite(b.min) || !Number.isFinite(b.max)
    || !Number.isFinite(b.worldMaxExclusive) || !Number.isFinite(b.regionalMaxExclusive)
    || !Number.isFinite(b.provinceMaxExclusive)
    || !(b.min < b.worldMaxExclusive)
    || !(b.worldMaxExclusive < b.regionalMaxExclusive)
    || !(b.regionalMaxExclusive < b.provinceMaxExclusive)
    || !(b.provinceMaxExclusive <= b.max)
  ) {
    return "bands must be finite and ascending: min < worldMaxExclusive < regionalMaxExclusive < provinceMaxExclusive <= max (the map-config zoom family)";
  }
  if (!Number.isFinite(options.hysteresisZoomLevels) || options.hysteresisZoomLevels < 0) {
    return `hysteresisZoomLevels must be a finite number >= 0, got ${String(options.hysteresisZoomLevels)}`;
  }
  if (!Number.isInteger(options.maxSwitchesPerSecond) || options.maxSwitchesPerSecond < 1) {
    return `maxSwitchesPerSecond must be an integer >= 1, got ${String(options.maxSwitchesPerSecond)}`;
  }
  if (!Number.isFinite(options.initialZoom) || options.initialZoom < b.min || options.initialZoom > b.max) {
    return `initialZoom must be finite within [${String(b.min)}, ${String(b.max)}], got ${String(options.initialZoom)}`;
  }
  return null;
}

// ---- the pure band geometry (no state) ------------------------------------------------

/** The deterministic base selection (the WBS-008020 selector, no hysteresis). */
function baseClassOfZoom(zoom: number, bands: ZoomBandFamily): ZoomClass {
  if (zoom < bands.worldMaxExclusive) return 1;
  if (zoom < bands.regionalMaxExclusive) return 2;
  if (zoom < bands.provinceMaxExclusive) return 3;
  return 4;
}

/** The upper edge of a class's band — at zoom >= this the NEXT tier loads. */
function upperEdgeOf(klass: ZoomClass, bands: ZoomBandFamily): number {
  if (klass === 1) return bands.worldMaxExclusive;
  if (klass === 2) return bands.regionalMaxExclusive;
  if (klass === 3) return bands.provinceMaxExclusive;
  return Number.POSITIVE_INFINITY; // no class above 4
}

/** The lower edge of a class's band (class 1 starts at the domain's min). */
function lowerEdgeOf(klass: ZoomClass, bands: ZoomBandFamily): number {
  if (klass === 1) return bands.min;
  if (klass === 2) return bands.worldMaxExclusive;
  if (klass === 3) return bands.regionalMaxExclusive;
  return bands.provinceMaxExclusive;
}

/**
 * The hysteresis resolution: the tier the CURRENT class should become at
 * this zoom. Up-climbs at the upper edges (immediate, the row-1 rule);
 * down-climbs only below lowerEdge - h (the hysteresis arc). The up-climb
 * runs first and the down-climb can never undo it (a zoom that just
 * crossed an upper edge is >= that edge > lowerEdge - h), so the loop
 * pair always terminates with exactly one class — 0 gaps.
 */
function resolveDesiredClass(
  current: ZoomClass,
  zoom: number,
  bands: ZoomBandFamily,
  hysteresis: number,
): ZoomClass {
  let klass = current;
  while (klass < 4 && zoom >= upperEdgeOf(klass, bands)) klass = (klass + 1) as ZoomClass;
  while (klass > 1 && zoom < lowerEdgeOf(klass, bands) - hysteresis) klass = (klass - 1) as ZoomClass;
  return klass;
}

// ---- the controller -------------------------------------------------------------------

/**
 * Build the zoom transition controller. One controller per map view; the
 * app shell (or the e2e harness, WBS-008060) feeds camera updates and the
 * view layer subscribes to tier changes. Construction never throws — a
 * malformed configuration refuses every operation with the typed
 * RM-ZOOM-BAD-CONFIG while the event channel stays functional.
 */
export function createZoomController(options: ZoomControllerOptions) {
  const issue = configIssue(options);
  const bands: ZoomBandFamily = issue === null ? options.bands : {
    min: 0, max: 0, worldMaxExclusive: 0, regionalMaxExclusive: 0, provinceMaxExclusive: 0,
  };
  const hysteresis = issue === null ? options.hysteresisZoomLevels : 0;
  const maxSwitches = issue === null ? options.maxSwitchesPerSecond : 1;

  // the initial tier is the construction camera's BASE band class — no
  // hysteresis at construction (nothing to switch away from)
  let currentClass: ZoomClass = issue === null
    ? baseClassOfZoom(options.initialZoom, options.bands)
    : 1;
  let lastZoom: number = issue === null ? options.initialZoom : 0;
  let lastNowMs: number | null = null;
  let pendingSwitch = false;
  let switchCount = 0;
  /** applied-switch timestamps inside the current rate window (ascending). */
  const switchTimes: number[] = [];

  const handlers: Array<(event: TierChangeEvent) => void> = [];

  function deliver(event: TierChangeEvent): void {
    // snapshot: unsubscribing mid-emit still receives the in-flight event
    const snapshot = [...handlers];
    for (const handler of snapshot) handler(event);
  }

  function applySwitch(toClass: ZoomClass, zoom: number, nowMs: number): void {
    const fromClass = currentClass;
    currentClass = toClass;
    pendingSwitch = false;
    switchCount += 1;
    switchTimes.push(nowMs);
    deliver({
      type: "tier-changed",
      fromClass,
      fromTier: TIER_NAME_BY_CLASS[fromClass],
      toClass,
      toTier: TIER_NAME_BY_CLASS[toClass],
      zoom,
      nowMs,
    });
  }

  return {
    /**
     * Feed one camera update. The zoom is the CONTINUOUS cartographic
     * zoom (the engine camera); nowMs is the caller's finite,
     * non-decreasing millisecond timestamp. Returns the applied state —
     * the OLD tier when the rate cap defers the switch — or a typed
     * refusal. Refused updates change nothing.
     */
    onZoom(zoom: number, nowMs: number): ZoomUpdateResult {
      if (issue !== null) {
        return { ok: false, error: { code: "RM-ZOOM-BAD-CONFIG", message: issue } };
      }
      if (!Number.isFinite(zoom) || zoom < bands.min || zoom > bands.max) {
        return { ok: false, error: { code: "RM-ZOOM-BAD-ZOOM", message: `zoom must be finite within [${String(bands.min)}, ${String(bands.max)}], got ${String(zoom)}` } };
      }
      if (!Number.isFinite(nowMs)) {
        return { ok: false, error: { code: "RM-ZOOM-BAD-TIME", message: `nowMs must be a finite millisecond timestamp, got ${String(nowMs)}` } };
      }
      if (lastNowMs !== null && nowMs < lastNowMs) {
        return { ok: false, error: { code: "RM-ZOOM-BAD-TIME", message: `nowMs must not go backwards: last accepted ${String(lastNowMs)}, got ${String(nowMs)}` } };
      }
      lastNowMs = nowMs;
      lastZoom = zoom;

      const desired = resolveDesiredClass(currentClass, zoom, bands, hysteresis);
      if (desired === currentClass) {
        pendingSwitch = false; // a moved-back camera cancels a deferred switch
        return { ok: true, zoomClass: currentClass, tier: TIER_NAME_BY_CLASS[currentClass], switched: false, deferred: false };
      }

      // prune the rate window to (nowMs - 1000, nowMs], then enforce the cap
      while (switchTimes.length > 0 && (switchTimes[0] as number) <= nowMs - RATE_WINDOW_MS) {
        switchTimes.shift();
      }
      if (switchTimes.length >= maxSwitches) {
        pendingSwitch = true; // deferred, never dropped — see the module doc
        return { ok: true, zoomClass: currentClass, tier: TIER_NAME_BY_CLASS[currentClass], switched: false, deferred: true };
      }

      applySwitch(desired, zoom, nowMs);
      return { ok: true, zoomClass: currentClass, tier: TIER_NAME_BY_CLASS[currentClass], switched: true, deferred: false };
    },

    /**
     * Subscribe to tier-changed events. Handlers run in subscription
     * order over a snapshot of the subscriber list; unsubscribe is
     * idempotent. Subscriptions are NOT data: they work regardless of
     * the configuration (the only observability into refusals).
     */
    onTierChange(handler: (event: TierChangeEvent) => void): TierChangeSubscribeResult {
      if (typeof handler !== "function") {
        return { ok: false, error: { code: "RM-ZOOM-BAD-HANDLER", message: "handler must be a function" } };
      }
      handlers.push(handler);
      let active = true;
      return {
        ok: true,
        unsubscribe: () => {
          if (!active) return; // idempotent unsubscribe
          active = false;
          const index = handlers.indexOf(handler);
          if (index >= 0) handlers.splice(index, 1);
        },
      };
    },

    /** The current state as a defensive copy (never a live view). */
    getSnapshot(): ZoomSnapshotResult {
      if (issue !== null) {
        return { ok: false, error: { code: "RM-ZOOM-BAD-CONFIG", message: issue } };
      }
      return {
        ok: true,
        snapshot: {
          zoomClass: currentClass,
          tier: TIER_NAME_BY_CLASS[currentClass],
          lastZoom,
          pendingSwitch,
          switchCount,
        },
      };
    },
  };
}

/** Controller type alias (the object shape returned above). */
export type ZoomController = ReturnType<typeof createZoomController>;
