/**
 * ids.ts — stable entity ID allocation and mapping records (WBS-008017).
 *
 * FREEZES the numeric ID format of assumption ASM-GEO-02 (the freeze this
 * task was mandated to perform, spec GEO#id-lifecycle):
 *
 *   - namespaces: exactly three — country, province, settlement — each with
 *     its OWN independent monotonic counter (AUTO-049);
 *   - provinceId / settlementId: uint32 counters starting at 1, ascending,
 *     never re-issued (GEO-R05 / AUTO-043 never-recycle);
 *   - countryId: seeded from ISO 3166-1 numeric codes (block 1..999, seeded
 *     explicitly via seedCountryIso) plus a reserved block for entities
 *     without an ISO code, allocating monotonically from
 *     COUNTRY_RESERVED_BASE = 1_000_000 upward;
 *   - display label: "C-000004" / "P-004501" / "S-000123" — namespace prefix
 *     + zero-padded 6-digit decimal (the spec's P-004501 style);
 *   - 0 is never a valid ID; the uint32 ceiling 4_294_967_295 is enforced.
 *
 * GEO.007 never-recycle rule: a retired ID stays retired FOREVER. Its
 * gravestone is kept in the allocator state and every reuse path
 * (seedCountryIso on a retired/used code, explicit re-allocation) is
 * refused with a typed error — no rule of the lifecycle may recycle.
 * Applying split/merge/transfer EVENTS (retiring parents, allocating
 * children, area bookkeeping) is later domain work (WBS-008038); this
 * module provides the allocator and the append-only mapping-record writer
 * those events will call.
 *
 * MappingRecord carries the 8 spec fields (GEO#id-lifecycle table):
 * mappingId uint64 (writer-assigned, monotonic from 1), gameDay int32,
 * eventRef int64, eventType {split, merge, transfer}, predecessorIds
 * uint32[], successorIds uint32[], shareWeights float64[] (split only,
 * from the event payload), note string.
 *
 * Determinism: pure state machines — no wall clock, no entropy, no
 * Map/Set iteration; serialization is plain JSON with sorted keys where
 * key order could leak insertion order (LINT-DET-DATE/RAND/ORDER).
 */

/** The three ID namespaces (spec GEO#id-lifecycle allocation rule). */
export type IdNamespace = "country" | "province" | "settlement";

/** Namespace display prefixes (frozen ASM-GEO-02 label format). */
const NAMESPACE_PREFIX: Record<IdNamespace, string> = {
  country: "C",
  province: "P",
  settlement: "S",
};

/** Smallest valid ID in every namespace (0 is never valid). */
export const MIN_ID = 1;
/** uint32 ceiling (frozen numeric format). */
export const MAX_ID = 4_294_967_295;
/**
 * Base of the reserved country block for entities without an ISO 3166-1
 * numeric code (frozen ASM-GEO-02). ISO codes occupy 1..999.
 */
export const COUNTRY_RESERVED_BASE = 1_000_000;
/** ISO 3166-1 numeric codes live strictly below this bound. */
export const COUNTRY_ISO_MAX = 999;
/** JS-safe int64 ceiling used for mappingId / eventRef guards. */
export const JS_SAFE_INT_MAX = Number.MAX_SAFE_INTEGER;

/** Typed allocation errors (named codes, CS-09). */
export type IdError =
  | { code: "GEO-ID-NAMESPACE-UNKNOWN"; detail: string }
  | { code: "GEO-ID-EXHAUSTED"; detail: string }
  | { code: "GEO-ID-REUSE-REFUSED"; detail: string }
  | { code: "GEO-ID-UNKNOWN"; detail: string }
  | { code: "GEO-ID-OUT-OF-RANGE"; detail: string };

/** Result shape: ok carries the value, err carries a named code. */
export type IdResult<T> = { ok: true; value: T } | { ok: false; error: IdError };

/** Serializable allocator state (plain JSON, insertion-order-free). */
export interface IdAllocatorState {
  /** Next counter value per namespace (country counts the reserved block). */
  nextCounter: Record<IdNamespace, number>;
  /** Explicitly seeded country ISO codes, ascending. */
  countryIsoSeeds: number[];
  /** Retired gravestones per namespace, ascending. */
  retired: Record<IdNamespace, number[]>;
  /** Live (allocated, not retired) IDs per namespace, ascending. */
  live: Record<IdNamespace, number[]>;
}

