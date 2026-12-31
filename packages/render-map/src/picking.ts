/**
 * picking.ts — province/city/symbol picking with the GEO.013 priority
 * table (WBS-008032, P05 wave 10).
 *
 * WHAT THIS MODULE IS. The pure hit-test behind RenderMap.pick: given a
 * pick point (CSS pixels) and the adapter-projected SCREEN-SPACE world
 * (symbol centres, province rings — the engine keeps its types to itself
 * and hands in plain data), it answers "what is under the cursor" by the
 * spec's three-row priority table (spec GEO#picking):
 *
 *   priority 1  dynamic symbol   tolerance 12 px (proposed)  euclidean distance
 *   priority 2  city symbol      tolerance  8 px (proposed)  euclidean distance
 *   priority 3  province fill    tolerance  0                point-in-polygon
 *
 * Determination rules (spec, zero exceptions):
 *  - across DIFFERENT kinds the higher priority always wins; the
 *    tie-break only runs among same-priority candidates;
 *  - among same-priority candidates the SMALLEST stable id (string
 *    compare) wins — deterministic and independent of render order;
 *  - pick is a PURE function: same query + same world ⇒ same result;
 *  - invisible targets (visible: false) never take part;
 *  - a point inside no target returns { kind: "none" }.
 *
 * WHAT THIS MODULE IS NOT. It is not the click-policy (UIX/WBS-008061 owns
 * what a click MEANS: select / command / shift-add) and not the projection
 * (the adapter converts storage WGS84 to screen pixels before calling
 * here). Province hit-testing uses the even-odd rule over ALL rings of
 * the polygon — a hole (e.g. an enclave) correctly misses the surrounding
 * province.
 *
 * The rect-select estimate (overlap-table row 8): targets whose CENTRE
 * falls inside the box are returned as a LIST (not one result) using the
 * same priorities; the "centre" of a province is the plain average of its
 * first ring's vertices — a proposed, deterministic estimate.
 *
 * Every rejection is TYPED (named codes, CS-09). The module never throws,
 * never keeps state and never mutates its inputs.
 */
// ---- public types -------------------------------------------------------------

export interface PixelPoint {
  x: number;
  y: number;
}

/** Tolerances from the GEO.013 table (12/8 proposed; map-config WBS-008034). */
export interface PickTolerances {
  symbolPx: number;
  cityPx: number;
}

export interface PickQuery {
  at: PixelPoint;
  tolerancesPx: PickTolerances;
}

/** A screen-space symbol handed in by the adapter (already projected). */
export interface PickingSymbol {
  id: string;
  /** symbol centre in CSS pixels */
  at: PixelPoint;
  visible: boolean;
}

/** A screen-space province: rings are outer boundary then holes (even-odd). */
export interface PickingProvince {
  id: string;
  rings: ReadonlyArray<ReadonlyArray<PixelPoint>>;
  visible: boolean;
}

/** The whole screen-space world for one pick (plain data, no engine types). */
export interface PickingWorld {
  dynamicSymbols: ReadonlyArray<PickingSymbol>;
  citySymbols: ReadonlyArray<PickingSymbol>;
  provinces: ReadonlyArray<PickingProvince>;
}

export type PickResult =
  | { kind: "symbol"; id: string; distancePx: number }
  | { kind: "city"; id: string; distancePx: number }
  | { kind: "province"; id: string; distancePx: 0 }
  | { kind: "none" };

export type PickOutcome = PickResult | { ok: false; error: { code: "RM-PICK-BAD-TOLERANCE" | "RM-PICK-BAD-POINT"; message: string } };

export interface RectSelectBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type RectSelectResult =
  | {
      ok: true;
      /** every target whose centre is inside the box, (priority, id) ordered */
      picks: Array<{ kind: "symbol" | "city" | "province"; id: string }>;
    }
  | { ok: false; error: { code: "RM-PICK-BAD-BOX"; message: string } };

// ---- helpers -------------------------------------------------------------------

function distance2(a: PixelPoint, b: PixelPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** Even-odd point-in-polygon over one ring (crossing number, exact on the ray). */
function pointInRing(point: PixelPoint, ring: ReadonlyArray<PixelPoint>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const pi = ring[i] as PixelPoint;
    const pj = ring[j] as PixelPoint;
    const crosses = (pi.y > point.y) !== (pj.y > point.y);
    if (!crosses) continue;
    const xAtY = ((pj.x - pi.x) * (point.y - pi.y)) / (pj.y - pi.y) + pi.x;
    if (point.x < xAtY) inside = !inside;
  }
  return inside;
}

/** Even-odd over all rings: holes flip membership back out. */
function pointInProvince(point: PixelPoint, province: PickingProvince): boolean {
  let inside = false;
  for (const ring of province.rings) {
    if (pointInRing(point, ring)) inside = !inside;
  }
  return inside;
}

/** The smallest id among candidates — the spec's deterministic tie-break. */
function smallestId(ids: ReadonlyArray<string>): string {
  let best: string | null = null;
  for (const id of ids) {
    if (best === null || id < best) best = id;
  }
  return best as string;
}

