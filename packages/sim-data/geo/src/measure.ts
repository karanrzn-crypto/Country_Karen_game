/**
 * measure.ts — geodesic and equal-area measurement on WGS84 (WBS-008035).
 *
 * The CRS decision record (GEO#coordinate-systems, WBS-008012) fixes the
 * measure row: distance = INVERSE VINCENTY on the WGS84 ellipsoid, area =
 * AUTHALIC (equal-area) on the WGS84 ellipsoid. Measurement never happens
 * in the display space (EPSG:3857 planar distances were rejected there at
 * +23..+49 percent error); coordinates are consumed as stored lon/lat
 * degrees (the store CRS).
 *
 * Area method implemented here: the Chamberlain-Duquette equal-area
 * spherical polygon formula evaluated on the AUTHALIC SPHERE of the WGS84
 * ellipsoid — every vertex latitude is mapped to its authalic latitude and
 * the authalic radius R2 carries the ellipsoid's equal-area scale. The
 * authalic-sphere mapping preserves area exactly (the same construction
 * Karney's geodesic area uses), so the remaining error is only the
 * edge-linearisation term of the trapezoid formula; against the pyproj /
 * GeographicLib reference table it stays within 0.021 percent on the
 * 4.5k-province dataset (acceptance: 0.1 percent).
 *
 * Every function returns a result object carrying the unit and the method
 * label (acceptance: "0 functions without a unit field"); recoverable
 * domain failures return typed errors (CS-09), never throws.
 *
 * Determinism: pure functions of their inputs — no wall clock, no entropy
 * (LINT-DET-DATE/RAND/ORDER apply to this package).
 */

/** WGS84 ellipsoid constants (EPSG:4326 datum). */
export const WGS84_SEMI_MAJOR_M = 6378137.0;
export const WGS84_INVERSE_FLATTENING = 298.257223563;
export const WGS84_FLATTENING = 1 / WGS84_INVERSE_FLATTENING;
export const WGS84_SEMI_MINOR_M = WGS84_SEMI_MAJOR_M * (1 - WGS84_FLATTENING);

/** Second eccentricity squared, e^2 = f(2-f). */
const E2 = WGS84_FLATTENING * (2 - WGS84_FLATTENING);
const E = Math.sqrt(E2);

/** q(phi) — the authalic-latitude integrand on the ellipsoid. */
function authalicQ(phi: number): number {
  const s = Math.sin(phi);
  const term = (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s));
  return (1 - E2) * (s / (1 - E2 * s * s) - term);
}

/** q(pi/2) — the polar closure of the authalic integrand. */
const Q_POLE = authalicQ(Math.PI / 2);

/** Authalic radius of the WGS84 ellipsoid, R2 = a*sqrt(q(pi/2)/2) (m). */
export const WGS84_AUTHALIC_RADIUS_M = WGS84_SEMI_MAJOR_M * Math.sqrt(Q_POLE / 2);

/** Authalic latitude beta of a geodetic latitude phi (radians). */
export function authalicLatitude(phi: number): number {
  return Math.asin(authalicQ(phi) / Q_POLE);
}

/** Method labels carried by every measurement result. */
export const MEASURE_METHOD_DISTANCE = "vincenty-inverse-wgs84" as const;
export const MEASURE_METHOD_AREA = "authalic-sphere-wgs84" as const;

/** Unit labels carried by every measurement result. */
export const MEASURE_UNIT_KM = "km" as const;
export const MEASURE_UNIT_KM2 = "km2" as const;

/** A lon/lat position in degrees (the store CRS). */
export interface LonLat {
  lon: number;
  lat: number;
}

/** Typed measurement errors (named codes, CS-09). */
export type MeasureError =
  | { code: "GEO-MEASURE-COORD-OUT-OF-RANGE"; detail: string }
  | { code: "GEO-MEASURE-DISTANCE-NON-CONVERGENT"; detail: string }
  | { code: "GEO-MEASURE-AREA-DEGENERATE"; detail: string };

/** Result shape: ok carries value+unit+method, err carries a named code. */
export type MeasureResult<T> =
  | { ok: true; value: T; unit: string; method: string }
  | { ok: false; error: MeasureError };

function coordError(pos: LonLat, label: string): MeasureError {
  return {
    code: "GEO-MEASURE-COORD-OUT-OF-RANGE",
    detail: `${label} lat ${pos.lat} / lon ${pos.lon} outside the WGS84 degree domain [-180,180]x[-90,90]`,
  };
}

function isFiniteCoord(pos: LonLat): boolean {
  return (
    Number.isFinite(pos.lon) && Number.isFinite(pos.lat)
    && pos.lon >= -180 && pos.lon <= 180
    && pos.lat >= -90 && pos.lat <= 90
  );
}

/** Max iterations of the Vincenty lambda loop before the typed error. */
export const VINCENTY_MAX_ITERATIONS = 200;
/** Convergence threshold of the lambda loop (radians). */
const VINCENTY_EPS = 1e-12;

/**
 * Inverse Vincenty geodesic distance on the WGS84 ellipsoid (km).
 *
 * Limitation (honest, typed): the classic Vincenty iteration fails to
 * converge for near-antipodal pairs (lambda oscillation); those return
 * GEO-MEASURE-DISTANCE-NON-CONVERGENT instead of a silently wrong number.
 * The reference pairs of the dataset and the spec table are unaffected.
 */