function emptyNamespaceRecord<T>(): Record<IdNamespace, T> {
  return { country: [] as T, province: [] as T, settlement: [] as T };
}

/** Ascending numeric sort (the canonical order everywhere in this module). */
function sortAsc(values: number[]): number[] {
  return values.slice().sort((a, b) => a - b);
}

/** Binary search: index of value in ascending array, or -1. */
function indexOfSorted(values: readonly number[], value: number): number {
  let lo = 0;
  let hi = values.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = values[mid]!;
    if (v === value) return mid;
    if (v < value) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/**
 * Stable-entity ID allocator — one independent monotonic counter per
 * namespace with permanent retirement gravestones (GEO.007).
 *
 * The allocator is a pure state machine: the same call sequence always
 * produces the same IDs and the same serialized state.
 */
export class IdAllocator {
  private readonly nextCounter: Record<IdNamespace, number> = {
    country: COUNTRY_RESERVED_BASE,
    province: MIN_ID,
    settlement: MIN_ID,
  };
  private readonly countryIsoSeeds: number[] = [];
  private readonly retired: Record<IdNamespace, number[]> = emptyNamespaceRecord();
  private readonly live: Record<IdNamespace, number[]> = emptyNamespaceRecord();

  /** Validate an id value for the uint32 range (typed error otherwise). */
  private checkRange(id: number, namespace: IdNamespace): IdError | null {
    if (!Number.isInteger(id) || id < MIN_ID || id > MAX_ID) {
      return {
        code: "GEO-ID-OUT-OF-RANGE",
        detail: `${namespace} id ${id} is not an integer in [${MIN_ID}, ${MAX_ID}] (uint32, frozen ASM-GEO-02)`,
      };
    }
    return null;
  }

  /** Was this exact id ever handed out (live or retired)? */
  private wasIssued(namespace: IdNamespace, id: number): boolean {
    if (namespace === "country" && id <= COUNTRY_ISO_MAX) {
      // ISO block: issued iff seeded
      return indexOfSorted(this.countryIsoSeeds, id) >= 0;
    }
    // counter block: issued iff below the counter (counters never regress)
    return id < this.nextCounter[namespace]
      || indexOfSorted(this.live[namespace], id) >= 0
      || indexOfSorted(this.retired[namespace], id) >= 0;
  }

  /** Record a live id, keeping the per-namespace array ascending. */
  private addLive(namespace: IdNamespace, id: number): void {
    const arr = this.live[namespace];
    let at = 0;
    while (at < arr.length && arr[at]! < id) at++;
    arr.splice(at, 0, id);
  }

  /**
   * Allocate the next free ID of a namespace (monotonic counter).
   *
   * Country allocation draws from the RESERVED block (>= 1_000_000); ISO
   * codes are taken only via explicit seedCountryIso seeding.
   */
  nextId(namespace: IdNamespace): IdResult<number> {
    if (!(namespace in this.nextCounter)) {
      return { ok: false, error: { code: "GEO-ID-NAMESPACE-UNKNOWN", detail: `namespace "${namespace}" is not one of country|province|settlement` } };
    }
    const candidate = this.nextCounter[namespace]!;
    if (candidate > MAX_ID) {
      return {
        ok: false,
        error: { code: "GEO-ID-EXHAUSTED", detail: `${namespace} counter reached the uint32 ceiling ${MAX_ID}` },
      };
    }
    this.nextCounter[namespace] = candidate + 1;
    this.addLive(namespace, candidate);
    return { ok: true, value: candidate };
  }

  /**
   * Seed a country ID from an ISO 3166-1 numeric code (block 1..999).
   *
   * Refuses: out-of-block codes, re-seeding an already seeded code, and —
   * the never-recycle rule — any code whose gravestone exists.
   */
  seedCountryIso(isoNumeric: number): IdResult<number> {
    if (!Number.isInteger(isoNumeric) || isoNumeric < MIN_ID || isoNumeric > COUNTRY_ISO_MAX) {
      return {
        ok: false,
        error: { code: "GEO-ID-OUT-OF-RANGE", detail: `ISO 3166-1 numeric code ${isoNumeric} is not an integer in [${MIN_ID}, ${COUNTRY_ISO_MAX}] (the ISO block)` },
      };
    }
    if (indexOfSorted(this.retired.country, isoNumeric) >= 0) {
      return {
        ok: false,
        error: { code: "GEO-ID-REUSE-REFUSED", detail: `country id ${isoNumeric} is retired (GEO.007 never-recycle): the gravestone is permanent and no new entity may take it` },
      };
    }
    if (indexOfSorted(this.countryIsoSeeds, isoNumeric) >= 0) {
      return {
        ok: false,
        error: { code: "GEO-ID-REUSE-REFUSED", detail: `country id ${isoNumeric} is already seeded (duplicate ISO seed)` },
      };
    }
    let at = 0;
    while (at < this.countryIsoSeeds.length && this.countryIsoSeeds[at]! < isoNumeric) at++;
    this.countryIsoSeeds.splice(at, 0, isoNumeric);
    this.addLive("country", isoNumeric);
    return { ok: true, value: isoNumeric };
  }

  /** Is the id currently live (allocated and not retired)? */
  isLive(namespace: IdNamespace, id: number): boolean {
    return indexOfSorted(this.live[namespace], id) >= 0;
  }

  /** Is the id retired (permanent gravestone)? */
  isRetired(namespace: IdNamespace, id: number): boolean {
    return indexOfSorted(this.retired[namespace], id) >= 0;
  }

  /**
   * Retire an id — the GEO.007 gravestone. Retiring is permanent: the id
   * can never be allocated or seeded again. Double retirement and
   * retiring an unknown id are refused with typed errors.
   */
  retire(namespace: IdNamespace, id: number): IdResult<true> {
    if (!(namespace in this.retired)) {
      return { ok: false, error: { code: "GEO-ID-NAMESPACE-UNKNOWN", detail: `namespace "${namespace}" is not one of country|province|settlement` } };
    }
    const rangeError = this.checkRange(id, namespace);
    if (rangeError) return { ok: false, error: rangeError };
    if (!this.wasIssued(namespace, id)) {
      return {
        ok: false,
        error: { code: "GEO-ID-UNKNOWN", detail: `${namespace} id ${id} was never issued — nothing to retire` },
      };
    }
    if (this.isRetired(namespace, id)) {
      return {
        ok: false,
        error: { code: "GEO-ID-UNKNOWN", detail: `${namespace} id ${id} is already retired (double retirement refused)` },
      };
    }
    const liveAt = indexOfSorted(this.live[namespace], id);
    if (liveAt >= 0) this.live[namespace].splice(liveAt, 1);
    let at = 0;
    while (at < this.retired[namespace].length && this.retired[namespace][at]! < id) at++;
    this.retired[namespace].splice(at, 0, id);
    return { ok: true, value: true };
  }

  /** Allocation statistics (deterministic snapshot for reports). */
  stats(): {
    live: Record<IdNamespace, number>;
    retired: Record<IdNamespace, number>;
    nextCounter: Record<IdNamespace, number>;
    countryIsoSeeds: number;
  } {
    return {
      live: {
        country: this.live.country.length,
        province: this.live.province.length,
        settlement: this.live.settlement.length,
      },
      retired: {
        country: this.retired.country.length,
        province: this.retired.province.length,
        settlement: this.retired.settlement.length,
      },
      nextCounter: {
        country: this.nextCounter.country,
        province: this.nextCounter.province,
        settlement: this.nextCounter.settlement,
      },
      countryIsoSeeds: this.countryIsoSeeds.length,
    };
  }

  /** Serialize to plain JSON state (all arrays ascending — order is data). */
  toJSON(): IdAllocatorState {
    return {
      nextCounter: {
        country: this.nextCounter.country,
        province: this.nextCounter.province,
        settlement: this.nextCounter.settlement,
      },
      countryIsoSeeds: this.countryIsoSeeds.slice(),
      retired: {
        country: this.retired.country.slice(),
        province: this.retired.province.slice(),
        settlement: this.retired.settlement.slice(),
      },
      live: {
        country: this.live.country.slice(),
        province: this.live.province.slice(),
        settlement: this.live.settlement.slice(),
      },
    };
  }

  /** Restore from a serialized state (round trip, WBS-008062 direction). */
  static fromJSON(state: IdAllocatorState): IdAllocator {
    const a = new IdAllocator();
    a.nextCounter.country = state.nextCounter.country;
    a.nextCounter.province = state.nextCounter.province;
    a.nextCounter.settlement = state.nextCounter.settlement;
    a.countryIsoSeeds.push(...sortAsc(state.countryIsoSeeds));
    a.retired.country.push(...sortAsc(state.retired.country));
    a.retired.province.push(...sortAsc(state.retired.province));
    a.retired.settlement.push(...sortAsc(state.retired.settlement));
    a.live.country.push(...sortAsc(state.live.country));
    a.live.province.push(...sortAsc(state.live.province));
    a.live.settlement.push(...sortAsc(state.live.settlement));
    return a;
  }
}

/** Frozen display label: prefix + zero-padded 6-digit decimal (ASM-GEO-02). */
export function formatStableId(namespace: IdNamespace, id: number): string {
  return `${NAMESPACE_PREFIX[namespace]}-${String(id).padStart(6, "0")}`;
}

/** Parse a frozen display label back to {namespace, id} (strict). */
export function parseStableId(label: string): IdResult<{ namespace: IdNamespace; id: number }> {
  const match = /^([CPS])-(\d{1,10})$/.exec(label);
  if (!match) {
    return {
      ok: false,
      error: { code: "GEO-ID-OUT-OF-RANGE", detail: `"${label}" is not a frozen-format stable id (C-/P-/S- + digits)` },
    };
  }
  const prefix = match[1]!;
  const id = Number(match[2]!);
  const namespace: IdNamespace =
    prefix === "C" ? "country" : prefix === "P" ? "province" : "settlement";
  if (id < MIN_ID || id > MAX_ID) {
    return {
      ok: false,
      error: { code: "GEO-ID-OUT-OF-RANGE", detail: `${label}: id ${id} outside [${MIN_ID}, ${MAX_ID}]` },
    };
  }
  return { ok: true, value: { namespace, id } };
}

// ---------------------------------------------------------------------------
// Mapping records (the append-only lifecycle ledger)
// ---------------------------------------------------------------------------

/** The three lifecycle event types (spec GEO#id-lifecycle). */
export type MappingEventType = "split" | "merge" | "transfer";

/** A mapping record — the 8 spec fields; mappingId is writer-assigned. */
export interface MappingRecordInput {
  gameDay: number;
  eventRef: number;
  eventType: MappingEventType;
  predecessorIds: number[];
  successorIds: number[];
  /** Split only: area/population shares from the event payload. */
  shareWeights?: number[];
  note: string;
}

/** A frozen stored mapping record (mappingId assigned by the writer). */
export interface MappingRecord extends MappingRecordInput {
  mappingId: number;
  shareWeights: number[];
}

/** Sum tolerance for split share weights (documented). */
export const SHARE_WEIGHT_SUM_TOLERANCE = 1e-9;

/** Typed mapping-record errors (named codes, CS-09). */
export type MappingError =
  | { code: "GEO-MAPPING-EVENT-TYPE-UNKNOWN"; detail: string }
  | { code: "GEO-MAPPING-ID-INVALID"; detail: string }
  | { code: "GEO-MAPPING-FIELDS-INVALID"; detail: string }
  | { code: "GEO-MAPPING-WRITER-EXHAUSTED"; detail: string };

export type MappingResult<T> = { ok: true; value: T } | { ok: false; error: MappingError };

function idInvalid(detail: string): { ok: false; error: MappingError } {
  return { ok: false, error: { code: "GEO-MAPPING-ID-INVALID", detail } };
}

function fieldsInvalid(detail: string): { ok: false; error: MappingError } {
  return { ok: false, error: { code: "GEO-MAPPING-FIELDS-INVALID", detail } };
}

/** Raw (unwrapped) error builders for helpers that RETURN errors. */
function rawIdInvalid(detail: string): MappingError {
  return { code: "GEO-MAPPING-ID-INVALID", detail };
}

/** Check one id array: non-empty, uint32 integers, strictly ascending-able
 * (duplicates refused). Returns an error or null. */
function checkIdArray(
  values: readonly number[],
  label: string,
): MappingError | null {
  if (values.length === 0) {
    return rawIdInvalid(`${label} must not be empty`);
  }
  for (const v of values) {
    if (!Number.isInteger(v) || v < MIN_ID || v > MAX_ID) {
      return rawIdInvalid(`${label} contains ${v}: ids are uint32 integers in [${MIN_ID}, ${MAX_ID}]`);
    }
  }
  const sorted = values.slice().sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i - 1] === sorted[i]) {
      return rawIdInvalid(`${label} contains the duplicate id ${sorted[i]}`);
    }
  }
  return null;
}

