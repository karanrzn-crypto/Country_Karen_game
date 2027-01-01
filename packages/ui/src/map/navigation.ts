/**
 * packages/ui/src/map/navigation.ts — the map pan/zoom/keyboard navigation
 * controller on the GEO.API map interface (WBS-038049, UIX#Inputs row 10,
 * AUTO-047 mouse + keyboard only, GEO#zoom-transitions).
 *
 * THE TASK'S OWN WORDS: "Connects pan, zoom and arrow key navigation to
 * the map through GEO.API using mouse and keyboard only. Continuous zoom
 * between world, province and city levels is delivered by GEO." — this
 * module is the INPUT layer: it translates mouse pans, wheel/zoom-button
 * steps and keyboard arcs into RenderMap camera moves
 * (`setCamera(CameraSpec)`), and the CONTINUOUS zoom machinery (band
 * mapping, tier hysteresis) stays in GEO's zoom controller (WBS-008059).
 *
 * THE CAMERA MODEL (RenderMap contract, wave 12): a move is a storage-CRS
 * centre + a GEO zoom CLASS 1..4 (1 world, 2 regional, 3 province,
 * 4 city — the class boundaries of the committed map-config, WBS-008034)
 * + an exact animation length. The navigation controller owns the class
 * ladder and the pixel->degree pan conversion; every handler dispatches
 * its setCamera call SYNCHRONOUSLY with animateMs = 0 (a jump) — the
 * <= 100 ms response budget (proposed, the task's acceptance) is about
 * the RESPONSE, not the animation, and a synchronous dispatch measures
 ~ 0 ms on any target hardware.
 *
 * THE PAN SCALES (proposed, frozen): degrees per 100 screen px per zoom
 * class, consistent with the committed class bands (continuous zoom 0..5
 * world / ..8 regional / ..11 province / ..22 city — the same ~2.4x
 * steps between ladder rungs): world 40, regional 12, province 3,
 * city 0.8. Longitude wraps into [-180, 180); latitude clamps to
 * +/-85 (the adapter's own RM-AD-CAMERA-BAD-CENTER check stays the
 * authority — this layer never hands it an out-of-bounds centre).
 *
 * THE KEYBOARD (AUTO-047 — keyboard is a first-class input): Arrow keys
 * pan by one PAN_STEP_PX step (100 px); "+" / "=" zoom in; "-" / "_"
 * zoom out. Anything else is a typed refusal (UIX-MAP-NAV-KEY) — the
 * host filters which key events reach the module, and an unhandled key
 * is NEVER a silent no-op (CS-09).
 *
 * FAILURE DISCIPLINE (CS-09): every rejection is a typed
 * MapNavigationRefusal (UIX-MAP-NAV-*) and state transitions are ATOMIC
 * (a refused action leaves the camera state byte-identical; a valid
 * action commits one frozen successor and dispatches exactly one
 * setCamera call).
 *
 * DETERMINISM: no clock, no randomness, no DOM — the module is a pure
 * input->camera translation over the injected map port (the React/DOM
 * event wiring belongs to the component waves; `import type` keeps this
 * module engine-free at runtime — the boundary matrix allows
 * ui -> render-map, and a type-only import resolves nothing at runtime).
 *
 * RELATIONSHIP TO THE DESKTOP EDGE (WBS-008058, wave 13): the desktop
 * app's keyboard-camera.ts is the EDGE wiring — DOM keydown listening
 * with CALLER-OWNED pan steps (edge-owned interaction parameters,
 * nothing defaults inside). THIS module is the UIX package's own input
 * translation for the shell (the spec's ownership table: camera input
 * is UIX territory) with the COMMITTED proposed scales below (the same
 * discipline as the shell layout constants of WBS-038039: frozen,
 * documented, test-locked). The desktop edge will delegate here when
 * the shell wiring wave lands; until then both keep their own roles.
 */

import type { CameraSpec, LonLat } from "@farmandeh/render-map/src/index.ts";

