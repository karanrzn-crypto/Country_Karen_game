/**
 * settlement.ts — settlement record model + validator (WBS-008049).
 *
 * The GEO.043 settlement record: a simulation entity with EITHER a point
 * (default: WGS84 lon/lat) OR a polygonal footprint — never both, never
 * neither — and EXACTLY ONE parent province that must exist and be valid.
 *
 *  - GEOMETRY (spec rule "point or footprint"): the builder-side input
 *    carries optional `point` and optional `footprint`; exactly one must
 *    be present. A footprint is a REFERENCE into an audited polygon
 *    source (ASM-GEO-05 — footprints are only allowed when a polygonal
 *    source has been licensed; none is in the committed pipeline yet)
 *    and MUST carry its bounding box: a footprint record without a bbox
 *    is rejected (the acceptance's "0 footprint records without a
 *    bounding box").
 *  - PARENT (spec rule "exactly one existing and valid province"): the
 *    builder resolves the geometry against the province dataset
 *    (point-in-province via the WBS-008050 spatial index, or the
 *    footprint overlay) and hands the CANDIDATE parents to the
 *    validator. Zero candidates (a point at sea, a footprint on no
 *    province) and two-or-more candidates (a footprint crossing a
 *    shared border before the ASM-GEO-08 deterministic tie-break
 *    repair) are both REJECTED — the repair is the builder's job; the
 *    validator is the gate. When `knownProvinceIds` is provided, the
 *    single parent must also be a member of it (the "existing" rule).
 *  - FIELD OWNERSHIP (spec rule): settlement VALUES — population,
 *    economy, city rendering — are owned by POP and URB. The validator
 *    therefore rejects inputs carrying `population` or `economy` fields
 *    with the typed ownership error.
 *  - ID (GEO#id-lifecycle, frozen ASM-GEO-02): settlementId is a uint32
 *    from the monotonic per-namespace counter (1..MAX_ID, zero never
 *    valid, no recycling — AUTO-043). The single-record validator checks
 *    the domain; the batch validator additionally enforces strictly
 *    ascending unique ids (the monotonic counter invariant).
 *
 * Determinism: pure validation over the input, no clock, no entropy, no
 * Map/Set iteration (LINT-DET-DATE/RAND/ORDER).
 */
import { MAX_ID, MIN_ID } from "./ids.ts";

/** Settlement size class (GEO.043, proposed enum). */
export type SettlementClass = "city" | "town" | "village";

/** The three enum members, frozen order for messages and tests. */
export const SETTLEMENT_CLASSES: readonly SettlementClass[] = ["city", "town", "village"];

/** Builder-side flags (GEO.043, proposed fields). */
export interface SettlementFlagsInput {
  isCoastal?: boolean;
  /** The entity key this settlement is the capital of (country/province key). */
  isCapitalOf?: string;
}

/** The normalised flags (only the present keys). */
export interface SettlementFlags {
  isCoastal?: boolean;
  isCapitalOf?: string;
}

/** Point geometry input: WGS84 lon/lat. */
export interface SettlementPointInput {
  lon: number;
  lat: number;
}

/** Footprint geometry input: a reference into an audited polygon source
 *  plus the MANDATORY bounding box [west, south, east, north]. */
export interface SettlementFootprintInput {
  footprintRef: string;
  bbox?: [number, number, number, number];
}

/** Builder-side settlement input (pre-normalisation). */
export interface SettlementRecordInput {
  settlementId: number;
  /** i18n name key (non-empty). */
  nameKey: string;
  class: SettlementClass;
  /** Exactly one of `point` / `footprint` (spec: at any moment exactly one is valid). */
  point?: SettlementPointInput;
  footprint?: SettlementFootprintInput;
  /** Candidate parent provinces resolved from the geometry (any order);
   *  EXACTLY ONE is required. */
  parentProvinceIds: number[];
  flags?: SettlementFlagsInput;
  /** FORBIDDEN ownership fields (POP/URB own settlement values) — any
   *  non-undefined value is rejected. */
  population?: unknown;
  economy?: unknown;
}

