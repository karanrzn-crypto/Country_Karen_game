/**
 * packages/sim-core/src/kernel/modifiers/aggregate.ts — the shared
 * effect-modifier framework with provenance and caps (WBS-002027,
 * KRN#modifiers, AUTO-030, AUTO-017).
 *
 * The three progress subsystems — technology (country level), doctrine
 * (military-organisation level), commanders (individual level) — apply
 * their effects ONLY through this framework, so there are exactly 3
 * consumer kinds: technology (TEC), doctrine (MIL), commander (MIL).
 * Domain effect VALUES live in the domain specs; this module is the
 * aggregation mechanism.
 *
 * Modifier record (KRN#modifiers record table):
 *   id            stable record id (monotonic, never reused)
 *   targetKey     hierarchical effect target, e.g. "MIL.formation.attack"
 *   addend        additive component (default 0)
 *   multiplier    multiplicative component (default 1)
 *   capKey        the cap-registry entry governing this target
 *   provenance    { sourceSystem, sourceEntityId, causeRef } — REQUIRED in
 *                 100% of records (explanatory transparency, AUTO-042,
 *                 RISK-045 mitigation)
 *   expiryDay     expiry day (Infinity = never); active on day D iff
 *                 D < expiryDay; expired records are swept at the START of
 *                 the day in ascending id order
 *   consumerKind  technology | doctrine | commander
 *
 * FIXED aggregation order (KRN#modifiers — additive, then multiplicative,
 * then EXACTLY ONE cap rule):
 *
 *   v_out = cap((v_base + Σ addends) × Π multipliers)
 *
 *   1. sum every active addend on the target key — in CANONICAL (value,
 *      id) order, which makes the float summation order a function of the
 *      modifier SET and bit-identical under registration shuffling
 *      (KRN#modifiers order-independence rule, WBS-002042 property);
 *   2. multiply by every active multiplier — same canonical order;
 *   3. apply ONE clamp [v_min, v_max] taken from the cap registry entry
 *      the target's records point at — no other capping exists anywhere in
 *      the aggregation line, and the kernel provides exactly this 1 cap
 *      rule (AUTO-017: no balance compensation coefficients).
 *
 * Source removal (e.g. a relieved commander) removes that source's records
 * deterministically (ascending id). Consumers query total AND breakdown
 * through the one aggregate() function (3 consumer kinds, 1 function).
 *
 * Determinism: records are kept sorted by id (binary-search insert); the
 * per-target index is a point-lookup Map (never iterated); expiry sweeps
 * and source removals walk the global id-sorted arrays ascending; no
 * clocks, no randomness.
 */

/** The three consumer kinds (KRN#modifiers — exactly 3). */
export const CONSUMER_KINDS = ["technology", "doctrine", "commander"] as const;
export type ConsumerKind = (typeof CONSUMER_KINDS)[number];

/** Provenance of one modifier record — required in 100% of records. */
export interface ModifierProvenance {
  /** Source system code (e.g. "TEC", "MIL"). */
  readonly sourceSystem: string;
  /** Source entity id (the tech/doctrine/commander entity). */
  readonly sourceEntityId: number;
  /** Causal reference into the decision chain (DEC-006, AUTO-041). */
  readonly causeRef: string;
}

/** A modifier record as stored (id assigned by the registry). */
export interface ModifierRecord {
  readonly id: number;
  readonly targetKey: string;
  readonly addend: number;
  readonly multiplier: number;
  readonly capKey: string;
  readonly provenance: ModifierProvenance;
  /** Infinity = no expiry; active on day D iff D < expiryDay. */
  readonly expiryDay: number;
  readonly consumerKind: ConsumerKind;
}

/** Input shape for add() — the caller omits the registry-assigned id. */
export type ModifierInput = Omit<ModifierRecord, "id">;

/** One cap-registry entry: the single clamp rule of a target. */
export interface CapEntry {
  readonly capKey: string;
  readonly vMin: number;
  readonly vMax: number;
}

/** Contribution rows of a breakdown (provenance carried per row). */
export interface ModifierContribution {
  readonly id: number;
  readonly value: number;
  readonly provenance: ModifierProvenance;
}

/** Full breakdown of one aggregation — the transparency contract. */
export interface ModifierBreakdown {
  readonly targetKey: string;
  readonly vBase: number;
  readonly addends: readonly ModifierContribution[];
  readonly multipliers: readonly ModifierContribution[];
  readonly sumAddends: number;
  readonly productMultipliers: number;
  readonly preCap: number;
  readonly capKey: string;
  readonly vMin: number;
  readonly vMax: number;
  readonly capped: boolean;
  readonly total: number;
}