/** Are the two id arrays disjoint? */
function arraysIntersect(a: readonly number[], b: readonly number[]): boolean {
  const sortedB = b.slice().sort((x, y) => x - y);
  for (const v of a) {
    if (indexOfSorted(sortedB, v) >= 0) return true;
  }
  return false;
}

/**
 * Append-only mapping-record writer (the lifecycle ledger).
 *
 * Per-event-type validation (spec rules 3-5 of GEO#id-lifecycle):
 *  - split: exactly 1 predecessor, >= 2 successors, shareWeights length
 *    == successorIds length, every weight finite and > 0, |sum - 1| within
 *    SHARE_WEIGHT_SUM_TOLERANCE;
 *  - merge: >= 1 predecessors, exactly 1 successor, predecessor and
 *    successor sides disjoint (absorption: retired -> absorber; balanced:
 *    both retired -> new id), no share weights;
 *  - transfer: exactly 1 predecessor and 1 successor AND they are the SAME
 *    id (the province keeps its identity; only territory layers change),
 *    no share weights.
 *
 * mappingId is writer-assigned, monotonic from 1 (uint64, JS-safe bound).
 * Stored records are deep-frozen; past records are never mutated.
 */
export class MappingRecordWriter {
  private readonly records: MappingRecord[] = [];
  private nextMappingId = 1;

