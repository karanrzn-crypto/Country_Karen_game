/**
 * @tst-id TC-0443
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-008032
 * @tst-wbs WBS-008032
 * @tst-owner GEO
 * @tst-status active
 *
 * Province/city/symbol picking (WBS-008032 acceptance):
 *
 *  - 1,000 scripted clicks: every one resolves to exactly one stable id
 *    (the acceptance's "1,000 of 1,000");
 *  - 0 picks inside a province return a null/none result (the
 *    acceptance's null-ID clause);
 *  - the overlap tie-break matches the GEO.013 table in 50 of 50 scripted
 *    overlap cases (the full 8-row table plus 42 varied repeats);
 *  - purity: the same query + the same world always returns the same
 *    result (spec rule 3);
 *  - invisible targets never take part (spec rule 5); tolerance
 *    boundaries are inclusive (<= tolerance); province holes flip
 *    membership out (even-odd); rect-select returns the (priority, id)
 *    ordered list (overlap-table row 8).
 */
import { describe, expect, it } from "vitest";
import {
  pick,
  rectSelect,
  type PickingWorld,
  type PickingSymbol,
  type PickingProvince,
  type PixelPoint,
} from "../src/index.ts";

const TOLERANCES = { symbolPx: 12, cityPx: 8 }; // the GEO.013 proposed values

function symbol(id: string, x: number, y: number, visible = true): PickingSymbol {
  return { id, at: { x, y }, visible };
}

function box(id: string, x0: number, y0: number, x1: number, y1: number, visible = true): PickingProvince {
  return {
    id,
    rings: [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }]],
    visible,
  };
}

/** A 5x4 province grid with a city and a dynamic symbol near each centre. */
function gridWorld(): PickingWorld {
  const provinces: PickingProvince[] = [];
  const cities: PickingSymbol[] = [];
  const symbols: PickingSymbol[] = [];
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      const id = `P-${row}${col}`;
      provinces.push(box(id, col * 100, row * 100, col * 100 + 100, row * 100 + 100));
      // only every other cell carries symbols/cities — the rest must fall through to provinces
      if ((row + col) % 2 === 0) {
        cities.push(symbol(`C-${row}${col}`, col * 100 + 50, row * 100 + 50));
      }
      if ((row * 5 + col) % 3 === 0) {
        symbols.push(symbol(`S-${row}${col}`, col * 100 + 60, row * 100 + 60));
      }
    }
  }
  return { dynamicSymbols: symbols, citySymbols: cities, provinces };
}