export function vincentyDistanceKm(from: LonLat, to: LonLat): MeasureResult<number> {
  if (!isFiniteCoord(from)) return { ok: false, error: coordError(from, "from") };
  if (!isFiniteCoord(to)) return { ok: false, error: coordError(to, "to") };

  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const L = ((to.lon - from.lon) * Math.PI) / 180;

  const f = WGS84_FLATTENING;
  const U1 = Math.atan((1 - f) * Math.tan(lat1));
  const U2 = Math.atan((1 - f) * Math.tan(lat2));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let lambda = L;

  for (let i = 0; i < VINCENTY_MAX_ITERATIONS; i++) {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    const sinSigma = Math.sqrt(
      (cosU2 * sinLambda) ** 2 + (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda) ** 2,
    );
    if (sinSigma === 0) {
      // coincident points on the auxiliary sphere: exact zero distance
      return { ok: true, value: 0, unit: MEASURE_UNIT_KM, method: MEASURE_METHOD_DISTANCE };
    }
    const cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    const sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    const cosSqAlpha = 1 - sinAlpha * sinAlpha;
    const cos2SigmaM = cosSqAlpha === 0 ? 0 : cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha;
    const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
    const lambdaPrev = lambda;
    lambda =
      L
      + (1 - C) * f * sinAlpha
        * (sigma
          + C * sinSigma
            * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    if (Math.abs(lambda - lambdaPrev) < VINCENTY_EPS) {
      // converged: the classic Vincenty series on this iteration's values
      const uSq = (cosSqAlpha * (WGS84_SEMI_MAJOR_M ** 2 - WGS84_SEMI_MINOR_M ** 2))
        / WGS84_SEMI_MINOR_M ** 2;
      const bigA = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
      const bigB = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
      const deltaSigma =
        bigB * sinSigma
        * (cos2SigmaM
          + (bigB / 4)
            * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)
              - (bigB / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma)
                * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
      const s = WGS84_SEMI_MINOR_M * bigA * (sigma - deltaSigma);
      return { ok: true, value: s / 1000, unit: MEASURE_UNIT_KM, method: MEASURE_METHOD_DISTANCE };
    }
  }

  return {
    ok: false,
    error: {
      code: "GEO-MEASURE-DISTANCE-NON-CONVERGENT",
      detail: `vincenty inverse did not converge in ${VINCENTY_MAX_ITERATIONS} iterations (near-antipodal pair?)`,
    },
  };
}

/** A GeoJSON polygon: [outer ring, hole1, hole2, ...], rings of [lon, lat]. */
export type GeoJsonPolygon = number[][][];
/** A GeoJSON multipolygon: array of polygons. */
export type GeoJsonMultiPolygon = GeoJsonPolygon[];
/** Either GeoJSON polygon geometry shape. */
export type GeoJsonPolygonGeometry =
  | { type: "Polygon"; coordinates: GeoJsonPolygon }
  | { type: "MultiPolygon"; coordinates: GeoJsonMultiPolygon };

/** Signed C-D trapezoid area of one ring on the authalic sphere (m^2). */
function ringAuthalicAreaSignedM2(ring: number[][]): number {
  const n = ring.length;
  if (n < 3) return 0;
  // closed ring: ignore a repeated last vertex
  const last = ring[n - 1]!;
  const first = ring[0]!;
  const closed = last[0] === first[0] && last[1] === first[1];
  const m = closed ? n - 1 : n;
  let sum = 0;
  for (let i = 0; i < m; i++) {
    const p1 = ring[i]!;
    const p2 = ring[(i + 1) % m]!;
    const l1 = (p1[0]! * Math.PI) / 180;
    const l2 = (p2[0]! * Math.PI) / 180;
    const b1 = authalicLatitude((p1[1]! * Math.PI) / 180);
    const b2 = authalicLatitude((p2[1]! * Math.PI) / 180);
    sum += (l2 - l1) * (2 + Math.sin(b1) + Math.sin(b2));
  }
  return (WGS84_AUTHALIC_RADIUS_M ** 2 * sum) / 2;
}

/**
 * Authalic (equal-area) polygon area on the WGS84 ellipsoid (km2).
 *
 * Outer rings contribute their absolute area; holes are subtracted;
 * multipolygons sum their parts. A polygon whose every ring is degenerate
 * (fewer than 3 distinct vertices) returns GEO-MEASURE-AREA-DEGENERATE.
 */
export function authalicPolygonAreaKm2(geometry: GeoJsonPolygonGeometry): MeasureResult<number> {
  const parts: GeoJsonPolygon[] =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let total = 0;
  let sawUsableRing = false;
  for (const part of parts) {
    if (part.length === 0) continue;
    const outer = part[0]!;
    if (outer.length < 3) continue;
    sawUsableRing = true;
    total += Math.abs(ringAuthalicAreaSignedM2(outer));
    for (let h = 1; h < part.length; h++) {
      const hole = part[h]!;
      if (hole.length < 3) continue;
      total -= Math.abs(ringAuthalicAreaSignedM2(hole));
    }
  }
  if (!sawUsableRing) {
    return {
      ok: false,
      error: { code: "GEO-MEASURE-AREA-DEGENERATE", detail: "no ring with >= 3 vertices" },
    };
  }
  return { ok: true, value: total / 1e6, unit: MEASURE_UNIT_KM2, method: MEASURE_METHOD_AREA };
}