/** The validated geometry (discriminated, exactly one form). */
export type SettlementGeometry =
  | { kind: "point"; lon: number; lat: number }
  | { kind: "footprint"; footprintRef: string; bbox: [number, number, number, number] };

/** The validated, normalised settlement record. */
export interface SettlementRecord {
  settlementId: number;
  nameKey: string;
  class: SettlementClass;
  geometry: SettlementGeometry;
  /** The exactly-one parent province. */
  parentProvinceId: number;
  flags: SettlementFlags;
}

/** Typed settlement errors (named codes, CS-09). */
export type SettlementError =
  | { code: "GEO-SET-ID-INVALID"; detail: string }
  | { code: "GEO-SET-ID-DUPLICATE"; detail: string }
  | { code: "GEO-SET-NAME-INVALID"; detail: string }
  | { code: "GEO-SET-CLASS-INVALID"; detail: string }
  | { code: "GEO-SET-GEOMETRY-INVALID"; detail: string }
  | { code: "GEO-SET-POINT-INVALID"; detail: string }
  | { code: "GEO-SET-FOOTPRINT-REF-INVALID"; detail: string }
  | { code: "GEO-SET-FOOTPRINT-BBOX-MISSING"; detail: string }
  | { code: "GEO-SET-FOOTPRINT-BBOX-INVALID"; detail: string }
  | { code: "GEO-SET-PARENT-COUNT"; detail: string }
  | { code: "GEO-SET-PARENT-INVALID"; detail: string }
  | { code: "GEO-SET-FLAGS-INVALID"; detail: string }
  | { code: "GEO-SET-FIELD-OWNERSHIP"; detail: string };

/** Validation options. */
export interface SettlementValidationOptions {
  /** The known province ids (e.g. the committed dataset ids). When
   *  provided, the single parent must be a member — the "existing and
   *  valid province" rule. */
  knownProvinceIds?: ReadonlySet<number> | readonly number[];
}

export type SettlementValidationResult =
  | { ok: true; record: SettlementRecord }
  | { ok: false; error: SettlementError };

export type SettlementBatchResult =
  | { ok: true; records: SettlementRecord[] }
  | { ok: false; error: SettlementError; index: number };

function isUint32Id(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_ID && value <= MAX_ID;
}

function knownSetOf(options?: SettlementValidationOptions): ReadonlySet<number> | null {
  const known = options?.knownProvinceIds;
  if (!known) return null;
  if (known instanceof Set) return known;
  return new Set(known);
}

/**
 * Validate ONE builder-side settlement input and normalise it.
 *
 * Checks run in a fixed documented order (id, name, class, geometry,
 * parents, flags, ownership) so the typed error of a multi-defect input
 * is deterministic.
 */