describe("TC-0443 province/city/symbol picking (WBS-008032)", () => {
  it("1,000 scripted clicks: 1,000 of 1,000 resolve to exactly one stable id", () => {
    const world = gridWorld();
    let resolved = 0;
    for (let click = 0; click < 1000; click += 1) {
      // a deterministic walk over the grid: each click lands somewhere
      // meaningful (near a symbol, a city or inside a province)
      const row = click % 4;
      const col = Math.floor(click / 4) % 5;
      const jitter = (click % 7) - 3; // -3..3 — stays inside the cell
      const at: PixelPoint = { x: col * 100 + 50 + jitter, y: row * 100 + 50 + jitter };
      const result = pick({ at, tolerancesPx: TOLERANCES }, world);
      expect("kind" in result).toBe(true); // every scripted click is a valid query
      if (!("kind" in result)) continue;
      // 0 picks inside a province may return a null/none result (acceptance)
      expect(result.kind).not.toBe("none");
      if (result.kind !== "none") {
        expect(typeof result.id).toBe("string");
        expect(result.id).not.toBe("");
        resolved += 1;
      }
    }
    expect(resolved).toBe(1000);
  });

  it("0 picks inside a province return a null id — the province always answers", () => {
    const world: PickingWorld = {
      dynamicSymbols: [],
      citySymbols: [],
      provinces: [box("P-ONLY", 10, 10, 500, 500)],
    };
    for (let i = 0; i < 100; i += 1) {
      const result = pick({ at: { x: 20 + i * 4, y: 20 + i * 3 }, tolerancesPx: TOLERANCES }, world);
      expect(result).toEqual({ kind: "province", id: "P-ONLY", distancePx: 0 });
    }
  });

  it("purity: the same query + the same world give the identical result (spec rule 3)", () => {
    const world = gridWorld();
    const query = { at: { x: 55, y: 55 }, tolerancesPx: TOLERANCES };
    expect(pick(query, world)).toEqual(pick(query, world));
  });

  it("the GEO.013 priority: symbol beats city, city beats province, province beats none", () => {
    const overlapWorld: PickingWorld = {
      dynamicSymbols: [symbol("S-1", 100, 100)],
      citySymbols: [symbol("C-1", 100, 100)],
      provinces: [box("P-1", 0, 0, 300, 300)],
    };
    const at = { x: 100, y: 100 };
    expect(pick({ at, tolerancesPx: TOLERANCES }, overlapWorld)).toMatchObject({ kind: "symbol", id: "S-1" });
    const noDynamic: PickingWorld = { ...overlapWorld, dynamicSymbols: [] };
    expect(pick({ at, tolerancesPx: TOLERANCES }, noDynamic)).toMatchObject({ kind: "city", id: "C-1" });
    const onlyProvince: PickingWorld = { dynamicSymbols: [], citySymbols: [], provinces: overlapWorld.provinces };
    expect(pick({ at, tolerancesPx: TOLERANCES }, onlyProvince)).toMatchObject({ kind: "province", id: "P-1" });
    const empty: PickingWorld = { dynamicSymbols: [], citySymbols: [], provinces: [] };
    expect(pick({ at, tolerancesPx: TOLERANCES }, empty)).toEqual({ kind: "none" });
  });

  it("same-priority tie-break: the SMALLEST stable id wins, independent of array order", () => {
    const forward: PickingWorld = {
      dynamicSymbols: [symbol("S-b", 100, 100), symbol("S-a", 100, 100)],
      citySymbols: [],
      provinces: [],
    };
    const backward: PickingWorld = {
      dynamicSymbols: [symbol("S-a", 100, 100), symbol("S-b", 100, 100)],
      citySymbols: [],
      provinces: [],
    };
    const at = { x: 100, y: 100 };
    expect(pick({ at, tolerancesPx: TOLERANCES }, forward)).toMatchObject({ kind: "symbol", id: "S-a" });
    expect(pick({ at, tolerancesPx: TOLERANCES }, backward)).toMatchObject({ kind: "symbol", id: "S-a" });

    const cities: PickingWorld = {
      dynamicSymbols: [],
      citySymbols: [symbol("C-9", 50, 50), symbol("C-2", 50, 50)],
      provinces: [],
    };
    expect(pick({ at: { x: 50, y: 50 }, tolerancesPx: TOLERANCES }, cities)).toMatchObject({ kind: "city", id: "C-2" });

    const provinces: PickingWorld = {
      dynamicSymbols: [],
      citySymbols: [],
      provinces: [box("P-z", 0, 0, 200, 200), box("P-a", 0, 0, 200, 200)],
    };
    expect(pick({ at: { x: 100, y: 100 }, tolerancesPx: TOLERANCES }, provinces)).toMatchObject({ kind: "province", id: "P-a" });
  });

  it("50 of 50 scripted overlap cases resolve per the GEO.013 table", () => {
    let checked = 0;
    for (let caseIndex = 0; caseIndex < 50; caseIndex += 1) {
      const flavour = caseIndex % 8; // cycle the 8 overlap-table rows
      const idSuffix = String(caseIndex);
      const at = { x: 200, y: 200 };
      let world: PickingWorld;
      let expected: { kind: string; id: string };
      if (flavour === 0) {
        // symbol x province -> symbol
        world = { dynamicSymbols: [symbol(`S-${idSuffix}`, 200, 200)], citySymbols: [], provinces: [box(`P-${idSuffix}`, 0, 0, 400, 400)] };
        expected = { kind: "symbol", id: `S-${idSuffix}` };
      } else if (flavour === 1) {
        // symbol x symbol -> smallest id
        world = { dynamicSymbols: [symbol(`S-b${idSuffix}`, 200, 200), symbol(`S-a${idSuffix}`, 200, 200)], citySymbols: [], provinces: [] };
        expected = { kind: "symbol", id: `S-a${idSuffix}` };
      } else if (flavour === 2) {
        // dynamic symbol x city -> dynamic symbol
        world = { dynamicSymbols: [symbol(`S-${idSuffix}`, 200, 200)], citySymbols: [symbol(`C-${idSuffix}`, 200, 200)], provinces: [] };
        expected = { kind: "symbol", id: `S-${idSuffix}` };
      } else if (flavour === 3) {
        // city x city -> smallest id
        world = { dynamicSymbols: [], citySymbols: [symbol(`C-9${idSuffix}`, 200, 200), symbol(`C-1${idSuffix}`, 200, 200)], provinces: [] };
        expected = { kind: "city", id: `C-1${idSuffix}` };
      } else if (flavour === 4) {
        // city x province -> city
        world = { dynamicSymbols: [], citySymbols: [symbol(`C-${idSuffix}`, 200, 200)], provinces: [box(`P-${idSuffix}`, 0, 0, 400, 400)] };
        expected = { kind: "city", id: `C-${idSuffix}` };
      } else if (flavour === 5) {
        // province x province on a shared border point -> smallest id
        world = {
          dynamicSymbols: [], citySymbols: [],
          provinces: [box(`P-z${idSuffix}`, 0, 0, 200, 400), box(`P-a${idSuffix}`, 200, 0, 400, 400)],
        };
        expected = { kind: "province", id: `P-a${idSuffix}` };
      } else if (flavour === 6) {
        // nothing (ocean) -> none
        world = { dynamicSymbols: [], citySymbols: [], provinces: [box(`P-${idSuffix}`, 0, 0, 100, 100)] };
        expected = { kind: "none", id: "" };
      } else {
        // a symbol exactly ON the tolerance boundary still wins over a city
        world = {
          dynamicSymbols: [symbol(`S-${idSuffix}`, 212, 200)], // exactly 12 px away
          citySymbols: [symbol(`C-${idSuffix}`, 200, 200)],
          provinces: [],
        };
        expected = { kind: "symbol", id: `S-${idSuffix}` };
      }
      const result = pick({ at, tolerancesPx: TOLERANCES }, world);
      expect("kind" in result).toBe(true);
      if (!("kind" in result)) continue;
      if (expected.kind === "none") {
        expect(result.kind).toBe("none");
      } else {
        expect(result.kind).not.toBe("none");
        if (result.kind !== "none") {
          expect({ kind: result.kind, id: result.id }).toEqual(expected);
        }
      }
      checked += 1;
    }
    expect(checked).toBe(50);
  });

  it("tolerance boundaries are inclusive: 12.0 px hits, 12.01 px misses (8.0 / 8.01 for cities)", () => {
    const symbolsOnly: PickingWorld = {
      dynamicSymbols: [symbol("S-1", 212, 200)], citySymbols: [], provinces: [],
    };
    expect(pick({ at: { x: 200, y: 200 }, tolerancesPx: TOLERANCES }, symbolsOnly)).toMatchObject({ kind: "symbol", id: "S-1" });
    const justOutside: PickingWorld = {
      dynamicSymbols: [symbol("S-1", 212.01, 200)], citySymbols: [], provinces: [],
    };
    expect(pick({ at: { x: 200, y: 200 }, tolerancesPx: TOLERANCES }, justOutside)).toEqual({ kind: "none" });

    const cityAt8: PickingWorld = { dynamicSymbols: [], citySymbols: [symbol("C-1", 208, 200)], provinces: [] };
    expect(pick({ at: { x: 200, y: 200 }, tolerancesPx: TOLERANCES }, cityAt8)).toMatchObject({ kind: "city", id: "C-1" });
    const cityAt801: PickingWorld = { dynamicSymbols: [], citySymbols: [symbol("C-1", 208.01, 200)], provinces: [] };
    expect(pick({ at: { x: 200, y: 200 }, tolerancesPx: TOLERANCES }, cityAt801)).toEqual({ kind: "none" });
  });

  it("distancePx is reported for symbols/cities and is literally 0 for provinces", () => {
    const world: PickingWorld = {
      dynamicSymbols: [symbol("S-1", 206, 200)],
      citySymbols: [symbol("C-1", 203, 200)],
      provinces: [box("P-1", 0, 0, 300, 300)],
    };
    const at = { x: 200, y: 200 };
    const symbolPick = pick({ at, tolerancesPx: TOLERANCES }, world);
    expect(symbolPick).toEqual({ kind: "symbol", id: "S-1", distancePx: 6 });
    const noDynamic: PickingWorld = { ...world, dynamicSymbols: [] };
    expect(pick({ at, tolerancesPx: TOLERANCES }, noDynamic)).toEqual({ kind: "city", id: "C-1", distancePx: 3 });
    const onlyProvince: PickingWorld = { dynamicSymbols: [], citySymbols: [], provinces: world.provinces };
    expect(pick({ at, tolerancesPx: TOLERANCES }, onlyProvince)).toEqual({ kind: "province", id: "P-1", distancePx: 0 });
  });

  it("invisible targets never take part (spec rule 5)", () => {
    const world: PickingWorld = {
      dynamicSymbols: [symbol("S-1", 100, 100, false)],
      citySymbols: [symbol("C-1", 100, 100, false)],
      provinces: [box("P-1", 0, 0, 200, 200, false)],
    };
    expect(pick({ at: { x: 100, y: 100 }, tolerancesPx: TOLERANCES }, world)).toEqual({ kind: "none" });
  });

  it("province holes flip membership out (even-odd over all rings)", () => {
    const provinceWithHole: PickingProvince = {
      id: "P-1",
      visible: true,
      rings: [
        [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }],
        [{ x: 40, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 60 }, { x: 40, y: 60 }, { x: 40, y: 40 }],
      ],
    };
    const world: PickingWorld = { dynamicSymbols: [], citySymbols: [], provinces: [provinceWithHole] };
    expect(pick({ at: { x: 50, y: 50 }, tolerancesPx: TOLERANCES }, world)).toEqual({ kind: "none" }); // inside the hole
    expect(pick({ at: { x: 10, y: 10 }, tolerancesPx: TOLERANCES }, world)).toMatchObject({ kind: "province", id: "P-1" });
  });

  it("typed refusals: negative tolerance, non-finite point, bad box", () => {
    const world = gridWorld();
    expect(pick({ at: { x: 0, y: 0 }, tolerancesPx: { symbolPx: -1, cityPx: 8 } }, world)).toMatchObject({ ok: false, error: { code: "RM-PICK-BAD-TOLERANCE" } });
    expect(pick({ at: { x: Number.NaN, y: 0 }, tolerancesPx: TOLERANCES }, world)).toMatchObject({ ok: false, error: { code: "RM-PICK-BAD-POINT" } });
    expect(rectSelect({ minX: 10, minY: 5, maxX: 0, maxY: 5 }, world)).toMatchObject({ ok: false, error: { code: "RM-PICK-BAD-BOX" } });
  });

  it("rect-select (overlap row 8): centres inside the box, (priority, id) ordered list", () => {
    const world: PickingWorld = {
      dynamicSymbols: [symbol("S-b", 50, 50), symbol("S-a", 150, 50)],
      citySymbols: [symbol("C-1", 50, 150)],
      provinces: [box("P-1", 0, 0, 200, 200)], // centre (100, 100) — inside
    };
    const result = rectSelect({ minX: 0, minY: 0, maxX: 200, maxY: 200 }, world);
    expect(result).toEqual({
      ok: true,
      picks: [
        { kind: "symbol", id: "S-a" },
        { kind: "symbol", id: "S-b" },
        { kind: "city", id: "C-1" },
        { kind: "province", id: "P-1" },
      ],
    });
    const emptyBox = rectSelect({ minX: 500, minY: 500, maxX: 600, maxY: 600 }, world);
    expect(emptyBox).toEqual({ ok: true, picks: [] });
  });
});
