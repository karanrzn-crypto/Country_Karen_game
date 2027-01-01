/**
 * packages/ui/tests/map-navigation.test.ts — TC-0460: the map
 * pan/zoom/keyboard navigation controller (WBS-038049, UIX#Inputs,
 * AUTO-047, GEO#zoom-transitions).
 *
 * THE ACCEPTANCE (the task's own words):
 *   1. "Pan, zoom in and zoom out each respond in 100 ms or less
 *      (proposed) in 95 of 100 scripted inputs" — 100 SEEDED scripted
 *      inputs (a mixed pan/zoom-in/zoom-out script); the latency of each
 *      handler dispatch is measured around the synchronous call (the
 *      dispatch->setCamera path); at least 95 of 100 stay <= 100 ms.
 *   2. "Keyboard reaches the world, province and city zoom levels" —
 *      from the world class the "+" key walks the ladder to province
 *      (3) and city (4) and "-" walks back to world (1); the arrow keys
 *      pan at every rung.
 *
 * Plus the contract locks: the zoom ladder refusals at both ends, the
 * unknown-key refusal, the pan arithmetic (the class scales, the
 * longitude wrap, the latitude clamp), the WGS84 centre bounds, the
 * dispatch counting, and the frozen state records.
 */
import { describe, expect, it } from "vitest";
import {
  LATITUDE_LIMIT,
  MapNavigationRefusal,
  PAN_DEGREES_PER_100PX,
  PAN_STEP_PX,
  ZOOM_CLASS_TIERS,
  createMapNavigation,
  type NavigationState,
} from "../src/map/navigation.ts";
import type { CameraSpec } from "@farmandeh/render-map/src/index.ts";
import { createSeededPrng, deriveSeed, logSeed } from "@farmandeh/test-utils";

const DEFAULT_SEED_BASE = 20260102;
const SUITE_SEED = deriveSeed(DEFAULT_SEED_BASE, "TC-0460-map-navigation");
logSeed("TC-0460", SUITE_SEED);

// ------------------------------------------------------------- helpers

interface SpyMap {
  cameras: CameraSpec[];
  setCamera(camera: CameraSpec): void;
}

function spyMap(): SpyMap {
  return {
    cameras: [],
    setCamera(camera: CameraSpec) {
      this.cameras.push(camera);
    },
  };
}

/** Catch a typed refusal and return its code (the wave-19 assertion pattern). */
function refusalOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && "code" in error) return (error as { code: string }).code;
    throw error;
  }
  throw new Error("expected a typed refusal");
}

// ------------------------------------------------------------- the suite

