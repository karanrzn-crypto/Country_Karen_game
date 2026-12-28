/**
 * derive.ts — derived province geometry attributes (WBS-008051).
 *
 * Derives, per province geometry: the authalic area in km2 (GEO.012 method —
 * reuses measure.authalicPolygonAreaKm2), the area-weighted centroid and the
 * WGS84 bounding box. Rule D4 (GEO#restrictions): every derived value is
 * COMPUTED from the source geometry; no eyeballed number is ever recorded.
 *
 * Centroid definition (documented, deterministic): the area-weighted
 * centroid of the polygon drawn in the (lon, authalic-lat) equal-area
 * cylindrical plane — holes carry negative weight, multipolygon parts are
 * combined by area weight — with the resulting authalic latitude inverted
 * back to geodetic latitude by bisection. The equal-area plane makes the
 * weighting exact on the ellipsoid.
 *
 * Bounding-box rule for antimeridian-crossing features (documented): the
 * plain min/max longitudes are used when the feature's longitude span is
 * <= 180 degrees; otherwise the ring is re-evaluated with west-hemisphere
 * longitudes shifted by +360 (so Chukotka-style wraps get a tight box) and
 * the box is reported as [west, south, east, north] with west/east kept in
 * the shifted frame when east > 180 (the renderer unwraps near the datum
 * line the same way).
 */
import {
  authalicLatitude,
  authalicPolygonAreaKm2,
  type GeoJsonPolygon,
  type GeoJsonPolygonGeometry,
  type MeasureError,
} from "./measure.ts";

/** Derived attribute bundle for one province geometry. */
export interface DerivedProvinceAttributes {
  /** Authalic area in km2 (always > 0 for a valid geometry). */
  areaKm2: number;
  /** Area-weighted centroid in the equal-area plane (degrees). */
  centroidLonLat: { lon: number; lat: number };
  /** WGS84 bounding box [west, south, east, north] (degrees; see header). */
  bbox: [number, number, number, number];
}

export type DeriveResult =
  | { ok: true; value: DerivedProvinceAttributes }
  | { ok: false; error: MeasureError };

/** Invert the authalic latitude back to geodetic latitude (bisection). */
function geodeticLatitudeFromAuthalic(beta: number): number {
  let lo = -Math.PI / 2;
  let hi = Math.PI / 2;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (authalicLatitude(mid) < beta) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2 * 180) / Math.PI;
}

/** Signed area and first moments of one ring in the (lon, sin(beta)) plane.
 * Returns null for rings with fewer than 3 distinct vertices. The moments
 * are WINDING-INDEPENDENT after orientation normalisation (the source data
 * mixes CW and CCW outer rings — shapefile convention vs GeoJSON). */
function ringMoments(ring: number[][]): { weight: number; mx: number; my: number } | null {
  const n = ring.length;
  if (n < 3) return null;
  const last = ring[n - 1]!;
  const first = ring[0]!;
  const closed = last[0] === first[0] && last[1] === first[1];
  const m = closed ? n - 1 : n;
  if (m < 3) return null;
  let area2 = 0; // twice the signed area
  let mx2 = 0; // twice the signed x-moment
  let my2 = 0; // twice the signed y-moment
  for (let i = 0; i < m; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % m]!;
    // work in (x = lon radians, y = sin(authalic lat))
    const x1 = (p[0]! * Math.PI) / 180;
    const y1 = Math.sin(authalicLatitude((p[1]! * Math.PI) / 180));
    const x2 = (q[0]! * Math.PI) / 180;
    const y2 = Math.sin(authalicLatitude((q[1]! * Math.PI) / 180));
    const cross = x1 * y2 - x2 * y1;
    area2 += cross;
    mx2 += (x1 + x2) * cross;
    my2 += (y1 + y2) * cross;
  }
  if (area2 === 0) return null;
  // orientation normalisation: a CW ring (area2 < 0) flips every moment so
  // that its |area| weight enters the centroid with the correct sign
  const sign = area2 > 0 ? 1 : -1;
  return { weight: Math.abs(area2), mx: sign * mx2, my: sign * my2 };
}

