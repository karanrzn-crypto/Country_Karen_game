/**
 * @tst-id TC-0448
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008058
 * @tst-wbs WBS-008058
 * @tst-owner GEO
 * @tst-status active
 *
 * The KEYBOARD camera path (WBS-008058 acceptance) — the second of the
 * two required input paths, over a recording fake of the adapter's
 * setCamera/on surface and a structural keydown target:
 *
 *  - the five documented keys do exactly one thing each: arrows pan by
 *    the CURRENT class's step (clamped to the WGS84 bounds), +/= and -/_
 *    step the zoom class (clamped 1..4), Home jumps to the initial
 *    camera;
 *  - the camera state follows the adapter's camera-changed payloads — a
 *    pointer move and a keyboard move interleave on ONE truth;
 *  - modifier combos are the shell's, not the map's (ignored); unknown
 *    keys are ignored; the animation length is forwarded in every move;
 *  - a misconfigured controller is the silent controller: zero moves,
 *    zero throws; dispose stops the listener; movesIssued counts.
 */
import { describe, expect, it } from "vitest";
import { createKeyboardCameraController, type KeyboardEventLike, type KeyboardEventTargetLike } from "../src/map/index.ts";
import type { CameraSpec } from "@farmandeh/render-map/src/index.ts";

// ---- the fakes --------------------------------------------------------------------------

class FakeMapSurface {
  public readonly cameras: CameraSpec[] = [];
  public cameraHandlers: Array<(event: { type: string; center?: { lon: number; lat: number }; zoom?: number }) => void> = [];

  setCamera(camera: CameraSpec): void {
    this.cameras.push(camera);
  }

  on(_event: "camera-changed", handler: (event: { type: string; center?: { lon: number; lat: number }; zoom?: number }) => void): () => void {
    this.cameraHandlers.push(handler);
    return () => {
      this.cameraHandlers = this.cameraHandlers.filter((h) => h !== handler);
    };
  }

  /** test helper: the adapter published a settled camera */
  publish(center: { lon: number; lat: number }, zoomClass: number): void {
    for (const handler of [...this.cameraHandlers]) {
      handler({ type: "camera-changed", center, zoom: zoomClass });
    }
  }
}

class FakeTarget implements KeyboardEventTargetLike {
  public listeners: Array<(event: KeyboardEventLike) => void> = [];

  addEventListener(_type: "keydown", listener: (event: KeyboardEventLike) => void): void {
    this.listeners.push(listener);
  }

  removeEventListener(_type: "keydown", listener: (event: KeyboardEventLike) => void): void {
    this.listeners = this.listeners.filter((l) => l !== listener);
  }

  /** test helper: press a key */
  press(key: string, modifiers: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {}): void {
    for (const listener of [...this.listeners]) {
      listener({ key, ctrlKey: modifiers.ctrl === true, metaKey: modifiers.meta === true, altKey: modifiers.alt === true });
    }
  }
}

const PAN_STEPS = { c1: 60, c2: 20, c3: 6, c4: 2 };
const INITIAL = { center: { lon: 0, lat: 0 }, zoom: 1 };

function makeController(overrides: Partial<Parameters<typeof createKeyboardCameraController>[0]> = {}) {
  const map = new FakeMapSurface();
  const target = new FakeTarget();
  const controller = createKeyboardCameraController({
    map,
    target,
    panDegByClass: PAN_STEPS,
    animateMs: 120,
    initialCamera: INITIAL,
    ...overrides,
  });
  return { map, target, controller };
}

// ---- the suite ---------------------------------------------------------------------------

