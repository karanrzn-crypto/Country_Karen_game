/**
 * hydro-validate.ts — chokepoint on-water and coastline-closure validator
 * (WBS-008056).
 *
 * Two rule families over the committed hydrography/chokepoint layers:
 *
 *  - CHOKEPOINT ON-WATER (GEO#chokepoints): every position of a record
 *    that REQUIRES on-water (a strait) must lie outside all land
 *    provinces. The containment test is the WBS-008050 spatial index
 *    (even-odd, holes, smallest-id shared-border tie-break, antimeridian
 *    frames). A position that falls INSIDE a province is still accepted
 *    when its distance to that province's boundary is within
 *    shoreToleranceM (source shoreline precision; default 0 = strict) —
 *    the distance is measured per boundary segment as a planar
 *    lon/lat projection plus the geodesic length of the residual
 *    (adequate at the ≤ a few km tolerance scale; wrapped parts are
 *    measured in the +360 frame like the index does).
 *    CANALS are exempt BY RULE and never flagged: a canal is a man-made
 *    channel THROUGH an isthmus — its reference point legitimately sits
 *    inside a land province (the committed data: Suez in Al Isma'iliyah,
 *    Panama in Colón). The exemption is a documented census row, not a
 *    silent skip: canal positions are counted in canalPositionsExempt.
 *  - COASTLINE CLOSURE (GEO#coastline-layers): every coastline record
 *    marked closed must ACTUALLY be closed — each line ring repeats its
 *    first position at the end. A closed mark with an open ring is the
 *    typed GEO-HYD-COAST-RING-OPEN error (the "open coastline ring").
 *    Records marked open are legitimate (mainland coast segments that
 *    end at the dataset edge); they are census rows, not errors. Both
 *    mark/geometry mismatch directions are counted in the census
 *    (coastMarkMismatches), so a lying mark can never hide.
 *
 * Route logic, capacity and sea lanes are LOG concerns and are not
 * validated here.
 *
 * Determinism: pure validation, no clock, no entropy; Map/Set used for
 * point lookups only (no iteration — keys are collected into arrays and
 * canonically sorted; LINT-DET-DATE/RAND/ORDER). Issues are emitted in
 * canonical order: kind, recordId, code, then position/line index.
 */
import { buildSpatialIndex, type SpatialIndexFeature } from "./spatial-index.ts";
import { vincentyDistanceKm, type GeoJsonPolygonGeometry, type LonLat } from "./measure.ts";

/** Typed hydrography validation errors (named codes, CS-09). */
export type HydroErrorCode =
  | "GEO-HYD-INPUT-INVALID"
  | "GEO-HYD-CHOKE-POSITION-INVALID"
  | "GEO-HYD-CHOKE-ON-LAND"
  | "GEO-HYD-COAST-NULL-GEOMETRY"
  | "GEO-HYD-COAST-RING-OPEN";

/** One chokepoint record to validate (point: 1 position; line: endpoints). */
export interface HydroChokepointRecord {
  /** Record identity for typed errors (the committed dataset's `id`). */
  id: string;
  /**
   * true: every position must lie on water (a STRAIT). false: a CANAL —
   * crossing land by design, exempt from the on-water rule (counted in
   * the census, never silently skipped).
   */
  expectOnWater: boolean;
  /** WGS84 [lon, lat] positions of the record. */
  positions: readonly (readonly [number, number])[];
}

/** One coastline record to validate (the committed `closed` mark + lines). */
export interface HydroCoastlineRecord {
  /** Record identity for typed errors (the committed dataset's `srcId`). */
  srcId: string;
  /** The closure claim this record makes (the committed `closed` mark). */
  closed: boolean;
  /**
   * The line rings (a LineString's single ring, or the MultiLineString's
   * list); null geometry is refused.
   */
  lines: readonly (readonly (readonly [number, number])[])[] | null;
}

/** A land province for the on-water check. */
export interface HydroLandProvince {
  provinceId: number;
  geometry: GeoJsonPolygonGeometry;
}

export interface HydroValidationOptions {
  /**
   * Distance in METERS a strait position inside a province may lie from
   * that province's boundary and still count as on-water (shoreline
   * source precision). Default 0 = strict.
   */
  shoreToleranceM?: number;
}