const TARGET_KEY_RE = /^[A-Z]{2,4}(\.[a-z][a-zA-Z0-9]*)+$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The modifier registry: caps + records + the one aggregation function.
 */
export class ModifierRegistry {
  /** Cap entries by capKey (point-lookup only). */
  private readonly caps = new Map<string, CapEntry>();
  /** Records sorted by id ascending (parallel arrays; binary-search insert). */
  private ids: number[] = [];
  private records: ModifierRecord[] = [];
  private nextId = 0;
  /** targetKey → positions into the id-sorted arrays (each list id-sorted). Point-lookup only. */
  private readonly byTarget = new Map<string, number[]>();
  /** targetKey → the capKey its records agreed on (cap consistency guard). */
  private readonly targetCapKey = new Map<string, string>();

  /** Number of stored records (active and expired, before sweeping). */
  get count(): number {
    return this.ids.length;
  }

  /** Register a cap entry (the single clamp rule of a target key). */
  registerCap(capKey: string, vMin: number, vMax: number): void {
    if (typeof capKey !== "string" || capKey.length === 0 || capKey.length > 128) {
      throw new Error(`E-CORRUPT: capKey must be a non-empty string (<= 128 chars), got ${JSON.stringify(capKey)}`);
    }
    if (typeof vMin !== "number" || typeof vMax !== "number" || !Number.isFinite(vMin) || !Number.isFinite(vMax)) {
      throw new Error(`E-CORRUPT: cap bounds must be finite numbers (cap "${capKey}"), got ${String(vMin)}..${String(vMax)}`);
    }
    if (vMin > vMax) {
      throw new Error(`E-CORRUPT: cap "${capKey}" has vMin (${vMin}) > vMax (${vMax})`);
    }
    if (this.caps.has(capKey)) {
      throw new Error(`E-CORRUPT: cap "${capKey}" is already registered (cap keys are unique)`);
    }
    this.caps.set(capKey, { capKey, vMin, vMax });
  }

  /** Whether a cap entry exists (observation only). */
  hasCap(capKey: string): boolean {
    return this.caps.has(capKey);
  }

