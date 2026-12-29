/**
 * territory-layers.ts — the per-province legal / control / claims layer
 * references (WBS-008026).
 *
 * Adds the THREE INDEPENDENT LAYER FIELDS of the territory model to the
 * province record, as references BY STABLE ID (GEO#territory-layers):
 *
 *  - legalSovereignId — the LEGAL sovereign (country-namespace stable id,
 *    ids.ts ASM-GEO-02); null = no legal sovereign (terra nullius).
 *  - controllerId — the DE-FACTO controller; null = uncontrolled. Legal
 *    and de-facto may legitimately differ — that difference IS the
 *    occupation/annexation signal this model exists to carry.
 *  - claimantIds — the set of countries claiming the province (ascending,
 *    unique; possibly empty).
 *
 * The three fields are INDEPENDENT: no cross-field rule constrains them
 * (a claimant may equal the sovereign; the controller may be a claimant
 * or none of them). Transfers, splits, merges and every other TRANSITION
 * are TER's domain and are deliberately NOT modelled here — this module
 * is only the record + its gate.
 *
 * The validator enforces:
 *  - FIELD PRESENCE: every layer field's KEY must be present on the input
 *    (a missing key is the typed GEO-TER-FIELD-MISSING error naming the
 *    field — "no layer field may be absent"; an explicit null is the
 *    legitimate "none" value);
 *  - ID DOMAIN: sovereign/controller/claimants must be uint32 ids inside
 *    the COUNTRY namespace's two seeded blocks (ISO 1..999 or reserved
 *    >= 1_000_000, ids.ts) — anything else is GEO-TER-COUNTRY-INVALID;
 *  - KNOWN IDS: when knownCountryIds is provided, every referenced id
 *    must be a member (GEO-TER-COUNTRY-UNKNOWN) — the "unknown ID"
 *    refusal of the acceptance; same for provinceId vs knownProvinceIds;
 *  - CLAIMANT SET: duplicates are rejected (GEO-TER-CLAIMANT-DUPLICATE);
 *    the normalised record stores the ascending unique list;
 *  - ROUND-TRIP: the normalised record survives a JSON round trip with
 *    ZERO field loss (re-validating the serialised record returns the
 *    identical record — the acceptance's "round-trip keeps 0 field loss").
 *
 * Determinism: pure validation, no clock, no entropy, Map/Set for point
 * lookups only (LINT-DET-DATE/RAND/ORDER).
 */
import {
  COUNTRY_ISO_MAX,
  COUNTRY_RESERVED_BASE,
  MAX_ID,
  MIN_ID,
} from "./ids.ts";

/** Typed territory-layer errors (named codes, CS-09). */
export type TerritoryErrorCode =
  | "GEO-TER-ROW-INVALID"
  | "GEO-TER-PROVINCE-INVALID"
  | "GEO-TER-PROVINCE-UNKNOWN"
  | "GEO-TER-FIELD-MISSING"
  | "GEO-TER-COUNTRY-INVALID"
  | "GEO-TER-COUNTRY-UNKNOWN"
  | "GEO-TER-CLAIMANT-DUPLICATE"
  | "GEO-TER-PROVINCE-DUPLICATE";

export interface TerritoryError {
  code: TerritoryErrorCode;
  /** The rule name (machine-searchable "territory.<rule>"). */
  rule: string;
  index: number;
  detail: string;
}

/** Builder-side input (pre-normalisation; layer keys REQUIRED, values may be null/empty). */
export interface TerritoryLayerInput {
  provinceId: number;
  /** Legal sovereign country id — key must be present; null = none. */
  legalSovereignId?: number | null;
  /** De-facto controller country id — key must be present; null = none. */
  controllerId?: number | null;
  /** Claimant country ids — key must be present; possibly empty. */
  claimantIds?: number[];
}

/** The validated, normalised territory layer record. */
export interface TerritoryLayerRecord {
  provinceId: number;
  legalSovereignId: number | null;
  controllerId: number | null;
  /** Ascending unique claimant ids. */
  claimantIds: number[];
}

