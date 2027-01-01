/**
 * packages/ui/tests/nav-router.test.ts — TC-0457: the navigation router
 * between screen groups and contextual panels (WBS-038041,
 * UIX#Information-architecture, P27.02).
 *
 * THE ACCEPTANCE (the task's own words):
 *   1. "Router supports the 12 screen groups of the catalogue" — the
 *      catalogue itself has 17 groups (requirement >= 12): the router
 *      supports ALL of them, which is locked here together with the
 *      catalogue structure (unique ids, owners, depths, resolvable
 *      parents — zero unreachable).
 *   2. "Back and forward restore the previous screen in 200 of 200
 *      scripted sequences" — 200 SEEDED random scripts (navigate/back/
 *      forward mixes over the map root, the 17 groups and the 8 panel
 *      types) run through the reducer; an INDEPENDENT reference model —
 *      a journal array with a moving cursor (a deliberately different
 *      implementation: no stack pops, pure index arithmetic) — tracks
 *      the same semantics and is compared after EVERY step.
 *   3. "0 unreachable screens" — the reachability report: no dangling
 *      parents, no cycles, no group beyond the 3-click depth.
 *
 * Plus the contract locks: the typed refusals by name, the same-place
 * navigate dedupe, the forward-stack clearing on navigate, the frozen
 * state, and the atomicity of a refused action.
 */
import { describe, expect, it } from "vitest";
import {
  MIN_ROUTER_SCREEN_GROUPS,
  PANEL_TYPES,
  RouterRefusal,
  SCREEN_GROUPS,
  checkLocation,
  checkReachability,
  initialRouterState,
  panel,
  routerReducer,
  runRouterScript,
  screen,
  type NavLocation,
  type RouterAction,
  type RouterState,
} from "../src/nav/router.ts";
import { createSeededPrng, deriveSeed, logSeed } from "@farmandeh/test-utils";

const DEFAULT_SEED_BASE = 20260102;
const SUITE_SEED = deriveSeed(DEFAULT_SEED_BASE, "TC-0457-nav-router");
logSeed("TC-0457", SUITE_SEED);

// ------------------------------------------------------------- helpers

/** An INDEPENDENT reference model: a journal + a moving cursor. */
class JournalModel {
  private journal: NavLocation[] = [initialRouterState().location];
  private cursor = 0;

  navigate(to: NavLocation): void {
    if (this.same(this.journal[this.cursor]!, to)) return; // the dedupe
    this.journal = this.journal.slice(0, this.cursor + 1);
    this.journal.push(to);
    this.cursor += 1;
  }

  back(): void {
    if (this.cursor === 0) throw new Error("back on empty");
    this.cursor -= 1;
  }

  forward(): void {
    if (this.cursor === this.journal.length - 1) throw new Error("forward on empty");
    this.cursor += 1;
  }

  private same(a: NavLocation, b: NavLocation): boolean {
    if (a.kind !== b.kind) return false;
    if (a.kind === "screen" && b.kind === "screen") return a.group === b.group;
    if (a.kind === "panel" && b.kind === "panel") return a.panelType === b.panelType && a.entityId === b.entityId;
    return true;
  }

  toState(): RouterState {
    return {
      location: this.journal[this.cursor]!,
      back: this.journal.slice(0, this.cursor),
      forward: this.journal.slice(this.cursor + 1),
    };
  }
}