/** One typed finding, addressing the record and the position/line. */
export interface HydroIssue {
  code: HydroErrorCode;
  /** The record's id (chokepoint `id` / coastline `srcId`). */
  recordId: string;
  /** Position index (chokepoint findings) or -1. */
  positionIndex: number;
  /** Line index (coastline findings) or -1. */
  lineIndex: number;
  /** The broken rule (machine-searchable rule name). */
  rule: string;
  detail: string;
}

/** Machine-readable census of the validation run. */
export interface HydroCensus {
  straitPositionsChecked: number;
  straitPositionsOnWater: number;
  straitPositionsWithinShoreTolerance: number;
  straitPositionsOnLand: number;
  canalPositionsExempt: number;
  coastFeaturesChecked: number;
  coastMarkedClosed: number;
  coastMarkedOpen: number;
  /** closed-marked rings that really close + open-marked that really stay open. */
  coastMarkMatchesGeometry: number;
  coastMarkMismatches: number;
}

export interface HydroValidationReport {
  /** true iff issues is empty. */
  ok: boolean;
  chokepointCount: number;
  coastFeatureCount: number;
  /** Canonically ordered (kind, recordId, code, positionIndex/lineIndex). */
  issues: HydroIssue[];
  census: HydroCensus;
  /** Applied options (documented tolerance). */
  shoreToleranceM: number;
}

const RULE_POSITION = "chokepoint.position";
const RULE_ON_WATER = "chokepoint.on-water";
const RULE_COAST_NULL = "coastline.geometry";
const RULE_COAST_CLOSED = "coastline.closed-mark";
const RULE_INPUT = "hydro.input";

function finitePosition(p: unknown): p is [number, number] {
  return (
    Array.isArray(p) && p.length === 2 && typeof p[0] === "number" && typeof p[1] === "number" &&
    Number.isFinite(p[0]) && Number.isFinite(p[1])
  );
}

/**
 * Min distance in meters from `point` to the boundary of one province
 * (planar lon/lat projection onto each segment + geodesic residual;
 * wrapped parts measured in the +360 frame). Only used for the tolerance
 * decision on an already-inside position.
 */
function distanceToBoundaryM(point: LonLat, geometry: GeoJsonPolygonGeometry): number {
  const parts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let best = Infinity;
  for (const part of parts) {
    for (const ring of part) {
      const n = ring.length;
      if (n < 2) continue;
      for (let i = 0; i < n - 1; i++) {
        const a = ring[i]!;
        const b = ring[i + 1]!;
        // per-segment frame normalisation: a segment crossing the
        // antimeridian (|dx| > 180) lifts its negative-side vertex by
        // +360; the query point follows when it sits on that side
        let ax = a[0]!;
        let bx = b[0]!;
        if (Math.abs(bx - ax) > 180) {
          if (ax < 0 && bx > 0) ax += 360;
          else if (bx < 0 && ax > 0) bx += 360;
        }
        let px = point.lon;
        if (px < 0 && (ax + bx) / 2 > 180) px += 360;
        const ay = a[1]!;
        const by = b[1]!;
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = 0;
        if (len2 > 0) t = ((px - ax) * dx + (point.lat - ay) * dy) / len2;
        if (t < 0) t = 0;
        if (t > 1) t = 1;
        const qx = ax + t * dx;
        const qy = ay + t * dy;
        // the residual is short (<= the tolerance scale): geodesic length
        // of the planar projection remainder, reported in the raw frame
        const d = vincentyDistanceKm({ lon: qx > 180 ? qx - 360 : qx, lat: qy }, point);
        if (d.ok) {
          const m = d.value * 1000;
          if (m < best) best = m;
        }
      }
    }
  }
  return best;
}

/**
 * Validate the chokepoint on-water rule and the coastline closure rule
 * against a set of land provinces. Pure: never throws, never mutates the
 * inputs; the spatial index is built once per call.
 */