/** Longitude span helper: max-min over raw longitudes (degrees). */
function lonSpan(rings: number[][][]): number {
  let min = Infinity;
  let max = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      const lon = p[0]!;
      if (lon < min) min = lon;
      if (lon > max) max = lon;
    }
  }
  return max - min;
}

/** Wrap west-hemisphere longitudes by +360 (antimeridian frame). */
function wrapLon(lon: number): number {
  return lon < 0 ? lon + 360 : lon;
}

/**
 * Derive area/centroid/bbox for one province geometry.
 *
 * The centroid of a multipolygon is the area-weighted combination of its
 * parts (holes negative); a part whose outer ring is degenerate is skipped.
 * When no usable ring exists the measure-area error is returned unchanged.
 */
export function deriveProvinceAttributes(geometry: GeoJsonPolygonGeometry): DeriveResult {
  const parts: GeoJsonPolygon[] =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;

  const area = authalicPolygonAreaKm2(geometry);
  if (!area.ok) return { ok: false, error: area.error };

  // antimeridian frame decision (documented header rule)
  const allRings: number[][][] = [];
  for (const part of parts) for (const ring of part) allRings.push(ring);
  const useWrappedFrame = allRings.length > 0 && lonSpan(allRings) > 180;

  // centroid: area-weighted moments in the (lon, sin beta) plane
  let sumWeight = 0;
  let sumMx = 0;
  let sumMy = 0;
  for (const part of parts) {
    if (part.length === 0) continue;
    const shifted = useWrappedFrame
      ? part.map((ring) => ring.map((p) => [wrapLon(p[0]!), p[1]!] as number[]))
      : part;
    const outer = ringMoments(shifted[0]!);
    if (!outer) continue;
    let partW = outer.weight;
    let partMx = outer.mx;
    let partMy = outer.my;
    for (let h = 1; h < shifted.length; h++) {
      const hole = ringMoments(shifted[h]!);
      if (!hole) continue;
      partW -= hole.weight;
      partMx -= hole.mx;
      partMy -= hole.my;
    }
    sumWeight += partW;
    sumMx += partMx;
    sumMy += partMy;
  }

  // bbox in the chosen frame
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const p of allRings) {
    for (const c of p) {
      const lon = useWrappedFrame ? wrapLon(c[0]!) : c[0]!;
      const lat = c[1]!;
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
  }

  let centroidLon: number;
  let centroidLat: number;
  if (Math.abs(sumWeight) < 1e-18) {
    // zero-area in the projection plane (e.g. a pure meridian sliver):
    // fall back to the first vertex — deterministic and documented
    const first = allRings[0]?.[0] ?? [0, 0];
    centroidLon = useWrappedFrame ? wrapLon(first[0]!) : first[0]!;
    centroidLat = first[1]!;
  } else {
    centroidLon = ((sumMx / (3 * sumWeight)) * 180) / Math.PI;
    centroidLat = geodeticLatitudeFromAuthalic(Math.asin(clamp(sumMy / (3 * sumWeight), -1, 1)));
    if (Math.abs(centroidLat) >= 90 - 1e-7) {
      // POLE RULE (documented): a pole-encircling cap (Antarctica) has its
      // area-weighted centroid AT the pole, where longitude is undefined —
      // the moments formula then returns an arbitrary lon. The deterministic
      // convention clamps the latitude to the pole and takes the centre of
      // the bbox as the (frame-consistent) longitude.
      centroidLon = (west + east) / 2;
      centroidLat = centroidLat > 0 ? 90 : -90;
    }
  }
  // NOTE: in the wrapped frame the centroid STAYS wrapped (lon may exceed
  // 180) so that it is always inside the reported bbox frame — the renderer
  // unwraps near the datum line exactly like it unwraps the box edges.

  return {
    ok: true,
    value: {
      areaKm2: area.value,
      centroidLonLat: { lon: centroidLon, lat: centroidLat },
      bbox: [west, south, east, north],
    },
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