  /** Append one record; returns the frozen stored record. */
  append(input: MappingRecordInput): MappingResult<MappingRecord> {
    if (input.eventType !== "split" && input.eventType !== "merge" && input.eventType !== "transfer") {
      return {
        ok: false,
        error: { code: "GEO-MAPPING-EVENT-TYPE-UNKNOWN", detail: `eventType "${String(input.eventType)}" is not one of split|merge|transfer` },
      };
    }
    if (!Number.isInteger(input.gameDay) || input.gameDay < 0 || input.gameDay > 2_147_483_647) {
      return fieldsInvalid(`gameDay ${String(input.gameDay)} is not an int32 >= 0`);
    }
    if (!Number.isInteger(input.eventRef) || Math.abs(input.eventRef) > JS_SAFE_INT_MAX) {
      return fieldsInvalid(`eventRef ${String(input.eventRef)} is not a JS-safe int64`);
    }
    if (typeof input.note !== "string") {
      return fieldsInvalid("note must be a string");
    }
    const preds = input.predecessorIds;
    const succs = input.successorIds;
    let err = checkIdArray(preds, "predecessorIds");
    if (err) return { ok: false, error: err };
    err = checkIdArray(succs, "successorIds");
    if (err) return { ok: false, error: err };
    const weights = input.shareWeights ?? [];

    if (input.eventType === "split") {
      if (preds.length !== 1) {
        return fieldsInvalid(`split needs exactly 1 predecessor (the retired parent), got ${preds.length}`);
      }
      if (succs.length < 2) {
        return fieldsInvalid(`split needs >= 2 successors (the children), got ${succs.length}`);
      }
      if (arraysIntersect(preds, succs)) {
        return idInvalid("split: the retired parent id may not also be a successor");
      }
      if (weights.length !== succs.length) {
        return fieldsInvalid(`split: shareWeights length ${weights.length} != successorIds length ${succs.length}`);
      }
      let sum = 0;
      for (const w of weights) {
        if (!Number.isFinite(w) || w <= 0) {
          return fieldsInvalid(`split: shareWeights contains ${String(w)}: every weight is finite and > 0`);
        }
        sum += w;
      }
      if (Math.abs(sum - 1) > SHARE_WEIGHT_SUM_TOLERANCE) {
        return fieldsInvalid(`split: shareWeights sum ${sum} deviates from 1 by more than ${SHARE_WEIGHT_SUM_TOLERANCE}`);
      }
    } else if (input.eventType === "merge") {
      if (succs.length !== 1) {
        return fieldsInvalid(`merge needs exactly 1 successor (absorber or the balanced-merge new id), got ${succs.length}`);
      }
      if (arraysIntersect(preds, succs)) {
        return idInvalid("merge: the successor id may not also appear on the retired predecessor side");
      }
      if (weights.length > 0) {
        return fieldsInvalid("merge: shareWeights are split-only (spec field table)");
      }
    } else {
      // transfer
      if (preds.length !== 1 || succs.length !== 1) {
        return fieldsInvalid("transfer needs exactly 1 predecessor and 1 successor");
      }
      if (preds[0] !== succs[0]) {
        return idInvalid(`transfer: the province keeps its id (got ${preds[0]} -> ${succs[0]})`);
      }
      if (weights.length > 0) {
        return fieldsInvalid("transfer: shareWeights are split-only (spec field table)");
      }
    }

    if (this.nextMappingId > JS_SAFE_INT_MAX) {
      return {
        ok: false,
        error: { code: "GEO-MAPPING-WRITER-EXHAUSTED", detail: `mappingId counter exceeded the JS-safe int64 bound ${JS_SAFE_INT_MAX}` },
      };
    }
    const stored: MappingRecord = Object.freeze({
      mappingId: this.nextMappingId,
      gameDay: input.gameDay,
      eventRef: input.eventRef,
      eventType: input.eventType,
      predecessorIds: Object.freeze(preds.slice()) as number[],
      successorIds: Object.freeze(succs.slice()) as number[],
      shareWeights: Object.freeze(weights.slice()) as number[],
      note: input.note,
    });
    this.nextMappingId += 1;
    this.records.push(stored);
    return { ok: true, value: stored };
  }

