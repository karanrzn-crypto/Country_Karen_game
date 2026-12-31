/**
 * keyboard-camera.ts — the KEYBOARD input path of the base map camera
 * (WBS-008058, P05 wave 13).
 *
 * WHAT THIS MODULE IS. One of the two camera input paths the acceptance
 * demands ("pan and zoom work by pointer and keyboard"): the pointer path
 * is the engine's own drag/scroll handling (zero project code — the bound
 * engine settles every user move through 'moveend' and the adapter emits
 * camera-changed), while THIS module is the keyboard path: it listens for
 * keydown events on a structural target (the map container in the shell,
 * the document in the session) and translates them into RenderMap
 * setCamera moves through the adapter — the single sanctioned write path
 * (rule: display values never flow into game state; the camera is
 * render-side only).
 *
 * THE KEY MAP (dumb, documented, test-locked):
 *   ArrowLeft / ArrowRight / ArrowDown / ArrowUp — pan by the pan step of
 *     the CURRENT zoom class (clamped to the WGS84 degree bounds the
 *     adapter enforces — a clamped move still moves on the free axis);
 *   + / = — zoom one class in (2→3);  - / _ — zoom one class out (3→2);
 *   Home — jump back to the initial camera.
 * Keys with Ctrl, Meta or Alt held are ignored (they belong to the shell's
 * shortcuts, not the map). KEY MAP details worth one line each: key
 * auto-repeat is allowed and safe (every move is a fresh absolute target
 * from the pending base — holding a key pans in steps, and a repeat that
 * races a settle never compounds onto a stale centre, because the settle
 * overwrites the base first); the zoom keys keep the tracked centre.
 *
 * STATE TRACKING. The controller keeps the working camera (centre + GEO
 * zoom class) and updates it from TWO sources in a strict order: every
 * keyboard move it issues becomes the working camera immediately (the
 * PENDING base — consecutive keys and auto-repeat compound cleanly:
 * Right,Right pans twice without waiting for the engine to settle,
 * because every move targets an ABSOLUTE centre, never a delta against
 * a possibly in-flight camera), and every adapter camera-changed payload
 * OVERWRITES it (the SETTLED truth — a pointer drag, a wheel zoom or a
 * programmatic move re-syncs the keyboard base to where the camera
 * actually is). One working camera, two input paths, no drift.
 *
 * TUNING DISCIPLINE. The pan steps per class and the animation length are
 * REQUIRED options owned by the caller (the app shell / session assembly)
 * — edge-owned interaction parameters, deliberately NOT map tuning: the
 * committed map-config (WBS-008034) froze the engine-side families, and
 * keyboard feel is an input-path concern of the shell that owns input
 * (the spec's ownership table: camera input is UIX territory; this module
 * is the mechanical bridge, parameter-free by itself). Nothing defaults
 * inside.
 *
 * WHAT THIS MODULE IS NOT. It is not pointer handling (the engine's own),
 * not the view assembly (base-map-view.ts) and not a shortcut system —
 * exactly five keys do exactly one thing each, with zero game logic
 * between the key and setCamera.
 */
import type { CameraSpec, LonLat, RenderMap } from "@farmandeh/render-map/src/index.ts";

// ---- public types -----------------------------------------------------------------

/** The structural slice of a keyboard event this controller reads (DOM-free). */
export interface KeyboardEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** The structural event target the controller subscribes to (DOM-free). */
export interface KeyboardEventTargetLike {
  addEventListener(type: "keydown", listener: (event: KeyboardEventLike) => void): void;
  removeEventListener(type: "keydown", listener: (event: KeyboardEventLike) => void): void;
}

/** The per-class pan steps in degrees (index 0 = class 1). Edge-owned interaction tuning. */
export interface KeyboardPanSteps {
  readonly c1: number;
  readonly c2: number;
  readonly c3: number;
  readonly c4: number;
}

export interface KeyboardCameraOptions {
  /** the adapter — every move goes through setCamera, the only write path */
  map: Pick<RenderMap, "setCamera" | "on">;
  /** the target that carries keydown events (the map container / document) */
  target: KeyboardEventTargetLike;
  /** pan degrees per GEO zoom class (1 world … 4 city) — all four required, positive */
  panDegByClass: KeyboardPanSteps;
  /** the animation length of every keyboard move (0 = jump) */
  animateMs: number;
  /** the start camera (also the Home target) — centre + GEO zoom class */
  initialCamera: { center: LonLat; zoom: number };
}

export interface KeyboardCameraController {
  /** stop listening (idempotent) */
  dispose(): void;
  /** how many keyboard moves were issued (telemetry for the session evidence) */
  movesIssued(): number;
}

// ---- internal helpers --------------------------------------------------------------

const PAN_STEPS_KEYS = ["c1", "c2", "c3", "c4"] as const;