function isFinitePoint(p: PixelPoint): boolean {
  return Number.isFinite(p?.x) && Number.isFinite(p?.y);
}

// ---- the pick ------------------------------------------------------------------

/**
 * The hit test (GEO.013). Pure: the same query over the same world always
 * returns the same result. Tolerances must be non-negative finite numbers.
 */
export function pick(query: PickQuery, world: PickingWorld): PickOutcome {
  if (!isFinitePoint(query?.at)) {
    return { ok: false, error: { code: "RM-PICK-BAD-POINT", message: "pick point must have finite x/y" } };
  }
  const { symbolPx, cityPx } = query.tolerancesPx ?? ({} as PickTolerances);
  if (!Number.isFinite(symbolPx) || symbolPx < 0 || !Number.isFinite(cityPx) || cityPx < 0) {
    return { ok: false, error: { code: "RM-PICK-BAD-TOLERANCE", message: `tolerances must be non-negative finite pixels, got symbolPx=${String(symbolPx)} cityPx=${String(cityPx)}` } };
  }

  // priority 1 — dynamic symbols (12 px proposed)
  const symbolCandidates: Array<{ id: string; distancePx: number }> = [];
  for (const symbol of world.dynamicSymbols) {
    if (!symbol.visible) continue;
    const d2 = distance2(query.at, symbol.at);
    if (d2 <= symbolPx * symbolPx) {
      symbolCandidates.push({ id: symbol.id, distancePx: Math.sqrt(d2) });
    }
  }
  if (symbolCandidates.length > 0) {
    const id = smallestId(symbolCandidates.map((candidate) => candidate.id));
    const winner = symbolCandidates.find((candidate) => candidate.id === id) as { distancePx: number };
    return { kind: "symbol", id, distancePx: winner.distancePx };
  }

  // priority 2 — city symbols (8 px proposed)
  const cityCandidates: Array<{ id: string; distancePx: number }> = [];
  for (const symbol of world.citySymbols) {
    if (!symbol.visible) continue;
    const d2 = distance2(query.at, symbol.at);
    if (d2 <= cityPx * cityPx) {
      cityCandidates.push({ id: symbol.id, distancePx: Math.sqrt(d2) });
    }
  }
  if (cityCandidates.length > 0) {
    const id = smallestId(cityCandidates.map((candidate) => candidate.id));
    const winner = cityCandidates.find((candidate) => candidate.id === id) as { distancePx: number };
    return { kind: "city", id, distancePx: winner.distancePx };
  }

  // priority 3 — provinces (point-in-polygon, no extra tolerance)
  const provinceCandidates: string[] = [];
  for (const province of world.provinces) {
    if (!province.visible) continue;
    if (pointInProvince(query.at, province)) provinceCandidates.push(province.id);
  }
  if (provinceCandidates.length > 0) {
    return { kind: "province", id: smallestId(provinceCandidates), distancePx: 0 };
  }

  return { kind: "none" };
}

// ---- rect select (overlap-table row 8) -------------------------------------------

/**
 * Box selection estimate: every target whose CENTRE is inside the box, in
 * (priority, id) order. Symbols use their centre point; a province's
 * centre is the average of its first ring's vertices (proposed estimate).
 */
export function rectSelect(box: RectSelectBox, world: PickingWorld): RectSelectResult {
  if (
    !Number.isFinite(box?.minX) || !Number.isFinite(box?.minY)
    || !Number.isFinite(box?.maxX) || !Number.isFinite(box?.maxY)
    || box.minX > box.maxX || box.minY > box.maxY
  ) {
    return { ok: false, error: { code: "RM-PICK-BAD-BOX", message: "box must be finite with minX <= maxX and minY <= maxY" } };
  }
  const picks: Array<{ priority: number; kind: "symbol" | "city" | "province"; id: string }> = [];
  const inside = (x: number, y: number): boolean =>
    x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

  for (const symbol of world.dynamicSymbols) {
    if (symbol.visible && inside(symbol.at.x, symbol.at.y)) {
      picks.push({ priority: 1, kind: "symbol", id: symbol.id });
    }
  }
  for (const symbol of world.citySymbols) {
    if (symbol.visible && inside(symbol.at.x, symbol.at.y)) {
      picks.push({ priority: 2, kind: "city", id: symbol.id });
    }
  }
  for (const province of world.provinces) {
    if (!province.visible || province.rings.length === 0) continue;
    const first = province.rings[0] as ReadonlyArray<PixelPoint>;
    if (first.length === 0) continue;
    let sumX = 0;
    let sumY = 0;
    for (const vertex of first) { sumX += vertex.x; sumY += vertex.y; }
    const cx = sumX / first.length;
    const cy = sumY / first.length;
    if (inside(cx, cy)) picks.push({ priority: 3, kind: "province", id: province.id });
  }

  picks.sort((a, b) =>
    a.priority !== b.priority ? a.priority - b.priority : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return { ok: true, picks: picks.map(({ kind, id }) => ({ kind, id })) };
}