  /** Number of stored records. */
  get length(): number {
    return this.records.length;
  }

  /** Read-only access to a stored record (frozen by construction). */
  recordAt(index: number): MappingRecord | undefined {
    return this.records[index];
  }

  /** All records, ascending mappingId (the append order). */
  allRecords(): readonly MappingRecord[] {
    return this.records;
  }

  /** Serialize (plain JSON; the array is already mappingId-ascending). */
  toJSON(): { nextMappingId: number; records: MappingRecord[] } {
    return {
      nextMappingId: this.nextMappingId,
      records: this.records.map((r) => ({
        mappingId: r.mappingId,
        gameDay: r.gameDay,
        eventRef: r.eventRef,
        eventType: r.eventType,
        predecessorIds: r.predecessorIds.slice(),
        successorIds: r.successorIds.slice(),
        shareWeights: r.shareWeights.slice(),
        note: r.note,
      })),
    };
  }

  /** Restore from a serialized state; re-freezes every record. */
  static fromJSON(state: { nextMappingId: number; records: MappingRecord[] }): MappingRecordWriter {
    const w = new MappingRecordWriter();
    w.nextMappingId = state.nextMappingId;
    for (const r of state.records) {
      w.records.push(
        Object.freeze({
          mappingId: r.mappingId,
          gameDay: r.gameDay,
          eventRef: r.eventRef,
          eventType: r.eventType,
          predecessorIds: Object.freeze(r.predecessorIds.slice()) as number[],
          successorIds: Object.freeze(r.successorIds.slice()) as number[],
          shareWeights: Object.freeze(r.shareWeights.slice()) as number[],
          note: r.note,
        }),
      );
    }
    return w;
  }
}

