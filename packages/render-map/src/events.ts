/**
 * events.ts — map events with stable payloads (WBS-008033, P05 wave 10).
 *
 * WHAT THIS MODULE IS. The typed event hub behind RenderMap.on for the
 * three UIX-consumed map events:
 *
 *   province-selected  { provinceId }             — a pick became a selection
 *   province-hovered   { provinceId | null }      — hover target changed
 *                                                   (null = hover cleared)
 *   view-changed       { zoom, center }           — camera moved (zoom 1..4)
 *
 * Payloads hold ONLY stable ids and zoom/centre values (GEO-R12, rule 5 of
 * the RenderMap interface): zero engine objects leak — every payload is
 * plain JSON-serialisable data, asserted by a structural round-trip test.
 *
 * Emission contract (the acceptance): ONE producer call emits EXACTLY ONE
 * event to EACH current subscriber of that type. Handlers run in
 * subscription order (deterministic). The subscriber list is SNAPSHOTTED
 * at emit start: a handler that unsubscribes itself mid-emit still
 * receives the in-flight event, and a handler subscribed mid-emit waits
 * for the next one — no half-deliveries, no double deliveries.
 *
 * WHAT THIS MODULE IS NOT. It is not the click-policy (what a pick MEANS
 * is UIX/WBS-008061) and not the full RenderMap event set (layer-ready,
 * camera-changed, pick-hover, render-error, frame-stats belong to the
 * adapter, WBS-008057) — this hub carries the three stable-payload map
 * events the domains and UIX consume.
 *
 * Every rejection is TYPED (named codes, CS-09): unknown event type,
 * non-function handler, empty province id, zoom outside 1..4, centre
 * outside WGS84 bounds. The module never throws and never fails silently.
 */
// ---- public types -------------------------------------------------------------

export type ProvinceId = string;

export type MapEventType = "province-selected" | "province-hovered" | "view-changed";

export interface ViewCenter {
  lon: number;
  lat: number;
}

export type MapEvent =
  | { type: "province-selected"; provinceId: ProvinceId }
  | { type: "province-hovered"; provinceId: ProvinceId | null }
  | { type: "view-changed"; zoom: number; center: ViewCenter };

export type MapEventHandler<E extends MapEvent = MapEvent> = (event: E) => void;

export type Unsubscribe = () => void;

/** Typed refusal codes (CS-09). */
export type MapEventErrorCode =
  /** on(): unknown event type name */
  | "RM-EVENT-UNKNOWN-TYPE"
  /** on(): handler is not a function */
  | "RM-EVENT-BAD-HANDLER"
  /** emit: empty province id — ids are stable keys, "" is not addressable */
  | "RM-EVENT-EMPTY-ID"
  /** emit: zoom outside the four GEO zoom classes 1..4 */
  | "RM-EVENT-BAD-ZOOM"
  /** emit: centre outside WGS84 degree bounds */
  | "RM-EVENT-BAD-CENTER";

export interface MapEventError {
  ok: false;
  error: { code: MapEventErrorCode; message: string };
}

export type EmitResult = { ok: true } | MapEventError;
export type SubscribeResult = { ok: true; unsubscribe: Unsubscribe } | MapEventError;

// ---- validation ------------------------------------------------------------------

const EVENT_TYPES: readonly MapEventType[] = ["province-selected", "province-hovered", "view-changed"];

function isEventType(type: string): type is MapEventType {
  return (EVENT_TYPES as readonly string[]).includes(type);
}

// ---- the hub -----------------------------------------------------------------------

/**
 * Build the map event hub. One hub per map view; the adapter (WBS-008057)
 * owns the producer side, UIX and the domains subscribe.
 */
export function createMapEventHub() {
  const subscribers: Map<MapEventType, Array<MapEventHandler>> = new Map();
  for (const type of EVENT_TYPES) subscribers.set(type, []);

  function deliver(type: MapEventType, event: MapEvent): void {
    // snapshot: unsubscribing mid-emit still receives the in-flight event
    const snapshot = [...(subscribers.get(type) as Array<MapEventHandler>)];
    for (const handler of snapshot) handler(event);
  }

  return {
    /** Subscribe to one event type. Handlers run in subscription order. */
    on(type: MapEventType, handler: MapEventHandler): SubscribeResult {
      if (!isEventType(type)) {
        return { ok: false, error: { code: "RM-EVENT-UNKNOWN-TYPE", message: `unknown event type "${String(type)}" (known: ${EVENT_TYPES.join(", ")})` } };
      }
      if (typeof handler !== "function") {
        return { ok: false, error: { code: "RM-EVENT-BAD-HANDLER", message: "handler must be a function" } };
      }
      (subscribers.get(type) as Array<MapEventHandler>).push(handler);
      let active = true;
      return {
        ok: true,
        unsubscribe: () => {
          if (!active) return; // idempotent unsubscribe
          active = false;
          const list = subscribers.get(type) as Array<MapEventHandler>;
          const index = list.indexOf(handler);
          if (index >= 0) list.splice(index, 1);
        },
      };
    },

    /** Producer: province selected — exactly one event per call. */
    emitProvinceSelected(provinceId: ProvinceId): EmitResult {
      if (typeof provinceId !== "string" || provinceId === "") {
        return { ok: false, error: { code: "RM-EVENT-EMPTY-ID", message: "provinceId must be a non-empty stable id (GEO-R12)" } };
      }
      deliver("province-selected", { type: "province-selected", provinceId });
      return { ok: true };
    },

    /** Producer: hover target changed (null = hover cleared). */
    emitProvinceHovered(provinceId: ProvinceId | null): EmitResult {
      if (provinceId !== null && (typeof provinceId !== "string" || provinceId === "")) {
        return { ok: false, error: { code: "RM-EVENT-EMPTY-ID", message: "provinceId must be a non-empty stable id or null (hover cleared)" } };
      }
      deliver("province-hovered", { type: "province-hovered", provinceId });
      return { ok: true };
    },

    /** Producer: view changed — zoom 1..4, centre in WGS84 bounds. */
    emitViewChanged(zoom: number, center: ViewCenter): EmitResult {
      if (!Number.isInteger(zoom) || zoom < 1 || zoom > 4) {
        return { ok: false, error: { code: "RM-EVENT-BAD-ZOOM", message: `zoom must be an integer 1..4 (GEO zoom classes), got ${String(zoom)}` } };
      }
      if (
        !Number.isFinite(center?.lon) || center.lon < -180 || center.lon > 180
        || !Number.isFinite(center?.lat) || center.lat < -90 || center.lat > 90
      ) {
        return { ok: false, error: { code: "RM-EVENT-BAD-CENTER", message: "center must be WGS84 degrees: lon -180..180, lat -90..90" } };
      }
      deliver("view-changed", { type: "view-changed", zoom, center: { lon: center.lon, lat: center.lat } });
      return { ok: true };
    },

    /** Live subscriber count per type (test/telemetry introspection). */
    subscriberCount(type: MapEventType): number {
      return isEventType(type) ? (subscribers.get(type) as Array<MapEventHandler>).length : 0;
    },
  };
}

/** Event-hub type alias (the object shape returned above). */
export type MapEventHub = ReturnType<typeof createMapEventHub>;