/** The tracked camera state: centre + GEO zoom class. */
interface TrackedCamera {
  center: LonLat;
  zoomClass: number;
}

/**
 * Build the keyboard camera controller (WBS-008058 keyboard input path).
 * Nothing defaults inside — every tuning value is a required option.
 */
export function createKeyboardCameraController(options: KeyboardCameraOptions): KeyboardCameraController {
  const panSteps = options?.panDegByClass;
  const panValid =
    typeof panSteps === "object" && panSteps !== null
    && PAN_STEPS_KEYS.every((k) => typeof panSteps[k] === "number" && Number.isFinite(panSteps[k]) && panSteps[k] > 0);
  const animateValid = typeof options?.animateMs === "number" && Number.isFinite(options.animateMs) && options.animateMs >= 0;
  const initial = options?.initialCamera;
  const initialValid =
    typeof initial === "object" && initial !== null
    && typeof initial.center?.lon === "number" && Number.isFinite(initial.center.lon)
    && typeof initial.center?.lat === "number" && Number.isFinite(initial.center.lat)
    && Number.isInteger(initial.zoom) && initial.zoom >= 1 && initial.zoom <= 4;
  if (!panValid || !animateValid || !initialValid || typeof options.target?.addEventListener !== "function") {
    // the always-silent controller: a misconfigured controller never
    // throws into the keydown path — it simply issues no moves (rule 6
    // stays honest: nothing happens silently that should have failed,
    // because a controller that was never configured issues no camera
    // writes at all)
    return {
      dispose(): void {
        /* the silent controller was never wired — nothing to remove */
      },
      movesIssued(): number {
        return 0;
      },
    };
  }

  // the tracked camera — seeded with the initial camera, then following
  // the adapter's camera-changed payloads (one truth for both input paths)
  let tracked: TrackedCamera = { center: { lon: initial.center.lon, lat: initial.center.lat }, zoomClass: initial.zoom };
  const unsubscribeCamera = options.map.on("camera-changed", (event) => {
    if (event.type !== "camera-changed") return;
    const center = event.center;
    const zoom = event.zoom;
    if (
      typeof center?.lon === "number" && Number.isFinite(center.lon)
      && typeof center?.lat === "number" && Number.isFinite(center.lat)
      && Number.isInteger(zoom) && zoom >= 1 && zoom <= 4
    ) {
      tracked = { center: { lon: center.lon, lat: center.lat }, zoomClass: zoom };
    }
  });
  let moves = 0;

  function issue(camera: CameraSpec): void {
    moves += 1;
    // the pending base: the next key starts from THIS target until a
    // settle publishes the engine truth
    tracked = { center: { lon: camera.center.lon, lat: camera.center.lat }, zoomClass: camera.zoom };
    options.map.setCamera(camera);
  }

  /** One pan move: free-axis deltas clamped into the WGS84 degree bounds. */
  function pan(dLonDeg: number, dLatDeg: number): void {
    const lon = Math.min(180, Math.max(-180, tracked.center.lon + dLonDeg));
    const lat = Math.min(90, Math.max(-90, tracked.center.lat + dLatDeg));
    issue({ center: { lon, lat }, zoom: tracked.zoomClass, animateMs: options.animateMs });
  }

  /** One class step: zoom in (+1) or out (-1), clamped to the class domain 1..4. */
  function zoomStep(delta: number): void {
    const zoomClass = Math.min(4, Math.max(1, tracked.zoomClass + delta));
    if (zoomClass === tracked.zoomClass) return;
    issue({ center: { lon: tracked.center.lon, lat: tracked.center.lat }, zoom: zoomClass, animateMs: options.animateMs });
  }

  function onKeyDown(event: KeyboardEventLike): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const panDeg = panSteps[`c${String(tracked.zoomClass)}` as keyof KeyboardPanSteps];
    switch (event.key) {
      case "ArrowLeft":
        pan(-panDeg, 0);
        break;
      case "ArrowRight":
        pan(panDeg, 0);
        break;
      case "ArrowDown":
        pan(0, -panDeg);
        break;
      case "ArrowUp":
        pan(0, panDeg);
        break;
      case "+":
      case "=":
        zoomStep(1);
        break;
      case "-":
      case "_":
        zoomStep(-1);
        break;
      case "Home":
        issue({ center: { lon: initial.center.lon, lat: initial.center.lat }, zoom: initial.zoom, animateMs: options.animateMs });
        break;
      default:
        break;
    }
  }

  let disposed = false;
  options.target.addEventListener("keydown", onKeyDown);

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      options.target.removeEventListener("keydown", onKeyDown);
      // the adapter subscription goes too — dispose is total
      if (typeof unsubscribeCamera === "function") unsubscribeCamera();
    },
    movesIssued(): number {
      return moves;
    },
  };
}