export function validateSettlementRecord(
  input: SettlementRecordInput,
  options?: SettlementValidationOptions,
): SettlementValidationResult {
  // ---- id -----------------------------------------------------------------
  if (!isUint32Id(input.settlementId)) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-ID-INVALID",
        detail: `settlementId must be an integer in ${MIN_ID}..${MAX_ID} (monotonic uint32 counter, ASM-GEO-02), got ${input.settlementId}`,
      },
    };
  }
  // ---- name ---------------------------------------------------------------
  if (typeof input.nameKey !== "string" || input.nameKey.trim().length === 0) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-NAME-INVALID",
        detail: `nameKey must be a non-empty string, got ${JSON.stringify(input.nameKey)}`,
      },
    };
  }
  // ---- class --------------------------------------------------------------
  if (!SETTLEMENT_CLASSES.includes(input.class)) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-CLASS-INVALID",
        detail: `class must be one of ${SETTLEMENT_CLASSES.join(" | ")}, got ${JSON.stringify(input.class)}`,
      },
    };
  }
  // ---- geometry: exactly one of point / footprint ---------------------------
  // (in-wave hardening, P05 wave 7 / WBS-008055: a PRESENT key of the wrong
  // type — null or a non-object — is a typed refusal, never a crash; the
  // consolidated schema gate feeds untrusted rows through this validator)
  if (input.point !== undefined && (input.point === null || typeof input.point !== "object")) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-POINT-INVALID",
        detail: `point must be a {lon, lat} object when present, got ${JSON.stringify(input.point)}`,
      },
    };
  }
  if (input.footprint !== undefined && (input.footprint === null || typeof input.footprint !== "object")) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-FOOTPRINT-REF-INVALID",
        detail: `footprint must be a {footprintRef, bbox} object when present, got ${JSON.stringify(input.footprint)}`,
      },
    };
  }
  const hasPoint = input.point !== undefined;
  const hasFootprint = input.footprint !== undefined;
  if (hasPoint === hasFootprint) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-GEOMETRY-INVALID",
        detail:
          hasPoint
            ? "both point and footprint given — exactly one must be present (GEO.043)"
            : "neither point nor footprint given — exactly one must be present (GEO.043)",
      },
    };
  }
  let geometry: SettlementGeometry;
  if (hasPoint) {
    const p = input.point!;
    if (
      !Number.isFinite(p.lon) || !Number.isFinite(p.lat) ||
      p.lon < -180 || p.lon > 180 || p.lat < -90 || p.lat > 90
    ) {
      return {
        ok: false,
        error: {
          code: "GEO-SET-POINT-INVALID",
          detail: `point must be finite WGS84 lon/lat, got (${p.lon}, ${p.lat})`,
        },
      };
    }
    geometry = { kind: "point", lon: p.lon, lat: p.lat };
  } else {
    const f = input.footprint!;
    if (typeof f.footprintRef !== "string" || f.footprintRef.trim().length === 0) {
      return {
        ok: false,
        error: {
          code: "GEO-SET-FOOTPRINT-REF-INVALID",
          detail: `footprintRef must be a non-empty string, got ${JSON.stringify(f.footprintRef)}`,
        },
      };
    }
    const bbox = f.bbox;
    if (bbox === undefined) {
      return {
        ok: false,
        error: {
          code: "GEO-SET-FOOTPRINT-BBOX-MISSING",
          detail: `footprint ${f.footprintRef} carries no bounding box — 0 footprint records without a bbox (WBS-008049 acceptance)`,
        },
      };
    }
    const [west, south, east, north] = bbox;
    if (
      !Number.isFinite(west) || !Number.isFinite(south) ||
      !Number.isFinite(east) || !Number.isFinite(north) ||
      west > east || south > north ||
      west < -180 || east > 180 || south < -90 || north > 90
    ) {
      return {
        ok: false,
        error: {
          code: "GEO-SET-FOOTPRINT-BBOX-INVALID",
          detail:
            `bbox must be [west, south, east, north] with finite WGS84 values and ` +
            `west <= east, south <= north, got ${JSON.stringify(bbox)}`,
        },
      };
    }
    geometry = { kind: "footprint", footprintRef: f.footprintRef, bbox: [west, south, east, north] };
  }
  // ---- parents: exactly one -------------------------------------------------
  const parents = input.parentProvinceIds;
  if (!Array.isArray(parents) || parents.length !== 1) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-PARENT-COUNT",
        detail:
          `exactly one parent province is required (GEO.043); settlement ${input.settlementId} ` +
          `resolved ${parents === undefined ? "no parent list" : `${parents.length} candidates`} — ` +
          `0 candidates means no covering province; 2+ means an unrepaired border-crossing (ASM-GEO-08 repair is the builder's job)`,
      },
    };
  }
  const parentProvinceId = parents[0]!;
  if (!isUint32Id(parentProvinceId)) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-PARENT-INVALID",
        detail: `parentProvinceId must be an integer in ${MIN_ID}..${MAX_ID}, got ${parentProvinceId}`,
      },
    };
  }
  const known = knownSetOf(options);
  if (known !== null && !known.has(parentProvinceId)) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-PARENT-INVALID",
        detail: `parentProvinceId ${parentProvinceId} is not a known province (the "existing and valid" rule, GEO.043)`,
      },
    };
  }
  // ---- flags -----------------------------------------------------------------
  const flagsIn = input.flags;
  const flags: SettlementFlags = {};
  if (flagsIn !== undefined && (flagsIn === null || typeof flagsIn !== "object")) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-FLAGS-INVALID",
        detail: `flags must be an object when present, got ${JSON.stringify(flagsIn)}`,
      },
    };
  }
  if (flagsIn !== undefined) {
    if (flagsIn.isCoastal !== undefined && typeof flagsIn.isCoastal !== "boolean") {
      return {
        ok: false,
        error: {
          code: "GEO-SET-FLAGS-INVALID",
          detail: `flags.isCoastal must be a boolean, got ${JSON.stringify(flagsIn.isCoastal)}`,
        },
      };
    }
    if (flagsIn.isCapitalOf !== undefined) {
      if (typeof flagsIn.isCapitalOf !== "string" || flagsIn.isCapitalOf.trim().length === 0) {
        return {
          ok: false,
          error: {
            code: "GEO-SET-FLAGS-INVALID",
            detail: `flags.isCapitalOf must be a non-empty entity key, got ${JSON.stringify(flagsIn.isCapitalOf)}`,
          },
        };
      }
    }
    if (flagsIn.isCoastal !== undefined) flags.isCoastal = flagsIn.isCoastal;
    if (flagsIn.isCapitalOf !== undefined) flags.isCapitalOf = flagsIn.isCapitalOf;
  }
  // ---- field ownership (POP/URB own settlement values) ------------------------
  if (input.population !== undefined) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-FIELD-OWNERSHIP",
        detail: `settlement ${input.settlementId} carries a population value — settlement VALUES are owned by POP (GEO.043 field ownership)`,
      },
    };
  }
  if (input.economy !== undefined) {
    return {
      ok: false,
      error: {
        code: "GEO-SET-FIELD-OWNERSHIP",
        detail: `settlement ${input.settlementId} carries an economy value — settlement VALUES are owned by POP/URB (GEO.043 field ownership)`,
      },
    };
  }
  return {
    ok: true,
    record: {
      settlementId: input.settlementId,
      nameKey: input.nameKey,
      class: input.class,
      geometry,
      parentProvinceId,
      flags,
    },
  };
}