export interface TerritoryValidationOptions {
  /** Known country ids (e.g. the scenario's country table). When provided,
   *  every referenced id must be a member. */
  knownCountryIds?: ReadonlySet<number> | readonly number[];
  /** Known province ids. When provided, provinceId must be a member. */
  knownProvinceIds?: ReadonlySet<number> | readonly number[];
}

export type TerritoryValidationResult =
  | { ok: true; record: TerritoryLayerRecord }
  | { ok: false; error: TerritoryError };

export type TerritoryBatchResult =
  | { ok: true; records: TerritoryLayerRecord[] }
  | { ok: false; error: TerritoryError; index: number };

/** Is `value` a uint32 id inside the country namespace's seeded blocks? */
function isCountryId(value: number): boolean {
  if (!Number.isInteger(value) || value < MIN_ID || value > MAX_ID) return false;
  return value <= COUNTRY_ISO_MAX || value >= COUNTRY_RESERVED_BASE;
}

function toSet(value: ReadonlySet<number> | readonly number[] | undefined): Set<number> | null {
  if (value === undefined) return null;
  if (value instanceof Set) return value;
  return new Set(value);
}

function err(code: TerritoryErrorCode, rule: string, index: number, detail: string): TerritoryError {
  return { code, rule, index, detail };
}

/**
 * Validate one territory-layer input. The three layer keys must be
 * PRESENT (missing key = typed error naming the field); values may be
 * null (none) or valid known country ids; claimantIds must be
 * duplicate-free (the record normalises them to ascending unique order).
 */
export function validateTerritoryLayers(
  row: unknown,
  options: TerritoryValidationOptions = {},
  index = -1,
): TerritoryValidationResult {
  if (typeof row !== "object" || row === null || Array.isArray(row)) {
    return {
      ok: false,
      error: err("GEO-TER-ROW-INVALID", "territory.row", index, "row is not a JSON object"),
    };
  }
  const input = row as Record<string, unknown>;
  const provinceId = input.provinceId;
  if (typeof provinceId !== "number" || !Number.isInteger(provinceId) || provinceId < MIN_ID || provinceId > MAX_ID) {
    return {
      ok: false,
      error: err(
        "GEO-TER-PROVINCE-INVALID",
        "territory.provinceId",
        index,
        `provinceId ${String(provinceId)} is not a positive uint32 integer`,
      ),
    };
  }
  const knownProvinces = toSet(options.knownProvinceIds);
  if (knownProvinces !== null && !knownProvinces.has(provinceId)) {
    return {
      ok: false,
      error: err(
        "GEO-TER-PROVINCE-UNKNOWN",
        "territory.provinceId-known",
        index,
        `provinceId ${provinceId} is not a known province`,
      ),
    };
  }

  // ---- the three INDEPENDENT layer fields (key presence required) --------
  const FIELD_NAMES = ["legalSovereignId", "controllerId", "claimantIds"] as const;
  for (const field of FIELD_NAMES) {
    if (!(field in input) || input[field] === undefined) {
      return {
        ok: false,
        error: err(
          "GEO-TER-FIELD-MISSING",
          `territory.${field}`,
          index,
          `layer field ${field} is missing — all three layer fields must be present (null / [] is the explicit "none")`,
        ),
      };
    }
  }

  const knownCountries = toSet(options.knownCountryIds);
  const checkCountryId = (value: number, field: string): TerritoryError | null => {
    if (!isCountryId(value)) {
      return err(
        "GEO-TER-COUNTRY-INVALID",
        `territory.${field}`,
        index,
        `${field} ${String(value)} is not a uint32 id in the country namespace (ISO block 1..${COUNTRY_ISO_MAX} or reserved block >= ${COUNTRY_RESERVED_BASE})`,
      );
    }
    if (knownCountries !== null && !knownCountries.has(value)) {
      return err(
        "GEO-TER-COUNTRY-UNKNOWN",
        `territory.${field}-known`,
        index,
        `${field} ${value} is not a known country id`,
      );
    }
    return null;
  };

  const legal = input.legalSovereignId;
  if (legal !== null) {
    if (typeof legal !== "number") {
      return {
        ok: false,
        error: err("GEO-TER-COUNTRY-INVALID", "territory.legalSovereignId", index, "legalSovereignId must be a country id or null"),
      };
    }
    const bad = checkCountryId(legal, "legalSovereignId");
    if (bad) return { ok: false, error: bad };
  }

  const controller = input.controllerId;
  if (controller !== null) {
    if (typeof controller !== "number") {
      return {
        ok: false,
        error: err("GEO-TER-COUNTRY-INVALID", "territory.controllerId", index, "controllerId must be a country id or null"),
      };
    }
    const bad = checkCountryId(controller, "controllerId");
    if (bad) return { ok: false, error: bad };
  }

  const rawClaimants = input.claimantIds;
  if (!Array.isArray(rawClaimants)) {
    return {
      ok: false,
      error: err("GEO-TER-COUNTRY-INVALID", "territory.claimantIds", index, "claimantIds must be an array of country ids"),
    };
  }
  const seen = new Set<number>();
  const claimants: number[] = [];
  for (const c of rawClaimants) {
    if (typeof c !== "number") {
      return {
        ok: false,
        error: err("GEO-TER-COUNTRY-INVALID", "territory.claimantIds", index, `claimant ${String(c)} is not a country id`),
      };
    }
    const bad = checkCountryId(c, "claimantIds");
    if (bad) return { ok: false, error: bad };
    if (seen.has(c)) {
      return {
        ok: false,
        error: err("GEO-TER-CLAIMANT-DUPLICATE", "territory.claimantIds-unique", index, `claimant ${c} listed more than once`),
      };
    }
    seen.add(c);
    claimants.push(c);
  }
  claimants.sort((a, b) => a - b);

  return {
    ok: true,
    record: {
      provinceId,
      legalSovereignId: legal,
      controllerId: controller,
      claimantIds: claimants,
    },
  };
}