describe("TC-0448d keyboard-camera — the keyboard input path", () => {
  it("the four arrows pan by the current class step (class 1 = 60 degrees)", () => {
    const { target, map } = makeController();
    // a settle between the presses pins the base at the origin, so every
    // direction is measured on its own (the compound semantics are locked
    // by the auto-repeat test below)
    target.press("ArrowLeft");
    map.publish({ lon: -60, lat: 0 }, 1);
    target.press("ArrowRight");
    map.publish({ lon: 0, lat: 0 }, 1);
    target.press("ArrowDown");
    map.publish({ lon: 0, lat: -60 }, 1);
    target.press("ArrowUp");
    expect(map.cameras.map((c) => c.center)).toEqual([
      { lon: -60, lat: 0 },
      { lon: 0, lat: 0 },
      { lon: 0, lat: -60 },
      { lon: 0, lat: 0 },
    ]);
    expect(map.cameras.every((c) => c.zoom === 1 && c.animateMs === 120)).toBe(true);
  });

  it("the pan step follows the CURRENT class after camera-changed payloads (one truth for both input paths)", () => {
    const { target, map } = makeController();
    // a pointer move settled the camera over Tehran at province class 3
    map.publish({ lon: 51.4044, lat: 35.6892 }, 3);
    target.press("ArrowLeft");
    const last = map.cameras[map.cameras.length - 1]!;
    expect(last.center).toEqual({ lon: 51.4044 - 6, lat: 35.6892 });
    expect(last.zoom).toBe(3);
  });

  it("clamps pan moves to the WGS84 degree bounds on the moving axis only", () => {
    const { target, map } = makeController();
    map.publish({ lon: 170, lat: 80 }, 1);
    target.press("ArrowRight");
    target.press("ArrowUp");
    expect(map.cameras.map((c) => c.center)).toEqual([
      { lon: 180, lat: 80 },
      { lon: 180, lat: 90 },
    ]);
  });

  it("+ and = zoom one class in, - and _ zoom one class out", () => {
    const { target, map } = makeController();
    target.press("+");
    target.press("=");
    target.press("-");
    target.press("_");
    expect(map.cameras.map((c) => c.zoom)).toEqual([2, 3, 2, 1]);
    // zoom keeps the tracked centre
    expect(map.cameras.every((c) => c.center.lon === 0 && c.center.lat === 0)).toBe(true);
  });

  it("zoom steps clamp at the class domain edges (no move at 1 or 4)", () => {
    const { target, map } = makeController();
    target.press("-"); // at class 1 — nothing to do
    expect(map.cameras.length).toBe(0);
    map.publish({ lon: 0, lat: 0 }, 4);
    target.press("+"); // at class 4 — nothing to do
    expect(map.cameras.length).toBe(0);
    target.press("-"); // 4 -> 3 issues
    expect(map.cameras.map((c) => c.zoom)).toEqual([3]);
  });

  it("Home jumps back to the initial camera", () => {
    const { target, map } = makeController();
    map.publish({ lon: 120, lat: -45 }, 4);
    target.press("Home");
    expect(map.cameras).toEqual([{ center: { lon: 0, lat: 0 }, zoom: 1, animateMs: 120 }]);
  });

  it("modifier combos and unknown keys are ignored (the shell owns them)", () => {
    const { target, map } = makeController();
    target.press("ArrowLeft", { ctrl: true });
    target.press("ArrowLeft", { meta: true });
    target.press("ArrowLeft", { alt: true });
    target.press("q");
    target.press("Enter");
    expect(map.cameras.length).toBe(0);
  });

  it("key auto-repeat is safe: fresh deltas from the last settled camera, no compounding", () => {
    const { target, map } = makeController();
    map.publish({ lon: 0, lat: 0 }, 1);
    target.press("ArrowRight");
    target.press("ArrowRight"); // auto-repeat — still +60 from the TRACKED (unsettled) camera
    expect(map.cameras.map((c) => c.center.lon)).toEqual([60, 120]);
    // the engine settles at 120 — the next press starts from there
    map.publish({ lon: 120, lat: 0 }, 1);
    target.press("ArrowRight");
    expect(map.cameras[map.cameras.length - 1]!.center.lon).toBe(180);
  });

  it("a misconfigured controller is the silent controller (zero moves, zero throws)", () => {
    for (const bad of [
      { panDegByClass: { c1: 60, c2: 0, c3: 6, c4: 2 }, animateMs: 120, initialCamera: INITIAL },
      { panDegByClass: { c1: 60, c2: 20, c3: 6 }, animateMs: 120, initialCamera: INITIAL },
      { panDegByClass: PAN_STEPS, animateMs: -5, initialCamera: INITIAL },
      { panDegByClass: PAN_STEPS, animateMs: 120, initialCamera: { center: { lon: 0, lat: 0 }, zoom: 9 } },
    ]) {
      const map = new FakeMapSurface();
      const target = new FakeTarget();
      const controller = createKeyboardCameraController({ map, target, ...(bad as object) } as never);
      target.press("ArrowLeft");
      target.press("+");
      expect(controller.movesIssued()).toBe(0);
      expect(map.cameras.length).toBe(0);
    }
  });

  it("dispose stops listening (idempotent) and movesIssued counts issued moves", () => {
    const { target, map, controller } = makeController();
    target.press("ArrowLeft");
    expect(controller.movesIssued()).toBe(1);
    controller.dispose();
    controller.dispose();
    target.press("ArrowLeft");
    expect(controller.movesIssued()).toBe(1);
    expect(map.cameras.length).toBe(1);
  });
});