/**
 * Validate a settlement BATCH: every record must pass
 * `validateSettlementRecord` AND the settlementIds must be strictly
 * ascending and unique — the monotonic never-recycled counter invariant
 * of the settlement namespace (GEO#id-lifecycle rules 1-2, AUTO-043).
 *
 * The result carries the failing index on the first defect (fixed order:
 * record-by-record, ascending).
 */
export function validateSettlementBatch(
  inputs: readonly SettlementRecordInput[],
  options?: SettlementValidationOptions,
): SettlementBatchResult {
  const records: SettlementRecord[] = [];
  let previousId = 0;
  const seen = new Set<number>();
  for (let i = 0; i < inputs.length; i++) {
    const single = validateSettlementRecord(inputs[i]!, options);
    if (!single.ok) {
      return { ok: false, error: single.error, index: i };
    }
    const id = single.record.settlementId;
    if (seen.has(id)) {
      return {
        ok: false,
        error: {
          code: "GEO-SET-ID-DUPLICATE",
          detail: `settlementId ${id} appears again at index ${i} — ids are unique (no recycling, AUTO-043)`,
        },
        index: i,
      };
    }
    if (id < previousId) {
      return {
        ok: false,
        error: {
          code: "GEO-SET-ID-INVALID",
          detail: `settlementId ${id} at index ${i} breaks the monotonic counter (previous ${previousId}, GEO#id-lifecycle rule 1)`,
        },
        index: i,
      };
    }
    seen.add(id);
    previousId = id;
    records.push(single.record);
  }
  return { ok: true, records };
}