/**
 * Validate a batch of territory-layer rows. All-or-nothing: stops at the
 * first malformed row (typed error + index) and additionally enforces
 * batch-level unique provinceIds.
 */
export function validateTerritoryBatch(
  rows: readonly unknown[],
  options: TerritoryValidationOptions = {},
): TerritoryBatchResult {
  const records: TerritoryLayerRecord[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < rows.length; i++) {
    const r = validateTerritoryLayers(rows[i], options, i);
    if (!r.ok) return { ok: false, error: r.error, index: i };
    if (seen.has(r.record.provinceId)) {
      return {
        ok: false,
        error: err(
          "GEO-TER-PROVINCE-DUPLICATE",
          "territory.unique-provinceId",
          i,
          `provinceId ${r.record.provinceId} appears more than once in the batch`,
        ),
        index: i,
      };
    }
    seen.add(r.record.provinceId);
    records.push(r.record);
  }
  return { ok: true, records };
}

/**
 * Serialise a territory-layer record to its plain JSON shape (stable key
 * order) — the wire format whose round trip is the acceptance's
 * "0 field loss" contract.
 */
export function serializeTerritoryRecord(record: TerritoryLayerRecord): {
  provinceId: number;
  legalSovereignId: number | null;
  controllerId: number | null;
  claimantIds: number[];
} {
  return {
    provinceId: record.provinceId,
    legalSovereignId: record.legalSovereignId,
    controllerId: record.controllerId,
    claimantIds: record.claimantIds.slice(),
  };
}

/**
 * Round-trip helper: serialise → JSON text → parse → re-validate must
 * return the IDENTICAL record (0 field loss). Exported for the property
 * test; the same check is machine-locked there over seeded inputs.
 */
export function roundTripTerritoryRecord(
  record: TerritoryLayerRecord,
  options: TerritoryValidationOptions = {},
): { ok: true; record: TerritoryLayerRecord } | { ok: false; error: TerritoryError } {
  const json = JSON.parse(JSON.stringify(serializeTerritoryRecord(record)));
  const r = validateTerritoryLayers(json, options);
  if (!r.ok) return r;
  const a = serializeTerritoryRecord(r.record);
  const b = serializeTerritoryRecord(record);
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    return {
      ok: false,
      error: err("GEO-TER-ROW-INVALID", "territory.round-trip", -1, "round trip changed the record"),
    };
  }
  return { ok: true, record: r.record };
}
