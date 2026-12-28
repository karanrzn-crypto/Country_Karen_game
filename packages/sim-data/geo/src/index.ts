/**
 * @farmandeh/geo — public anchor (P05 wave 1).
 *
 * The geo data package exposes exactly two public groups in this wave
 * (ADR-0002 amendment 2026-12-28; owner GEO):
 *
 *  - MEASUREMENT — geodesic distance (inverse Vincenty) and authalic
 *    equal-area polygon area on the WGS84 ellipsoid, every result carrying
 *    its unit and method label (WBS-008035, GEO#coordinate-systems).
 *  - DERIVATION — per-province derived attributes (area, area-weighted
 *    centroid, antimeridian-aware bbox) computed from source geometry
 *    (WBS-008051, rule D4: computed only, never eyeballed).
 *
 * Version stamp: GEO_API_VERSION=1. Adding exports is backward compatible;
 * changing a published shape bumps this version and is recorded in the
 * workbook ledger. The package is a LEAF: it imports no workspace package
 * and no external dependency.
 */
import {
  authalicLatitude,
  authalicPolygonAreaKm2,
  vincentyDistanceKm,
  WGS84_AUTHALIC_RADIUS_M,
  WGS84_FLATTENING,
  WGS84_INVERSE_FLATTENING,
  WGS84_SEMI_MAJOR_M,
  WGS84_SEMI_MINOR_M,
  type GeoJsonMultiPolygon,
  type GeoJsonPolygon,
  type GeoJsonPolygonGeometry,
  type LonLat,
  type MeasureError,
  type MeasureResult,
} from "./measure.ts";
import { deriveProvinceAttributes, type DerivedProvinceAttributes, type DeriveResult } from "./derive.ts";

export const GEO_API_VERSION = 1;

// ---- measurement group (WBS-008035) ------------------------------------
export {
  authalicLatitude,
  authalicPolygonAreaKm2,
  vincentyDistanceKm,
  WGS84_AUTHALIC_RADIUS_M,
  WGS84_FLATTENING,
  WGS84_INVERSE_FLATTENING,
  WGS84_SEMI_MAJOR_M,
  WGS84_SEMI_MINOR_M,
};
export type { GeoJsonMultiPolygon, GeoJsonPolygon, GeoJsonPolygonGeometry, LonLat, MeasureError, MeasureResult };

// ---- derivation group (WBS-008051) --------------------------------------
export { deriveProvinceAttributes };
export type { DerivedProvinceAttributes, DeriveResult };