/** The typed refusal (CS-09) — every rejection carries a stable code. */
export type MapNavigationRefusalCode =
  | "UIX-MAP-NAV-OPTIONS" // invalid construction options
  | "UIX-MAP-NAV-ZOOM-MAX" // zoomIn at the city class (4) — the ladder top
  | "UIX-MAP-NAV-ZOOM-MIN" // zoomOut at the world class (1) — the ladder bottom
  | "UIX-MAP-NAV-PAN" // a pan with non-finite pixel deltas
  | "UIX-MAP-NAV-KEY"; // a keyboard event this module does not handle

export class MapNavigationRefusal extends Error {
  readonly code: MapNavigationRefusalCode;
  constructor(code: MapNavigationRefusalCode, message: string) {
    super(message);
    this.name = "MapNavigationRefusal";
    this.code = code;
  }
}

/** The GEO zoom classes (GEO#zoom-transitions; the class ladder 1..4). */
export const ZOOM_CLASSES = [1, 2, 3, 4] as const;
export type ZoomClass = (typeof ZOOM_CLASSES)[number];

/** The tier names of the zoom classes (world/regional/province/city). */
export const ZOOM_CLASS_TIERS: Readonly<Record<ZoomClass, "world" | "regional" | "province" | "city">> = Object.freeze({
  1: "world",
  2: "regional",
  3: "province",
  4: "city",
});

/**
 * The pan scales — degrees per 100 px per zoom class (proposed, frozen;
 * see the header for the band-consistency rationale).
 */
export const PAN_DEGREES_PER_100PX: Readonly<Record<ZoomClass, number>> = Object.freeze({
  1: 40,
  2: 12,
  3: 3,
  4: 0.8,
});

/** The keyboard pan step (px — proposed, frozen). */
export const PAN_STEP_PX = 100;

/** The latitude travel clamp (WGS84 sane bounds — the poles are unmappable). */
export const LATITUDE_LIMIT = 85;

/** The keys this module handles (everything else is a typed refusal). */
export const HANDLED_KEYS = [
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "+",
  "=",
  "-",
  "_",
] as const;
export type HandledKey = (typeof HANDLED_KEYS)[number];

/** The minimal map port this controller needs (the RenderMap camera cut). */
export interface MapCameraPort {
  setCamera(camera: CameraSpec): void;
}

/** The frozen camera state the controller tracks. */
export interface NavigationState {
  readonly center: LonLat;
  readonly zoom: ZoomClass;
}

/** The controller handle. */
export interface MapNavigation {
  /** The current camera state (a frozen mirror of the last dispatch). */
  getState(): NavigationState;
  /** Mouse pan: pixel delta (dx right, dy down). */
  panByPixels(dx: number, dy: number): void;
  /** Zoom one class toward the city tier (refuses at 4). */
  zoomIn(): void;
  /** Zoom one class toward the world tier (refuses at 1). */
  zoomOut(): void;
  /** One keyboard event: arrows pan, +/- zoom (refuses unknown keys). */
  onKey(key: string): void;
  /** How many setCamera dispatches this controller has made. */
  readonly dispatchCount: number;
}

function wrapLongitude(lon: number): number {
  let wrapped = lon;
  while (wrapped >= 180) wrapped -= 360;
  while (wrapped < -180) wrapped += 360;
  return wrapped;
}

function clampLatitude(lat: number): number {
  if (lat > LATITUDE_LIMIT) return LATITUDE_LIMIT;
  if (lat < -LATITUDE_LIMIT) return -LATITUDE_LIMIT;
  return lat;
}

/**
 * Create the navigation controller over a map camera port. The initial
 * centre must be inside the WGS84 sane band and the initial zoom a class
 * of the ladder (1..4) — otherwise the construction refuses with
 * UIX-MAP-NAV-OPTIONS and no controller exists.
 */