describe("TC-0460 — the map navigation controller (WBS-038049)", () => {
  it("case 1 — pan, zoom in and zoom out each respond <= 100 ms in >= 95 of 100 scripted inputs", () => {
    const prng = createSeededPrng(SUITE_SEED);
    const map = spyMap();
    const nav = createMapNavigation({ map, initialCenter: { lon: 51.4, lat: 35.7 }, initialZoom: 2 });
    let withinBudget = 0;
    const budgetMs = 100;
    for (let input = 0; input < 100; input += 1) {
      const kind = prng.int(3);
      const t0 = performance.now();
      if (kind === 0) {
        nav.panByPixels((prng.next() - 0.5) * 600, (prng.next() - 0.5) * 400);
      } else if (kind === 1) {
        try {
          nav.zoomIn();
        } catch (error) {
          if (!(error instanceof MapNavigationRefusal)) throw error; // ladder ends are legal refusals
        }
      } else {
        try {
          nav.zoomOut();
        } catch (error) {
          if (!(error instanceof MapNavigationRefusal)) throw error;
        }
      }
      const elapsed = performance.now() - t0;
      if (elapsed <= budgetMs) withinBudget += 1;
      // every dispatch landed on the map port (the response happened)
      expect(map.cameras.length).toBe(nav.dispatchCount);
    }
    expect(withinBudget).toBeGreaterThanOrEqual(95);
    expect(map.cameras.length).toBeGreaterThan(0);
    // every dispatched camera is a legal CameraSpec (jump, no animation)
    for (const camera of map.cameras) {
      expect(camera.animateMs).toBe(0);
      expect(camera.zoom).toBeGreaterThanOrEqual(1);
      expect(camera.zoom).toBeLessThanOrEqual(4);
      expect(camera.center.lon).toBeGreaterThanOrEqual(-180);
      expect(camera.center.lon).toBeLessThan(180);
      expect(camera.center.lat).toBeGreaterThanOrEqual(-LATITUDE_LIMIT);
      expect(camera.center.lat).toBeLessThanOrEqual(LATITUDE_LIMIT);
    }
  });

  it("case 2 — the keyboard reaches the world, province and city zoom levels", () => {
    const map = spyMap();
    const nav = createMapNavigation({ map, initialCenter: { lon: 0, lat: 0 }, initialZoom: 1 });
    expect(nav.getState().zoom).toBe(1);
    expect(ZOOM_CLASS_TIERS[1]).toBe("world");
    // "+" walks the ladder: world -> regional -> province -> city
    nav.onKey("+");
    expect(nav.getState().zoom).toBe(2);
    nav.onKey("=");
    expect(nav.getState().zoom).toBe(3);
    expect(ZOOM_CLASS_TIERS[3]).toBe("province");
    nav.onKey("+");
    expect(nav.getState().zoom).toBe(4);
    expect(ZOOM_CLASS_TIERS[4]).toBe("city");
    // the ladder top refuses
    expect(refusalOf(() => nav.onKey("+"))).toBe("UIX-MAP-NAV-ZOOM-MAX");
    // "-" walks back to the world tier
    nav.onKey("-");
    expect(nav.getState().zoom).toBe(3);
    nav.onKey("_");
    expect(nav.getState().zoom).toBe(2);
    nav.onKey("-");
    expect(nav.getState().zoom).toBe(1);
    expect(ZOOM_CLASS_TIERS[nav.getState().zoom]).toBe("world");
    expect(refusalOf(() => nav.onKey("-"))).toBe("UIX-MAP-NAV-ZOOM-MIN");
    // arrow keys pan at every rung of the ladder
    for (const zoom of [1, 2, 3, 4] as const) {
      const local = createMapNavigation({ map, initialCenter: { lon: 0, lat: 0 }, initialZoom: zoom });
      const before: NavigationState = local.getState();
      local.onKey("ArrowRight");
      const after: NavigationState = local.getState();
      expect(after.zoom).toBe(zoom);
      const stepDeg = (PAN_STEP_PX / 100) * PAN_DEGREES_PER_100PX[zoom];
      expect(after.center.lon).toBeCloseTo(before.center.lon + stepDeg, 10);
      local.onKey("ArrowDown");
      expect(local.getState().center.lat).toBeCloseTo(before.center.lat - stepDeg, 10);
    }
  });

  it("case 3 — the pan arithmetic: class scales, longitude wrap, latitude clamp", () => {
    const map = spyMap();
    // longitude wraps across the antimeridian
    const nav = createMapNavigation({ map, initialCenter: { lon: 179.5, lat: 0 }, initialZoom: 1 });
    nav.panByPixels(PAN_STEP_PX, 0); // +40 degrees at the world class
    expect(nav.getState().center.lon).toBeCloseTo(-140.5, 10);
    // latitude clamps at the travel limit
    const north = createMapNavigation({ map, initialCenter: { lon: 0, lat: 80 }, initialZoom: 1 });
    north.panByPixels(0, -PAN_STEP_PX); // +40 degrees northward
    expect(north.getState().center.lat).toBe(LATITUDE_LIMIT);
    // the class scale shrinks down the ladder (city pan is 50x finer)
    const world = createMapNavigation({ map, initialCenter: { lon: 0, lat: 0 }, initialZoom: 1 });
    const city = createMapNavigation({ map, initialCenter: { lon: 0, lat: 0 }, initialZoom: 4 });
    world.panByPixels(100, 0);
    city.panByPixels(100, 0);
    expect(world.getState().center.lon).toBeCloseTo(40, 10);
    expect(city.getState().center.lon).toBeCloseTo(0.8, 10);
    // a non-finite pan refuses and changes nothing
    const before = city.getState();
    expect(refusalOf(() => city.panByPixels(Number.NaN, 0))).toBe("UIX-MAP-NAV-PAN");
    expect(city.getState()).toEqual(before);
  });

  it("case 4 — the typed refusals: unknown keys, bad options", () => {
    const map = spyMap();
    const nav = createMapNavigation({ map, initialCenter: { lon: 0, lat: 0 }, initialZoom: 2 });
    expect(() => nav.onKey("a")).toThrowError(MapNavigationRefusal);
    try {
      nav.onKey("Escape");
    } catch (error) {
      expect((error as MapNavigationRefusal).code).toBe("UIX-MAP-NAV-KEY");
    }
    // construction refusals
    expect(
      refusalOf(() => createMapNavigation({ map, initialCenter: { lon: 180, lat: 0 }, initialZoom: 1 })),
    ).toBe("UIX-MAP-NAV-OPTIONS");
    expect(
      refusalOf(() => createMapNavigation({ map, initialCenter: { lon: 0, lat: 90 }, initialZoom: 1 })),
    ).toBe("UIX-MAP-NAV-OPTIONS");
    expect(
      refusalOf(() => createMapNavigation({ map, initialCenter: { lon: 0, lat: 0 }, initialZoom: 5 as never })),
    ).toBe("UIX-MAP-NAV-OPTIONS");
    expect(
      refusalOf(() =>
        createMapNavigation({ map: {} as never, initialCenter: { lon: 0, lat: 0 }, initialZoom: 1 }),
      ),
    ).toBe("UIX-MAP-NAV-OPTIONS");
  });

  it("case 5 — the state mirror is frozen and the initial dispatch count is zero", () => {
    const map = spyMap();
    const nav = createMapNavigation({ map, initialCenter: { lon: -122.4, lat: 47.6 }, initialZoom: 3 });
    // constructing does NOT dispatch (the shell renders the initial camera itself)
    expect(nav.dispatchCount).toBe(0);
    expect(map.cameras.length).toBe(0);
    expect(nav.getState()).toEqual({ center: { lon: -122.4, lat: 47.6 }, zoom: 3 });
    nav.zoomIn();
    expect(nav.dispatchCount).toBe(1);
    const state = nav.getState();
    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state.center)).toBe(true);
    // the dispatched camera equals the tracked state
    expect(map.cameras[0]).toEqual({ center: { lon: -122.4, lat: 47.6 }, zoom: 4, animateMs: 0 });
  });
});