  /** Insert position for `id` in the id-sorted parallel arrays. */
  private lowerBoundId(id: number): number {
    let lo = 0;
    let hi = this.ids.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((this.ids[mid] as number) < id) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /**
   * Add one modifier record; returns the assigned stable id. Provenance is
   * mandatory (100% of records); addend defaults to 0 and multiplier to 1;
   * all records on one targetKey must share one capKey (the single cap
   * rule — a second capKey on the same target is a data error).
   */
  add(input: unknown): number {
    if (!isPlainObject(input)) {
      throw new Error("E-CORRUPT: modifier record must be a plain object");
    }
    const known = new Set(["targetKey", "addend", "multiplier", "capKey", "provenance", "expiryDay", "consumerKind"]);
    for (const key of Object.keys(input)) {
      if (!known.has(key)) {
        throw new Error(`E-CORRUPT: unknown modifier record field "${key}" (the record shape is frozen, KRN#modifiers)`);
      }
    }
    const targetKey = input.targetKey;
    if (typeof targetKey !== "string" || !TARGET_KEY_RE.test(targetKey)) {
      throw new Error(`E-CORRUPT: targetKey must be hierarchical like "MIL.formation.attack" (${TARGET_KEY_RE.toString()}), got ${JSON.stringify(targetKey)}`);
    }
    const addend = input.addend ?? 0;
    if (typeof addend !== "number" || !Number.isFinite(addend)) {
      throw new Error(`E-CORRUPT: addend must be a finite number (default 0), got ${String(input.addend)}`);
    }
    const multiplier = input.multiplier ?? 1;
    if (typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier < 0) {
      throw new Error(`E-CORRUPT: multiplier must be a finite number >= 0 (default 1), got ${String(input.multiplier)}`);
    }
    const capKey = input.capKey;
    if (typeof capKey !== "string" || !this.caps.has(capKey)) {
      throw new Error(`E-CORRUPT: capKey ${JSON.stringify(capKey)} is not registered — register the cap first (the single cap rule needs its bounds)`);
    }
    const provenance = input.provenance;
    if (!isPlainObject(provenance)) {
      throw new Error("MOD-PROVENANCE-REQUIRED: provenance { sourceSystem, sourceEntityId, causeRef } is mandatory in 100% of modifier records (AUTO-042)");
    }
    if (typeof provenance.sourceSystem !== "string" || provenance.sourceSystem.length === 0) {
      throw new Error("MOD-PROVENANCE-REQUIRED: provenance.sourceSystem must be a non-empty string");
    }
    if (typeof provenance.sourceEntityId !== "number" || !Number.isInteger(provenance.sourceEntityId) || provenance.sourceEntityId < 0) {
      throw new Error(`MOD-PROVENANCE-REQUIRED: provenance.sourceEntityId must be a non-negative integer, got ${JSON.stringify(provenance.sourceEntityId)}`);
    }
    if (typeof provenance.causeRef !== "string") {
      throw new Error(`MOD-PROVENANCE-REQUIRED: provenance.causeRef must be a string, got ${JSON.stringify(provenance.causeRef)}`);
    }
    const expiryDay = input.expiryDay ?? Number.POSITIVE_INFINITY;
    if (expiryDay !== Number.POSITIVE_INFINITY && (typeof expiryDay !== "number" || !Number.isInteger(expiryDay) || expiryDay < 0)) {
      throw new Error(`E-CORRUPT: expiryDay must be a non-negative integer or Infinity, got ${String(input.expiryDay)}`);
    }
    const consumerKind = input.consumerKind;
    if (typeof consumerKind !== "string" || !(CONSUMER_KINDS as readonly string[]).includes(consumerKind)) {
      throw new Error(`E-CORRUPT: consumerKind must be one of ${CONSUMER_KINDS.join(" | ")} (exactly 3 consumer kinds), got ${JSON.stringify(consumerKind)}`);
    }
    const consumerKindTyped: ConsumerKind = consumerKind as ConsumerKind;
    // cap consistency: one targetKey, one capKey (the single cap rule)
    const agreedCap = this.targetCapKey.get(targetKey);
    if (agreedCap !== undefined && agreedCap !== capKey) {
      throw new Error(`MOD-CAP-CONFLICT: target "${targetKey}" is governed by cap "${agreedCap}" — a record pointing at cap "${capKey}" would create a second cap rule on the same target`);
    }
    if (agreedCap === undefined) {
      this.targetCapKey.set(targetKey, capKey);
    }

    const id = this.nextId;
    this.nextId += 1;
    const record: ModifierRecord = {
      id,
      targetKey,
      addend,
      multiplier,
      capKey,
      provenance: {
        sourceSystem: provenance.sourceSystem,
        sourceEntityId: provenance.sourceEntityId,
        causeRef: provenance.causeRef,
      },
      expiryDay,
      consumerKind: consumerKindTyped,
    };
    const pos = this.lowerBoundId(id);
    this.ids.splice(pos, 0, id);
    this.records.splice(pos, 0, record);
    let list = this.byTarget.get(targetKey);
    if (list === undefined) {
      list = [];
      this.byTarget.set(targetKey, list);
    }
    // the target list is id-sorted; the new id is the largest so far — append
    list.push(pos);
    return id;
  }

  /** Positions of records for one targetKey, id-ascending, active on `day`. */
  private activePositions(targetKey: string, day: number): number[] {
    const list = this.byTarget.get(targetKey);
    if (list === undefined) return [];
    const out: number[] = [];
    for (let i = 0; i < list.length; i++) {
      const pos = list[i] as number;
      const rec = this.records[pos] as ModifierRecord;
      if (day < rec.expiryDay) out.push(pos);
    }
    return out;
  }

  /**
   * Remove expired records (swept at the START of a day, ascending id
   * order — KRN#modifiers determinism rule). A record is expired on day D
   * iff D >= expiryDay. Returns the number of records removed.
   */
  removeExpired(day: number): number {
    if (!Number.isInteger(day) || day < 0) {
      throw new Error(`E-FAULT: removeExpired needs a non-negative integer day, got ${String(day)}`);
    }
    // ascending id order == ascending position in the id-sorted arrays;
    // collect then splice from the end so positions stay valid
    const doomed: number[] = [];
    for (let pos = 0; pos < this.records.length; pos++) {
      const rec = this.records[pos] as ModifierRecord;
      if (day >= rec.expiryDay) doomed.push(pos);
    }
    for (let i = doomed.length - 1; i >= 0; i--) {
      this.removeAt(doomed[i] as number);
    }
    return doomed.length;
  }

  /**
   * Remove every record of one source (e.g. a relieved commander), in
   * ascending id order. Returns the number of records removed.
   */
  removeBySource(sourceSystem: string, sourceEntityId: number): number {
    const doomed: number[] = [];
    for (let pos = 0; pos < this.records.length; pos++) {
      const rec = this.records[pos] as ModifierRecord;
      if (rec.provenance.sourceSystem === sourceSystem && rec.provenance.sourceEntityId === sourceEntityId) {
        doomed.push(pos);
      }
    }
    for (let i = doomed.length - 1; i >= 0; i--) {
      this.removeAt(doomed[i] as number);
    }
    return doomed.length;
  }

  /** Remove the record at `pos` from every index (positions above shift by -1). */
  private removeAt(pos: number): void {
    const rec = this.records[pos] as ModifierRecord;
    // parallel arrays
    this.ids.splice(pos, 1);
    this.records.splice(pos, 1);
    // per-target list: drop pos, decrement every position above it
    const list = this.byTarget.get(rec.targetKey);
    if (list !== undefined) {
      const idx = list.indexOf(pos);
      if (idx >= 0) list.splice(idx, 1);
      for (let i = 0; i < list.length; i++) {
        const p = list[i] as number;
        if (p > pos) list[i] = p - 1;
      }
      if (list.length === 0) {
        this.byTarget.delete(rec.targetKey);
        this.targetCapKey.delete(rec.targetKey);
      }
    }
  }

  /**
   * THE aggregation function — the single query path for total and
   * breakdown (all 3 consumer kinds call it). Fixed order: additive,
   * multiplicative, then exactly one cap clamp. Active contributions are
   * summed in CANONICAL (value, id) order — value primary — so the float
   * summation order is a function of the modifier SET, never of the
   * registration order: the total is bit-identical under input shuffling
   * (KRN#modifiers order-independence rule, WBS-002042 property).
   */
  aggregate(targetKey: string, vBase: number, day: number): ModifierBreakdown {
    if (typeof targetKey !== "string" || !TARGET_KEY_RE.test(targetKey)) {
      throw new Error(`E-FAULT: aggregate needs a valid targetKey, got ${JSON.stringify(targetKey)}`);
    }
    if (typeof vBase !== "number" || !Number.isFinite(vBase)) {
      throw new Error(`E-FAULT: aggregate needs a finite vBase, got ${String(vBase)}`);
    }
    if (!Number.isInteger(day) || day < 0) {
      throw new Error(`E-FAULT: aggregate needs a non-negative integer day, got ${String(day)}`);
    }
    const positions = this.activePositions(targetKey, day);
    const addends: ModifierContribution[] = [];
    const multipliers: ModifierContribution[] = [];
    let capKey = "";
    for (let i = 0; i < positions.length; i++) {
      const rec = this.records[positions[i] as number] as ModifierRecord;
      capKey = rec.capKey;
      if (rec.addend !== 0) {
        addends.push({ id: rec.id, value: rec.addend, provenance: rec.provenance });
      }
      if (rec.multiplier !== 1) {
        multipliers.push({ id: rec.id, value: rec.multiplier, provenance: rec.provenance });
      }
    }
    // canonical contribution order: (value, id) ascending — the summation
    // order depends only on the SET of active records, never on the order
    // they were registered in (bit-identical under shuffling)
    const byValueThenId = (a: ModifierContribution, b: ModifierContribution) =>
      a.value < b.value ? -1 : a.value > b.value ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    addends.sort(byValueThenId);
    multipliers.sort(byValueThenId);
    let sumAddends = 0;
    for (let i = 0; i < addends.length; i++) {
      sumAddends += (addends[i] as ModifierContribution).value;
    }
    let productMultipliers = 1;
    for (let i = 0; i < multipliers.length; i++) {
      productMultipliers *= (multipliers[i] as ModifierContribution).value;
    }
    const preCap = (vBase + sumAddends) * productMultipliers;
    if (positions.length === 0) {
      // no active records: nothing to cap (the cap rule lives on records);
      // vBase passes through unchanged
      return {
        targetKey,
        vBase,
        addends,
        multipliers,
        sumAddends,
        productMultipliers,
        preCap,
        capKey: "",
        vMin: preCap,
        vMax: preCap,
        capped: false,
        total: preCap,
      };
    }
    const cap = this.caps.get(capKey);
    if (cap === undefined) {
      throw new Error(`E-FAULT: cap "${capKey}" (target "${targetKey}") vanished — the cap registry is inconsistent`);
    }
    const total = Math.min(Math.max(preCap, cap.vMin), cap.vMax);
    return {
      targetKey,
      vBase,
      addends,
      multipliers,
      sumAddends,
      productMultipliers,
      preCap,
      capKey,
      vMin: cap.vMin,
      vMax: cap.vMax,
      capped: total !== preCap,
      total,
    };
  }
}
