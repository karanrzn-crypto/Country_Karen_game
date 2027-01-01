/**
 * @tst-id TC-0449
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-008059
 * @tst-wbs WBS-008059
 * @tst-owner GEO
 * @tst-status active
 *
 * The zoom transition controller (WBS-008059 acceptance):
 *
 *  - 0 GAPS: a fine sweep over the whole committed continuous zoom
 *    domain maps every zoom to exactly one of the four zoom classes,
 *    in both sweep directions (upward = the base bands, downward =
 *    the hysteresis-extended bands);
 *  - IDENTITY: the province id of a fixed pick is identical across
 *    1,000 random zoom changes (seeded walk, seed logged) over four
 *    LOD tier geometries that share the feature ids — 1,000 of 1,000
 *    picks return the same stable id (GEO-R12: tiers are views);
 *  - HYSTERESIS: the dead band [boundary - 0.2, boundary) keeps the
 *    current tier at each of the three boundaries (arc 0.2 proposed,
 *    ASM-GEO-06) and a wider configured arc (0.5) widens the band;
 *  - RATE CAP: at most 4 applied tier switches in any 1,000 ms window
 *    (proposed) — the cap DEFERS the excess (never drops), reports
 *    deferred: true, keeps pendingSwitch in the snapshot, applies the
 *    deferred switch at the next update with window room, and a
 *    camera that moves back inside the deferral cancels it;
 *  - the hub discipline on tier-changed (subscription order over a
 *    snapshot, idempotent unsubscribe, mid-emit unsubscribe receives
 *    the in-flight event, mid-emit subscribe waits) and plain-data
 *    payloads (every payload survives a JSON round-trip);
 *  - typed refusals (RM-ZOOM-BAD-CONFIG / -ZOOM / -TIME / -HANDLER)
 *    with the refused-cache pattern: a misconfigured controller
 *    refuses onZoom and getSnapshot but keeps the event channel
 *    functional;
 *  - DETERMINISM: two controllers fed the same seeded sequence emit
 *    identical event streams.
 *
 * The WIRING is total on the committed tuning file: the five zoom
 * family values (min/max/worldMaxExclusive/regionalMaxExclusive/
 * provinceMaxExclusive) are read from data/geo/map-config.json
 * (WBS-008034) — no test-side duplicates. The hysteresis arc (0.2)
 * and the switch rate (4/second) are the ASM-GEO-06 proposals the
 * task text carries (P28 re-tunes by re-injecting).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createZoomController,
  pick,
  type PickingWorld,
  type PixelPoint,
  type TierChangeEvent,
  type ZoomClass,
  type ZoomControllerOptions,
} from "../src/index.ts";
import { createSeededPrng, deriveSeed, logSeed, DEFAULT_TEST_SEED } from "@farmandeh/test-utils";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DOC_PATH = join(REPO_ROOT, "data", "geo", "map-config.json");

interface ConfigParameter { value: number; unit: string }
interface CommittedZoomFamily {
  min: ConfigParameter;
  max: ConfigParameter;
  classBoundaries: {
    worldMaxExclusive: ConfigParameter;
    regionalMaxExclusive: ConfigParameter;
    provinceMaxExclusive: ConfigParameter;
  };
}

const zoomDoc = JSON.parse(readFileSync(DOC_PATH, "utf8")) as { zoom: CommittedZoomFamily };
const ZOOM_FAMILY = {
  min: zoomDoc.zoom.min.value,
  max: zoomDoc.zoom.max.value,
  worldMaxExclusive: zoomDoc.zoom.classBoundaries.worldMaxExclusive.value,
  regionalMaxExclusive: zoomDoc.zoom.classBoundaries.regionalMaxExclusive.value,
  provinceMaxExclusive: zoomDoc.zoom.classBoundaries.provinceMaxExclusive.value,
};
const HYSTERESIS = 0.2; // the ASM-GEO-06 proposal (task text)
const RATE = 4; // the ASM-GEO-06 proposal (task text)
const BOUNDARIES = [
  ZOOM_FAMILY.worldMaxExclusive,
  ZOOM_FAMILY.regionalMaxExclusive,
  ZOOM_FAMILY.provinceMaxExclusive,
];

function makeOptions(initialZoom: number): ZoomControllerOptions {
  return {
    bands: ZOOM_FAMILY,
    hysteresisZoomLevels: HYSTERESIS,
    maxSwitchesPerSecond: RATE,
    initialZoom,
  };
}

// ---- independent oracles (from the spec table, not from the module) ------------------

/** The base band class (the WBS-008020 selector): [min,b1) 1, [b1,b2) 2, [b2,b3) 3, [b3,max] 4. */
function baseClassOf(zoom: number): ZoomClass {
  if (zoom < ZOOM_FAMILY.worldMaxExclusive) return 1;
  if (zoom < ZOOM_FAMILY.regionalMaxExclusive) return 2;
  if (zoom < ZOOM_FAMILY.provinceMaxExclusive) return 3;
  return 4;
}