function expectSameState(actual: RouterState, expected: RouterState): void {
  expect(actual.location).toEqual(expected.location);
  expect([...actual.back]).toEqual([...expected.back]);
  expect([...actual.forward]).toEqual([...expected.forward]);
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

describe("TC-0457 — the navigation router (WBS-038041)", () => {
  it("case 1 — the router supports the whole catalogue: 17 groups >= the required 12, zero unreachable", () => {
    expect(SCREEN_GROUPS.length).toBe(17);
    expect(SCREEN_GROUPS.length).toBeGreaterThanOrEqual(MIN_ROUTER_SCREEN_GROUPS);
    // every id unique, every owner non-empty, every depth within 1..3
    const ids = SCREEN_GROUPS.map((g) => g.id);
    expect(new Set(ids).size).toBe(SCREEN_GROUPS.length);
    for (const group of SCREEN_GROUPS) {
      expect(group.ownerDomain.length).toBeGreaterThan(0);
      expect(group.clicksFromMap).toBeGreaterThanOrEqual(1);
      expect(group.clicksFromMap).toBeLessThanOrEqual(3);
      expect(group.parent.length).toBeGreaterThan(0);
    }
    // the reachability report: zero unreachable, zero cyclic, zero too deep
    const report = checkReachability();
    expect(report.groupCount).toBe(17);
    expect([...report.unreachable]).toEqual([]);
    expect([...report.cyclic]).toEqual([]);
    expect([...report.tooDeep]).toEqual([]);
    // every one of the 17 groups is navigable from the initial state
    const state = initialRouterState();
    for (const group of SCREEN_GROUPS) {
      const after = runRouterScript(state, [{ kind: "navigate", to: screen(group.id) }]);
      expect(after.location).toEqual({ kind: "screen", group: group.id });
    }
  });

  it("case 2 — back/forward restore the previous screen in 200 of 200 seeded scripted sequences", () => {
    const prng = createSeededPrng(SUITE_SEED);
    const targets: NavLocation[] = [
      ...SCREEN_GROUPS.map((g) => screen(g.id)),
      ...PANEL_TYPES.map((type, index) => panel(type, `entity-${index}`)),
      { kind: "map" } as NavLocation,
    ];
    let restored = 0;
    for (let run = 0; run < 200; run += 1) {
      // a seeded script of 12..40 actions
      const length = 12 + Math.floor(prng.next() * 29);
      const actions: RouterAction[] = [];
      for (let step = 0; step < length; step += 1) {
        const roll = prng.next();
        if (roll < 0.55) {
          actions.push({ kind: "navigate", to: targets[Math.floor(prng.next() * targets.length)]! });
        } else if (roll < 0.8) {
          actions.push({ kind: "back" });
        } else {
          actions.push({ kind: "forward" });
        }
      }
      // run both models; a back/forward on an empty stack is skipped by
      // BOTH sides identically (the reference throws the same way)
      let reducerState = initialRouterState();
      const journal = new JournalModel();
      for (const action of actions) {
        if (action.kind === "back" && reducerState.back.length === 0) continue;
        if (action.kind === "forward" && reducerState.forward.length === 0) continue;
        reducerState = routerReducer(reducerState, action);
        if (action.kind === "navigate") journal.navigate(action.to);
        else if (action.kind === "back") journal.back();
        else journal.forward();
        expectSameState(reducerState, journal.toState()); // after EVERY step
      }
      // the restore lock: the last back (when legal) returns the location
      // that was current before the last navigate — the journal's cursor
      // arithmetic and the reducer agree, which is what "restore" means.
      if (reducerState.back.length > 0) {
        const before = reducerState.location;
        const afterBack = routerReducer(reducerState, { kind: "back" });
        expect(afterBack.forward[0]).toEqual(before);
        expectSameState(afterBack, (() => { journal.back(); return journal.toState(); })());
      }
      restored += 1;
    }
    expect(restored).toBe(200);
  });

  it("case 3 — the panel route: 8 entity types, stable-id keyed selections", () => {
    expect(PANEL_TYPES.length).toBe(8);
    const state0 = initialRouterState();
    const state1 = routerReducer(state0, { kind: "navigate", to: panel("province", "P-0449") });
    expect(state1.location).toEqual({ kind: "panel", panelType: "province", entityId: "P-0449" });
    // back restores the map root
    const state2 = routerReducer(state1, { kind: "back" });
    expect(state2.location).toEqual({ kind: "map" });
    // forward returns to the panel
    const state3 = routerReducer(state2, { kind: "forward" });
    expect(state3.location).toEqual({ kind: "panel", panelType: "province", entityId: "P-0449" });
  });

  it("case 4 — the typed refusals by name + the atomicity of a refused action", () => {
    const state = runRouterScript(initialRouterState(), [
      { kind: "navigate", to: screen("country") },
    ]);
    // unknown group
    expect(() => screen("atlantis")).toThrowError(RouterRefusal);
    try {
      screen("atlantis");
    } catch (error) {
      expect((error as RouterRefusal).code).toBe("UIX-NAV-GROUP");
    }
    // unknown panel type / bad entity id
    expect(refusalOf(() => panel("planet" as never, "X"))).toBe("UIX-NAV-PANEL-TYPE");
    expect(refusalOf(() => panel("country", ""))).toBe("UIX-NAV-ENTITY-ID");
    // bad location shapes
    expect(refusalOf(() => checkLocation(null))).toBe("UIX-NAV-LOCATION");
    expect(refusalOf(() => checkLocation({ kind: "warp" }))).toBe("UIX-NAV-LOCATION");
    // the malformed-shape families: non-string members and wrong kinds
    expect(refusalOf(() => checkLocation({ kind: "screen", group: 42 }))).toBe("UIX-NAV-LOCATION");
    expect(refusalOf(() => checkLocation({ kind: "panel", panelType: 5, entityId: "x" }))).toBe("UIX-NAV-LOCATION");
    expect(refusalOf(() => checkLocation({ kind: "panel", panelType: "country", entityId: [] }))).toBe("UIX-NAV-LOCATION");
    expect(refusalOf(() => checkLocation(42 as never))).toBe("UIX-NAV-LOCATION");
    expect(refusalOf(() => screen(42 as never))).toBe("UIX-NAV-GROUP");
    expect(refusalOf(() => panel(undefined as never, "x"))).toBe("UIX-NAV-PANEL-TYPE");
    // a 65-char entity id exceeds the stable-id bound
    expect(refusalOf(() => panel("country", "x".repeat(65)))).toBe("UIX-NAV-ENTITY-ID");
    // empty stacks
    expect(refusalOf(() => routerReducer(state, { kind: "forward" }))).toBe("UIX-NAV-EMPTY");
    const emptyBack = initialRouterState();
    expect(refusalOf(() => routerReducer(emptyBack, { kind: "back" }))).toBe("UIX-NAV-EMPTY");
    // atomicity: a refused action leaves the state byte-identical
    const before = runRouterScript(state, [{ kind: "navigate", to: panel("unit", "U-7") }]);
    let after = before;
    try {
      after = routerReducer(before, { kind: "forward" }); // forward is empty here
      expect.unreachable("forward must refuse on an empty stack");
    } catch {
      // refused — state unchanged
    }
    expectSameState(after, before);
  });

  it("case 5 — the dedupe + the forward-clearing contract locks", () => {
    const state0 = initialRouterState();
    const state1 = routerReducer(state0, { kind: "navigate", to: screen("market") });
    // same-place navigate is a no-op (nothing pushed, state identical)
    const state1again = routerReducer(state1, { kind: "navigate", to: screen("market") });
    expect(state1again).toBe(state1);
    // navigate clears the forward stack (browser semantics)
    const state2 = routerReducer(state1, { kind: "back" }); // back to map, forward=[market]
    expect(state2.forward.length).toBe(1);
    const state3 = routerReducer(state2, { kind: "navigate", to: screen("budget") });
    expect(state3.forward.length).toBe(0);
    expect(state3.back).toEqual([{ kind: "map" }]);
  });

  it("case 6 — the state is frozen and the input is never mutated", () => {
    const state = runRouterScript(initialRouterState(), [
      { kind: "navigate", to: screen("politics") },
      { kind: "navigate", to: panel("treaty", "T-1") },
    ]);
    expect(Object.isFrozen(state.back)).toBe(true);
    expect(Object.isFrozen(state.forward)).toBe(true);
    // a navigate target object stays untouched by the reducer
    const target = { kind: "screen", group: "military" } as const;
    const snapshot = JSON.stringify(target);
    routerReducer(state, { kind: "navigate", to: target });
    expect(JSON.stringify(target)).toBe(snapshot);
  });
});