/**
 * Cross-history never-recycle consistency check (GEO.007 at the ledger
 * level): once an id appears as a PREDECESSOR (retired or parent) in a
 * record, it must never appear as a SUCCESSOR in any LATER record, and
 * mappingIds must be unique and ascending. Split parents are retired on
 * the spot (spec rule 3); merge predecessors are retired (rule 4);
 * transfer keeps the id (rule 5) — so an id on a successor side of a
 * later record is either a brand-new child id or the transfer's own id,
 * never a retired one.
 *
 * Returns the violation list (empty = consistent). Pure and order-only.
 */
export function checkMappingConsistency(
  records: readonly MappingRecord[],
): { code: string; mappingId: number; detail: string }[] {
  const retiredSeen = new Set<number>();
  const violations: { code: string; mappingId: number; detail: string }[] = [];
  let prevMappingId = 0;
  for (const r of records) {
    if (r.mappingId <= prevMappingId) {
      violations.push({
        code: "GEO-MAPPING-ID-ORDER",
        mappingId: r.mappingId,
        detail: `mappingId ${r.mappingId} does not ascend after ${prevMappingId}`,
      });
    }
    prevMappingId = r.mappingId;
    if (r.eventType !== "transfer") {
      for (const id of r.predecessorIds) retiredSeen.add(id);
    }
    for (const id of r.successorIds) {
      if (retiredSeen.has(id)) {
        violations.push({
          code: "GEO-MAPPING-RECYCLE",
          mappingId: r.mappingId,
          detail: `successor id ${id} of record ${r.mappingId} was retired by an earlier record (GEO.007 never-recycle violation)`,
        });
      }
    }
  }
  return violations;
}