/** A class's band lower edge. */
function lowerEdgeOf(klass: ZoomClass): number {
  if (klass === 1) return ZOOM_FAMILY.min;
  if (klass === 2) return ZOOM_FAMILY.worldMaxExclusive;
  if (klass === 3) return ZOOM_FAMILY.regionalMaxExclusive;
  return ZOOM_FAMILY.provinceMaxExclusive;
}

/**
 * The expected class of a MONOTONIC DOWNWARD walk at zoom z: the largest
 * class whose hysteresis-extended lower edge (lower - h) still holds z.
 */
function descendingClassOf(zoom: number): ZoomClass {
  let expected: ZoomClass = 1;
  for (const klass of [2, 3, 4] as const) {
    if (zoom >= lowerEdgeOf(klass) - HYSTERESIS) expected = klass;
  }
  return expected;
}

/** Every applied-switch timestamp's 1,000 ms window holds at most RATE switches. */
function rateCapHolds(timestamps: number[]): boolean {
  for (const end of timestamps) {
    const inWindow = timestamps.filter((t) => t > end - 1000 && t <= end).length;
    if (inWindow > RATE) return false;
  }
  return true;
}

// ---- the four LOD tier worlds (same feature ids, coarser geometry per tier) ----------

/** A regular polygon ring (deterministic trigonometry — no randomness). */
function regularPolygon(cx: number, cy: number, radius: number, vertices: number): Array<PixelPoint> {
  const ring: Array<PixelPoint> = [];
  for (let i = 0; i < vertices; i++) {
    const angle = (2 * Math.PI * i) / vertices;
    ring.push({ x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
  }
  return ring;
}

/** The probe: the centre of province P-000042 — deep inside its ring at EVERY tier. */
const PROBE: PixelPoint = { x: 400, y: 300 };

function tierWorld(vertices: number): PickingWorld {
  return {
    dynamicSymbols: [],
    citySymbols: [],
    provinces: [
      { id: "P-000042", rings: [regularPolygon(400, 300, 150, vertices)], visible: true },
      { id: "P-000043", rings: [regularPolygon(900, 300, 120, vertices)], visible: true },
    ],
  };
}

/** Tier geometry per class: 6/12/24/40 vertices (world coarsest, city finest). */
const TIER_WORLDS: Record<ZoomClass, PickingWorld> = {
  1: tierWorld(6),
  2: tierWorld(12),
  3: tierWorld(24),
  4: tierWorld(40),
};

// ---- the suite -----------------------------------------------------------------------

describe("TC-0449 zoom transition controller (WBS-008059)", () => {
  it("selects the base tier of the construction camera and reports the initial snapshot", () => {
    for (const [zoom, expectedClass] of [
      [ZOOM_FAMILY.min, 1],
      [ZOOM_FAMILY.worldMaxExclusive - 0.001, 1],
      [ZOOM_FAMILY.worldMaxExclusive, 2],
      [ZOOM_FAMILY.regionalMaxExclusive, 3],
      [ZOOM_FAMILY.provinceMaxExclusive, 4],
      [ZOOM_FAMILY.max, 4],
    ] as const) {
      const controller = createZoomController(makeOptions(zoom));
      const result = controller.getSnapshot();
      expect(result.ok, `construction at zoom ${String(zoom)}`).toBe(true);
      if (result.ok) {
        expect(result.snapshot.zoomClass).toBe(expectedClass);
        expect(result.snapshot.tier).toBe(["world", "regional", "province", "city"][expectedClass - 1]);
        expect(result.snapshot.lastZoom).toBe(zoom);
        expect(result.snapshot.pendingSwitch).toBe(false);
        expect(result.snapshot.switchCount).toBe(0);
      }
    }
  });

  it("switches tiers across the four zoom classes with 0 gaps (upward sweep, every zoom in the domain)", () => {
    const controller = createZoomController(makeOptions(ZOOM_FAMILY.min));
    const seenClasses = [false, false, false, false];
    const step = 0.05;
    let t = 0;
    for (let zoom = ZOOM_FAMILY.min; zoom <= ZOOM_FAMILY.max + step / 2; zoom += step) {
      const clamped = Math.min(zoom, ZOOM_FAMILY.max);
      const result = controller.onZoom(clamped, t);
      t += 1;
      expect(result.ok, `zoom ${String(clamped)}`).toBe(true);
      if (result.ok) {
        expect(result.zoomClass, `zoom ${String(clamped)} — 0 gaps vs the base bands`).toBe(baseClassOf(clamped));
        seenClasses[result.zoomClass - 1] = true;
      }
    }
    expect(seenClasses).toEqual([true, true, true, true]);
  });

  it("holds the hysteresis-extended bands on the downward sweep with 0 gaps", () => {
    const controller = createZoomController(makeOptions(ZOOM_FAMILY.max));
    const seenClasses = [false, false, false, false];
    const step = 0.05;
    let t = 0;
    for (let zoom = ZOOM_FAMILY.max; zoom >= ZOOM_FAMILY.min - step / 2; zoom -= step) {
      const clamped = Math.max(zoom, ZOOM_FAMILY.min);
      const result = controller.onZoom(clamped, t);
      t += 1;
      if (result.ok) {
        expect(result.zoomClass, `zoom ${String(clamped)} — 0 gaps vs the hysteresis-extended bands`).toBe(descendingClassOf(clamped));
        seenClasses[result.zoomClass - 1] = true;
      }
    }
    expect(seenClasses).toEqual([true, true, true, true]);
  });

  it("keeps the current tier inside the 0.2 dead band at each boundary (the hysteresis arc)", () => {
    for (const boundary of BOUNDARIES) {
      const lowerClass = baseClassOf(boundary - 0.001);
      const upperClass = baseClassOf(boundary);
      const controller = createZoomController(makeOptions(boundary - 0.5));

      // approach from below: no switch before the boundary
      let result = controller.onZoom(boundary - 0.001, 0);
      expect(result.ok && result.zoomClass).toBe(lowerClass);

      // cross exactly at the boundary: the immediate up-switch (the row-1 rule)
      result = controller.onZoom(boundary, 1);
      expect(result.ok && result.switched).toBe(true);
      expect(result.ok && result.zoomClass).toBe(upperClass);

      // retreat INTO the dead band [boundary - 0.2, boundary): the tier holds
      result = controller.onZoom(boundary - HYSTERESIS, 2);
      expect(result.ok && result.switched).toBe(false);
      expect(result.ok && result.zoomClass).toBe(upperClass);

      // still inside at the band's very edge (equality holds — the switch needs strictly below)
      result = controller.onZoom(boundary - HYSTERESIS, 3);
      expect(result.ok && result.switched).toBe(false);
      expect(result.ok && result.zoomClass).toBe(upperClass);

      // retreat past the arc: the down-switch applies
      result = controller.onZoom(boundary - HYSTERESIS - 0.01, 4);
      expect(result.ok && result.switched).toBe(true);
      expect(result.ok && result.zoomClass).toBe(lowerClass);
    }
  });

  it("honours a wider configured hysteresis arc (0.5)", () => {
    const boundary = ZOOM_FAMILY.worldMaxExclusive;
    const controller = createZoomController({
      bands: ZOOM_FAMILY,
      hysteresisZoomLevels: 0.5,
      maxSwitchesPerSecond: RATE,
      initialZoom: boundary - 0.5,
    });
    let result = controller.onZoom(boundary, 0);
    expect(result.ok && result.switched).toBe(true);

    // 0.4 below the boundary is inside the 0.5 arc — the regional tier holds
    result = controller.onZoom(boundary - 0.4, 1);
    expect(result.ok && result.switched).toBe(false);
    expect(result.ok && result.zoomClass).toBe(2);

    // past the arc the switch back applies
    result = controller.onZoom(boundary - 0.51, 2);
    expect(result.ok && result.switched).toBe(true);
    expect(result.ok && result.zoomClass).toBe(1);
  });

  it("caps tier switches at 4 per second — the excess is deferred, never dropped", () => {
    const boundary = ZOOM_FAMILY.worldMaxExclusive;
    const controller = createZoomController(makeOptions(boundary - 1));
    const events: TierChangeEvent[] = [];
    controller.onTierChange((event) => events.push(event));

    // oscillate across the boundary: switches at 0/50/100/150, then the cap
    const feed: Array<[number, number]> = [
      [boundary + 0.5, 0],
      [boundary - 0.5, 50],
      [boundary + 0.5, 100],
      [boundary - 0.5, 150],
      [boundary + 0.5, 200], // desired switch — the window (−800, 200] holds 4: DEFER
      [boundary + 0.5, 250], // a settled camera re-feeds: still deferred
      [boundary + 0.5, 951], // 0 left the window only at t > 1000: still deferred
      [boundary + 0.5, 1000], // window (0, 1000] holds 3: APPLY
    ];
    const deferredAt: number[] = [];
    for (const [zoom, nowMs] of feed) {
      const result = controller.onZoom(zoom, nowMs);
      expect(result.ok).toBe(true);
      if (result.ok && result.deferred) deferredAt.push(nowMs);
    }
    expect(deferredAt).toEqual([200, 250, 951]);
    expect(events.map((event) => event.nowMs)).toEqual([0, 50, 100, 150, 1000]);
    expect(rateCapHolds(events.map((event) => event.nowMs))).toBe(true);

    // the snapshot reported the pending switch during the deferral
    const snapshot = controller.getSnapshot();
    expect(snapshot.ok).toBe(true);
    if (snapshot.ok) {
      expect(snapshot.snapshot.switchCount).toBe(5);
      expect(snapshot.snapshot.pendingSwitch).toBe(false);
      expect(snapshot.snapshot.zoomClass).toBe(2);
    }
  });

  it("cancels a deferred switch when the camera moves back inside the old band", () => {
    const boundary = ZOOM_FAMILY.worldMaxExclusive;
    const controller = createZoomController(makeOptions(boundary - 1));
    const events: TierChangeEvent[] = [];
    controller.onTierChange((event) => events.push(event));

    // burn the rate window with 4 switches
    controller.onZoom(boundary + 0.5, 0);
    controller.onZoom(boundary - 0.5, 50);
    controller.onZoom(boundary + 0.5, 100);
    controller.onZoom(boundary - 0.5, 150);
    expect(events.length).toBe(4);

    // the 5th desired switch defers...
    let result = controller.onZoom(boundary + 0.5, 200);
    expect(result.ok && result.deferred).toBe(true);
    let snapshot = controller.getSnapshot();
    if (snapshot.ok) expect(snapshot.snapshot.pendingSwitch).toBe(true);

    // ...then the camera returns below the arc: the switch cancels, no replay
    result = controller.onZoom(boundary - 0.5, 300);
    expect(result.ok && result.switched).toBe(false);
    expect(result.ok && result.deferred).toBe(false);
    expect(result.ok && result.zoomClass).toBe(1);
    snapshot = controller.getSnapshot();
    if (snapshot.ok) expect(snapshot.snapshot.pendingSwitch).toBe(false);
    expect(events.length).toBe(4); // nothing applied after the deferral
  });

  it("emits exactly one event for a multi-class jump (1 -> 4 and 4 -> 1)", () => {
    const controller = createZoomController(makeOptions(4.9));
    const events: TierChangeEvent[] = [];
    controller.onTierChange((event) => events.push(event));

    let result = controller.onZoom(11.5, 0);
    expect(result.ok && result.switched).toBe(true);
    expect(result.ok && result.zoomClass).toBe(4);
    result = controller.onZoom(ZOOM_FAMILY.min, 10);
    expect(result.ok && result.switched).toBe(true);
    expect(result.ok && result.zoomClass).toBe(1);

    expect(events.length).toBe(2);
    expect(events[0]).toMatchObject({ fromClass: 1, fromTier: "world", toClass: 4, toTier: "city" });
    expect(events[1]).toMatchObject({ fromClass: 4, fromTier: "city", toClass: 1, toTier: "world" });
  });

  it("keeps the province id of a fixed pick identical across 1,000 random zoom changes (seeded, seed logged)", () => {
    const seed = deriveSeed(DEFAULT_TEST_SEED, "TC-0449-zoom-identity-walk");
    logSeed("zoom-controller.test.ts (TC-0449 identity walk)", seed);
    const prng = createSeededPrng(seed);
    const controller = createZoomController(makeOptions(prng.next() * ZOOM_FAMILY.max));
    const events: TierChangeEvent[] = [];
    controller.onTierChange((event) => events.push(event));

    const classTally: [number, number, number, number] = [0, 0, 0, 0];
    let nowMs = 0;
    let identicalPicks = 0;
    for (let i = 0; i < 1000; i++) {
      const zoom = prng.next() * ZOOM_FAMILY.max;
      nowMs += 10 + prng.int(190);
      const result = controller.onZoom(zoom, nowMs);
      expect(result.ok, `update ${String(i)} at zoom ${String(zoom)}`).toBe(true);
      if (!result.ok) return;
      classTally[(result.zoomClass - 1) as 0 | 1 | 2 | 3] += 1;

      // THE IDENTITY CHECK: the fixed pick against the ACTIVE tier's geometry
      const outcome = pick({ at: PROBE, tolerancesPx: { symbolPx: 12, cityPx: 8 } }, TIER_WORLDS[result.zoomClass]);
      if ("kind" in outcome && outcome.kind === "province" && outcome.id === "P-000042" && outcome.distancePx === 0) {
        identicalPicks += 1;
      } else {
        expect(outcome, `update ${String(i)}: the pick identity changed at zoom ${String(zoom)}`).toEqual({
          kind: "province",
          id: "P-000042",
          distancePx: 0,
        });
      }
    }

    // 1,000 of 1,000 identical picks — the acceptance's identity clause
    expect(identicalPicks).toBe(1000);
    // the walk actually spanned all four zoom classes
    expect(classTally.every((count) => count > 0), `class coverage ${classTally.join("/")}`).toBe(true);
    // the rate cap held over the whole random walk
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(rateCapHolds(events.map((event) => event.nowMs))).toBe(true);
    // every payload is plain data (GEO-R12 rule 5)
    for (const event of events) {
      expect(JSON.parse(JSON.stringify(event))).toEqual(event);
    }
  });

  it("delivers tier-changed with the hub discipline", () => {
    const controller = createZoomController(makeOptions(ZOOM_FAMILY.worldMaxExclusive - 0.5));
    const order: string[] = [];
    let unsubscribeA: (() => void) | null = null;

    const subscribeA = controller.onTierChange((event) => {
      order.push(`A:${event.toTier}`);
      if (event.toTier === "regional") {
        unsubscribeA?.(); // mid-emit unsubscribe: still receives the in-flight event
        order.push("A:unsubscribed");
      }
    });
    expect(subscribeA.ok).toBe(true);
    if (!subscribeA.ok) return;

    let cSubscribed = false;
    const subscribeB = controller.onTierChange((event) => {
      order.push(`B:${event.toTier}`);
      if (event.toTier === "regional" && !cSubscribed) {
        // mid-emit subscribe: waits for the NEXT event (guarded — once)
        const subscribeC = controller.onTierChange(() => order.push("C"));
        expect(subscribeC.ok).toBe(true);
        cSubscribed = true;
      }
    });
    expect(subscribeB.ok).toBe(true);
    if (!subscribeB.ok) return;

    unsubscribeA = subscribeA.unsubscribe;

    // switch 1: regional — A unsubscribes itself mid-emit but still receives it
    controller.onZoom(ZOOM_FAMILY.worldMaxExclusive, 0);
    expect(order).toEqual(["A:regional", "A:unsubscribed", "B:regional"]);

    // switch 2: back to world — only B (and the late C) receive it
    controller.onZoom(ZOOM_FAMILY.min, 100);
    expect(order).toEqual(["A:regional", "A:unsubscribed", "B:regional", "B:world", "C"]);

    // idempotent unsubscribe: the second call is a no-op
    subscribeA.unsubscribe();
    subscribeA.unsubscribe();

    // switch 3: only B and C remain
    controller.onZoom(ZOOM_FAMILY.worldMaxExclusive, 200);
    expect(order[order.length - 2]).toBe("B:regional");
    expect(order[order.length - 1]).toBe("C");
  });

  it("refuses malformed configuration, zoom, time and handlers with typed codes (the refused-cache pattern)", () => {
    const badConfigs: Array<Record<string, unknown>> = [
      { bands: { min: 0, max: 22, worldMaxExclusive: 8, regionalMaxExclusive: 5, provinceMaxExclusive: 11 }, hysteresisZoomLevels: 0.2, maxSwitchesPerSecond: 4, initialZoom: 1 }, // non-ascending
      { bands: { min: 0, max: 22, worldMaxExclusive: 5, regionalMaxExclusive: 5, provinceMaxExclusive: 11 }, hysteresisZoomLevels: 0.2, maxSwitchesPerSecond: 4, initialZoom: 1 }, // equal boundaries
      { bands: { min: Number.NaN, max: 22, worldMaxExclusive: 5, regionalMaxExclusive: 8, provinceMaxExclusive: 11 }, hysteresisZoomLevels: 0.2, maxSwitchesPerSecond: 4, initialZoom: 1 }, // non-finite band
      { bands: { min: 0, max: 22, worldMaxExclusive: 5, regionalMaxExclusive: 8, provinceMaxExclusive: 11 }, hysteresisZoomLevels: -0.1, maxSwitchesPerSecond: 4, initialZoom: 1 }, // negative arc
      { bands: { min: 0, max: 22, worldMaxExclusive: 5, regionalMaxExclusive: 8, provinceMaxExclusive: 11 }, hysteresisZoomLevels: Number.NaN, maxSwitchesPerSecond: 4, initialZoom: 1 }, // non-finite arc
      { bands: { min: 0, max: 22, worldMaxExclusive: 5, regionalMaxExclusive: 8, provinceMaxExclusive: 11 }, hysteresisZoomLevels: 0.2, maxSwitchesPerSecond: 0, initialZoom: 1 }, // rate 0
      { bands: { min: 0, max: 22, worldMaxExclusive: 5, regionalMaxExclusive: 8, provinceMaxExclusive: 11 }, hysteresisZoomLevels: 0.2, maxSwitchesPerSecond: 1.5, initialZoom: 1 }, // non-integer rate
      { bands: { min: 0, max: 22, worldMaxExclusive: 5, regionalMaxExclusive: 8, provinceMaxExclusive: 11 }, hysteresisZoomLevels: 0.2, maxSwitchesPerSecond: 4, initialZoom: -1 }, // initial zoom below the domain
      { bands: { min: 0, max: 22, worldMaxExclusive: 5, regionalMaxExclusive: 8, provinceMaxExclusive: 11 }, hysteresisZoomLevels: 0.2, maxSwitchesPerSecond: 4, initialZoom: 22.1 }, // initial zoom above the domain
    ];
    for (const bad of badConfigs) {
      // construction never throws (the refused-cache pattern)
      const controller = createZoomController(bad as unknown as ZoomControllerOptions);
      const refused = controller.onZoom(1, 0);
      expect(refused.ok, `config ${JSON.stringify(bad).slice(0, 60)}...`).toBe(false);
      if (!refused.ok) expect(refused.error.code).toBe("RM-ZOOM-BAD-CONFIG");
      const snapshot = controller.getSnapshot();
      expect(snapshot.ok).toBe(false);
      if (!snapshot.ok) expect(snapshot.error.code).toBe("RM-ZOOM-BAD-CONFIG");
      // the event channel stays functional — the only observability into refusals
      const subscription = controller.onTierChange(() => {});
      expect(subscription.ok).toBe(true);
    }

    // input refusals on a VALID controller
    const controller = createZoomController(makeOptions(1));
    const before = controller.getSnapshot();
    for (const badZoom of [-0.01, 22.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      const refused = controller.onZoom(badZoom, 0);
      expect(refused.ok, `zoom ${String(badZoom)}`).toBe(false);
      if (!refused.ok) expect(refused.error.code).toBe("RM-ZOOM-BAD-ZOOM");
    }
    expect(controller.onZoom(1, Number.NaN)).toMatchObject({ ok: false, error: { code: "RM-ZOOM-BAD-TIME" } });
    expect(controller.onZoom(1, 500)).toMatchObject({ ok: true });
    expect(controller.onZoom(1, 499)).toMatchObject({ ok: false, error: { code: "RM-ZOOM-BAD-TIME" } }); // time went backwards
    const handler = controller.onTierChange(null as unknown as () => void);
    expect(handler).toMatchObject({ ok: false, error: { code: "RM-ZOOM-BAD-HANDLER" } });

    // refused updates change nothing
    expect(controller.getSnapshot()).toEqual(before);
  });

  it("is deterministic: the same seeded sequence produces identical event streams", () => {
    const seed = deriveSeed(DEFAULT_TEST_SEED, "TC-0449-determinism");
    const prng = createSeededPrng(seed);
    const sequence: Array<[number, number]> = [];
    let nowMs = 0;
    for (let i = 0; i < 500; i++) {
      nowMs += 5 + prng.int(120);
      sequence.push([prng.next() * ZOOM_FAMILY.max, nowMs]);
    }

    const run = (): string[] => {
      const controller = createZoomController(makeOptions(ZOOM_FAMILY.min));
      const stream: string[] = [];
      controller.onTierChange((event) => stream.push(JSON.stringify(event)));
      for (const [zoom, time] of sequence) controller.onZoom(zoom, time);
      const snapshot = controller.getSnapshot();
      if (snapshot.ok) stream.push(JSON.stringify(snapshot.snapshot));
      return stream;
    };

    expect(run()).toEqual(run());
  });
});
