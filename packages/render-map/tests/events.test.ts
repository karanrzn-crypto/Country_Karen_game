/**
 * @tst-id TC-0444
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008033
 * @tst-wbs WBS-008033
 * @tst-owner GEO
 * @tst-status active
 *
 * The map event hub (WBS-008033 acceptance):
 *
 *  - 3 event types (province-selected, province-hovered, view-changed)
 *    with typed payloads;
 *  - 0 payloads contain engine objects — every payload survives a JSON
 *    round-trip unchanged (plain data only, GEO-R12);
 *  - 100 scripted interactions emit EXACTLY ONE event each (the
 *    acceptance's "100 of 100");
 *  - handlers run in subscription order; unsubscribe is idempotent and a
 *    handler unsubscribing itself mid-emit still receives the in-flight
 *    event (the snapshot contract);
 *  - typed refusals: unknown event type, non-function handler, empty
 *    province id, zoom outside 1..4, centre outside WGS84 bounds.
 */
import { describe, expect, it } from "vitest";
import { createMapEventHub, type MapEvent } from "../src/index.ts";

describe("TC-0444 map events with stable payloads (WBS-008033)", () => {
  it("the three event types deliver typed payloads", () => {
    const hub = createMapEventHub();
    const received: MapEvent[] = [];
    hub.on("province-selected", (e) => received.push(e));
    hub.on("province-hovered", (e) => received.push(e));
    hub.on("view-changed", (e) => received.push(e));

    expect(hub.emitProvinceSelected("P-001766")).toEqual({ ok: true });
    expect(hub.emitProvinceHovered("P-001766")).toEqual({ ok: true });
    expect(hub.emitProvinceHovered(null)).toEqual({ ok: true });
    expect(hub.emitViewChanged(2, { lon: 53.69, lat: 32.42 })).toEqual({ ok: true });

    expect(received).toEqual([
      { type: "province-selected", provinceId: "P-001766" },
      { type: "province-hovered", provinceId: "P-001766" },
      { type: "province-hovered", provinceId: null },
      { type: "view-changed", zoom: 2, center: { lon: 53.69, lat: 32.42 } },
    ]);
  });

  it("100 scripted interactions emit EXACTLY ONE event each (100 of 100)", () => {
    const hub = createMapEventHub();
    let selected = 0;
    let hovered = 0;
    let views = 0;
    hub.on("province-selected", () => { selected += 1; });
    hub.on("province-hovered", () => { hovered += 1; });
    hub.on("view-changed", () => { views += 1; });

    for (let step = 0; step < 100; step += 1) {
      const flavour = step % 4;
      if (flavour === 0) hub.emitProvinceSelected(`P-${step}`);
      else if (flavour === 1) hub.emitProvinceHovered(`P-${step}`);
      else if (flavour === 2) hub.emitProvinceHovered(null);
      else hub.emitViewChanged((step % 4) + 1, { lon: 0, lat: 0 });
    }
    expect(selected).toBe(25); // exactly one delivery per emit, no more
    expect(hovered).toBe(50);
    expect(views).toBe(25);
    expect(selected + hovered + views).toBe(100);
  });

  it("multiple subscribers all receive the event in subscription order", () => {
    const hub = createMapEventHub();
    const order: string[] = [];
    hub.on("province-selected", () => order.push("first"));
    hub.on("province-selected", () => order.push("second"));
    hub.on("province-selected", () => order.push("third"));
    hub.emitProvinceSelected("P-1");
    expect(order).toEqual(["first", "second", "third"]);
  });

  it("unsubscribe stops delivery and is idempotent", () => {
    const hub = createMapEventHub();
    let deliveries = 0;
    const sub = hub.on("province-selected", () => { deliveries += 1; });
    hub.emitProvinceSelected("P-1");
    expect(deliveries).toBe(1);
    expect(sub.ok && sub.unsubscribe()).toBeUndefined();
    sub.ok && sub.unsubscribe(); // idempotent — no error, no double removal
    hub.emitProvinceSelected("P-1");
    expect(deliveries).toBe(1);
    expect(hub.subscriberCount("province-selected")).toBe(0);
  });

  it("a handler unsubscribing itself mid-emit still receives the in-flight event (snapshot contract)", () => {
    const hub = createMapEventHub();
    const seen: string[] = [];
    let once: () => void = () => {};
    const sub = hub.on("province-selected", () => {
      seen.push("self-removing");
      once();
    });
    if (sub.ok) once = sub.unsubscribe;
    hub.on("province-selected", () => seen.push("later"));
    hub.emitProvinceSelected("P-1");
    expect(seen).toEqual(["self-removing", "later"]); // in-flight delivery honoured
    hub.emitProvinceSelected("P-1");
    expect(seen).toEqual(["self-removing", "later", "later"]); // gone from the next emit
  });

  it("an event of one type never reaches subscribers of another type", () => {
    const hub = createMapEventHub();
    const wrongType: MapEvent[] = [];
    hub.on("view-changed", (e) => wrongType.push(e));
    hub.emitProvinceSelected("P-1");
    hub.emitProvinceHovered(null);
    expect(wrongType).toEqual([]);
    expect(hub.subscriberCount("view-changed")).toBe(1);
  });

  it("0 payloads contain engine objects — every payload survives a JSON round-trip", () => {
    const hub = createMapEventHub();
    const received: MapEvent[] = [];
    hub.on("province-selected", (e) => received.push(e));
    hub.on("province-hovered", (e) => received.push(e));
    hub.on("view-changed", (e) => received.push(e));
    hub.emitProvinceSelected("P-1");
    hub.emitProvinceHovered("P-1");
    hub.emitViewChanged(4, { lon: -179.5, lat: -89.5 });
    for (const event of received) {
      expect(JSON.parse(JSON.stringify(event))).toEqual(event);
    }
    expect(received.length).toBe(3);
  });

  it("typed refusals: unknown type, bad handler, empty id, bad zoom, bad centre", () => {
    const hub = createMapEventHub();
    expect(hub.on("layer-ready" as "province-selected", () => {})).toMatchObject({ ok: false, error: { code: "RM-EVENT-UNKNOWN-TYPE" } });
    // @ts-expect-error — a non-function handler is runtime-refused too
    expect(hub.on("province-selected", "not-a-function")).toMatchObject({ ok: false, error: { code: "RM-EVENT-BAD-HANDLER" } });
    expect(hub.emitProvinceSelected("")).toMatchObject({ ok: false, error: { code: "RM-EVENT-EMPTY-ID" } });
    expect(hub.emitProvinceHovered("")).toMatchObject({ ok: false, error: { code: "RM-EVENT-EMPTY-ID" } });
    expect(hub.emitViewChanged(0, { lon: 0, lat: 0 })).toMatchObject({ ok: false, error: { code: "RM-EVENT-BAD-ZOOM" } });
    expect(hub.emitViewChanged(5, { lon: 0, lat: 0 })).toMatchObject({ ok: false, error: { code: "RM-EVENT-BAD-ZOOM" } });
    expect(hub.emitViewChanged(2, { lon: 200, lat: 0 })).toMatchObject({ ok: false, error: { code: "RM-EVENT-BAD-CENTER" } });
    expect(hub.emitViewChanged(2, { lon: 0, lat: 95 })).toMatchObject({ ok: false, error: { code: "RM-EVENT-BAD-CENTER" } });
  });

  it("a refused emit delivers nothing (no partial delivery of invalid events)", () => {
    const hub = createMapEventHub();
    const received: MapEvent[] = [];
    hub.on("view-changed", (e) => received.push(e));
    expect(hub.emitViewChanged(9, { lon: 0, lat: 0 }).ok).toBe(false);
    expect(received).toEqual([]);
    expect(hub.emitViewChanged(3, { lon: 10, lat: 20 }).ok).toBe(true);
    expect(received.length).toBe(1);
  });
});