export function validateHydrography(
  chokepoints: readonly HydroChokepointRecord[],
  coastlines: readonly HydroCoastlineRecord[],
  landProvinces: readonly HydroLandProvince[],
  options: HydroValidationOptions = {},
): HydroValidationReport {
  const shoreToleranceM = options.shoreToleranceM ?? 0;

  const census: HydroCensus = {
    straitPositionsChecked: 0,
    straitPositionsOnWater: 0,
    straitPositionsWithinShoreTolerance: 0,
    straitPositionsOnLand: 0,
    canalPositionsExempt: 0,
    coastFeaturesChecked: 0,
    coastMarkedClosed: 0,
    coastMarkedOpen: 0,
    coastMarkMatchesGeometry: 0,
    coastMarkMismatches: 0,
  };
  const issues: HydroIssue[] = [];

  // ---- spatial index over the land provinces (once) -----------------------
  const features: SpatialIndexFeature[] = [];
  for (const p of landProvinces) features.push({ provinceId: p.provinceId, geometry: p.geometry });
  const built = buildSpatialIndex(features);
  if (!built.ok) {
    // a malformed province collection is a structural input error, not a
    // hydrography finding — refuse the whole run with one typed issue
    return {
      ok: false,
      chokepointCount: chokepoints.length,
      coastFeatureCount: coastlines.length,
      issues: [
        {
          code: "GEO-HYD-INPUT-INVALID",
          recordId: "land-provinces",
          positionIndex: -1,
          lineIndex: -1,
          rule: RULE_INPUT,
          detail: `land province collection rejected by the spatial index: ${built.error.code} — ${built.error.detail}`,
        },
      ],
      census,
      shoreToleranceM,
    };
  }
  const index = built.index;
  const geometryById = new Map<number, GeoJsonPolygonGeometry>();
  for (const p of landProvinces) geometryById.set(p.provinceId, p.geometry);

  // ---- chokepoints ---------------------------------------------------------
  for (const cp of chokepoints) {
    if (typeof cp?.id !== "string" || cp.id.length === 0 || !Array.isArray(cp.positions)) {
      issues.push({
        code: "GEO-HYD-INPUT-INVALID",
        recordId: typeof cp?.id === "string" ? cp.id : "unknown",
        positionIndex: -1,
        lineIndex: -1,
        rule: RULE_INPUT,
        detail: "chokepoint record needs a non-empty id and a positions array",
      });
      continue;
    }
    for (let pi = 0; pi < cp.positions.length; pi++) {
      const pos = cp.positions[pi]!;
      if (!finitePosition(pos)) {
        issues.push({
          code: "GEO-HYD-CHOKE-POSITION-INVALID",
          recordId: cp.id,
          positionIndex: pi,
          lineIndex: -1,
          rule: RULE_POSITION,
          detail: `position ${pi} is not a finite [lon, lat] pair`,
        });
        continue;
      }
      const lon = pos[0];
      const lat = pos[1];
      if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
        issues.push({
          code: "GEO-HYD-CHOKE-POSITION-INVALID",
          recordId: cp.id,
          positionIndex: pi,
          lineIndex: -1,
          rule: RULE_POSITION,
          detail: `position ${pi} [${lon}, ${lat}] is outside the WGS84 domain`,
        });
        continue;
      }
      if (!cp.expectOnWater) {
        // CANAL: crossing land by design — documented exemption, never a
        // silent skip (the census row is the audit trail)
        census.canalPositionsExempt += 1;
        continue;
      }
      census.straitPositionsChecked += 1;
      const q = index.queryProvinceAt(lon, lat);
      if (!q.ok) {
        issues.push({
          code: "GEO-HYD-INPUT-INVALID",
          recordId: cp.id,
          positionIndex: pi,
          lineIndex: -1,
          rule: RULE_INPUT,
          detail: `spatial index refused the query: ${q.error.code}`,
        });
        continue;
      }
      if (q.provinceId === null) {
        census.straitPositionsOnWater += 1;
        continue;
      }
      // inside a province: within the documented shore tolerance?
      const geom = geometryById.get(q.provinceId);
      const distM = geom ? distanceToBoundaryM({ lon, lat }, geom) : Infinity;
      if (distM <= shoreToleranceM) {
        census.straitPositionsWithinShoreTolerance += 1;
        continue;
      }
      census.straitPositionsOnLand += 1;
      issues.push({
        code: "GEO-HYD-CHOKE-ON-LAND",
        recordId: cp.id,
        positionIndex: pi,
        lineIndex: -1,
        rule: RULE_ON_WATER,
        detail:
          `position ${pi} [${lon}, ${lat}] lies inside province ${q.provinceId} ` +
          `(${distM === Infinity ? "unmeasured" : `${distM.toFixed(0)} m from its boundary`}) — ` +
          `beyond the ${shoreToleranceM} m shore tolerance`,
      });
    }
  }

  // ---- coastlines ----------------------------------------------------------
  for (const coast of coastlines) {
    if (typeof coast?.srcId !== "string" || coast.srcId.length === 0) {
      issues.push({
        code: "GEO-HYD-INPUT-INVALID",
        recordId: typeof coast?.srcId === "string" ? coast.srcId : "unknown",
        positionIndex: -1,
        lineIndex: -1,
        rule: RULE_INPUT,
        detail: "coastline record needs a non-empty srcId",
      });
      continue;
    }
    census.coastFeaturesChecked += 1;
    if (coast.closed) census.coastMarkedClosed += 1;
    else census.coastMarkedOpen += 1;
    if (coast.lines === null || coast.lines === undefined) {
      issues.push({
        code: "GEO-HYD-COAST-NULL-GEOMETRY",
        recordId: coast.srcId,
        positionIndex: -1,
        lineIndex: -1,
        rule: RULE_COAST_NULL,
        detail: "coastline record has null geometry",
      });
      continue;
    }
    if (!Array.isArray(coast.lines)) {
      issues.push({
        code: "GEO-HYD-INPUT-INVALID",
        recordId: coast.srcId,
        positionIndex: -1,
        lineIndex: -1,
        rule: RULE_INPUT,
        detail: "coastline lines must be an array of line rings",
      });
      continue;
    }
    // the closure claim vs the geometry (a closed mark requires EVERY line
    // ring to repeat its first position; an open mark is correct whenever
    // the feature is NOT a closed ring — i.e. at least one line stays
    // open — so a mixed MultiLineString honestly matches its open mark)
    let allClosed = true;
    for (let li = 0; li < coast.lines.length; li++) {
      const line = coast.lines[li]!;
      if (!Array.isArray(line) || line.length < 2 || !line.every(finitePosition)) {
        issues.push({
          code: "GEO-HYD-INPUT-INVALID",
          recordId: coast.srcId,
          positionIndex: -1,
          lineIndex: li,
          rule: RULE_INPUT,
          detail: `line ${li} is not an array of >= 2 finite [lon, lat] positions`,
        });
        allClosed = false;
        continue;
      }
      const first = line[0]!;
      const last = line[line.length - 1]!;
      const isClosed = first[0] === last[0] && first[1] === last[1];
      if (!isClosed) allClosed = false;
      if (coast.closed && !isClosed) {
        issues.push({
          code: "GEO-HYD-COAST-RING-OPEN",
          recordId: coast.srcId,
          positionIndex: -1,
          lineIndex: li,
          rule: RULE_COAST_CLOSED,
          detail:
            `marked closed but line ${li} does not repeat its first position ` +
            `[${first[0]}, ${first[1]}] != last [${last[0]}, ${last[1]}]`,
        });
      }
    }
    const matches = coast.closed ? allClosed : !allClosed;
    if (matches) census.coastMarkMatchesGeometry += 1;
    else census.coastMarkMismatches += 1;
  }

  // ---- canonical issue order: code, recordId, indices ----------------------
  issues.sort((a, b) => {
    if (a.code !== b.code) return a.code < b.code ? -1 : 1;
    if (a.recordId !== b.recordId) return a.recordId < b.recordId ? -1 : 1;
    if (a.positionIndex !== b.positionIndex) return a.positionIndex - b.positionIndex;
    return a.lineIndex - b.lineIndex;
  });

  return {
    ok: issues.length === 0,
    chokepointCount: chokepoints.length,
    coastFeatureCount: coastlines.length,
    issues,
    census,
    shoreToleranceM,
  };
}