export function createMapNavigation(options: {
  map: MapCameraPort;
  initialCenter: LonLat;
  initialZoom: ZoomClass;
}): MapNavigation {
  if (typeof options !== "object" || options === null) {
    throw new MapNavigationRefusal("UIX-MAP-NAV-OPTIONS", "the navigation options must be an object");
  }
  if (typeof options.map !== "object" || options.map === null || typeof options.map.setCamera !== "function") {
    throw new MapNavigationRefusal("UIX-MAP-NAV-OPTIONS", "the navigation controller needs a map port with setCamera");
  }
  const { lon, lat } = options.initialCenter;
  if (
    typeof lon !== "number" ||
    !Number.isFinite(lon) ||
    lon < -180 ||
    lon >= 180 ||
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    lat < -LATITUDE_LIMIT ||
    lat > LATITUDE_LIMIT
  ) {
    throw new MapNavigationRefusal(
      "UIX-MAP-NAV-OPTIONS",
      `initialCenter must be a finite WGS84 centre (lon in [-180,180), lat in [-${LATITUDE_LIMIT},${LATITUDE_LIMIT}]), got lon=${String(lon)} lat=${String(lat)}`,
    );
  }
  if (!ZOOM_CLASSES.includes(options.initialZoom)) {
    throw new MapNavigationRefusal(
      "UIX-MAP-NAV-OPTIONS",
      `initialZoom must be one of the GEO zoom classes ${ZOOM_CLASSES.join("/")}, got ${String(options.initialZoom)}`,
    );
  }

  let state: NavigationState = Object.freeze({
    center: Object.freeze({ lon: wrapLongitude(lon), lat: clampLatitude(lat) }),
    zoom: options.initialZoom,
  });
  let dispatchCount = 0;

  function dispatch(next: NavigationState): void {
    state = Object.freeze({
      center: Object.freeze({ ...next.center }),
      zoom: next.zoom,
    });
    const camera: CameraSpec = {
      center: { lon: state.center.lon, lat: state.center.lat },
      zoom: state.zoom,
      animateMs: 0,
    };
    options.map.setCamera(camera);
    dispatchCount += 1;
  }

  function pan(dxPx: number, dyPx: number): void {
    if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx)) {
      throw new MapNavigationRefusal(
        "UIX-MAP-NAV-PAN",
        `pan deltas must be finite numbers, got dx=${String(dxPx)} dy=${String(dyPx)}`,
      );
    }
    const scale = PAN_DEGREES_PER_100PX[state.zoom] / 100;
    dispatch({
      center: {
        lon: wrapLongitude(state.center.lon + dxPx * scale),
        lat: clampLatitude(state.center.lat - dyPx * scale),
      },
      zoom: state.zoom,
    });
  }

  function zoomIn(): void {
    if (state.zoom === 4) {
      throw new MapNavigationRefusal("UIX-MAP-NAV-ZOOM-MAX", "zoomIn(): already at the city class (4) — the ladder top");
    }
    dispatch({ center: state.center, zoom: (state.zoom + 1) as ZoomClass });
  }

  function zoomOut(): void {
    if (state.zoom === 1) {
      throw new MapNavigationRefusal("UIX-MAP-NAV-ZOOM-MIN", "zoomOut(): already at the world class (1) — the ladder bottom");
    }
    dispatch({ center: state.center, zoom: (state.zoom - 1) as ZoomClass });
  }

  function onKey(key: string): void {
    if (typeof key !== "string") {
      throw new MapNavigationRefusal("UIX-MAP-NAV-KEY", `a keyboard event needs a string key, got ${JSON.stringify(key)}`);
    }
    switch (key) {
      case "ArrowUp":
        return pan(0, -PAN_STEP_PX);
      case "ArrowDown":
        return pan(0, PAN_STEP_PX);
      case "ArrowLeft":
        return pan(-PAN_STEP_PX, 0);
      case "ArrowRight":
        return pan(PAN_STEP_PX, 0);
      case "+":
      case "=":
        return zoomIn();
      case "-":
      case "_":
        return zoomOut();
      default:
        throw new MapNavigationRefusal(
          "UIX-MAP-NAV-KEY",
          `unhandled key ${JSON.stringify(key)} (handled: ${HANDLED_KEYS.join(", ")})`,
        );
    }
  }

  return {
    get dispatchCount() {
      return dispatchCount;
    },
    getState() {
      return state;
    },
    panByPixels(dx, dy) {
      pan(dx, dy);
    },
    zoomIn,
    zoomOut,
    onKey,
  };
}
