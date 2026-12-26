/**
 * packages/test-utils/src/invariants/registry.ts — named invariant assertion
 * registry with owner and cadence (WBS-006028).
 *
 * The registry accepts named invariants ({ name, family, owner, cadence,
 * check }) and rejects duplicates and owner-less entries. It ships the EIGHT
 * invariant families of TST.003 as stubs (family definitions with owner and
 * cadence, check = "not implemented" probe) — the actual invariant CHECKS
 * for each domain are domain-owned and register against these families later.
 */

/** The eight TST.003 invariant families — ids are stable and frozen. */
export const INVARIANT_FAMILIES = [
  {
    family: "no-negative-inventory",
    statement: "For every entity and every good/money: stock >= 0, unless the decrease is explicitly recorded in a labelled debt/deficit account.",
    owner: "KRN + RES/IND/ECO/FIN",
    cadence: "per-tick (debug build) + PT",
  },
  {
    family: "no-double-count",
    statement: "Every unit of a good/money is counted exactly once: the global total of each good is conserved by every transfer (relative tolerance 1e-9).",
    owner: "KRN + ECO",
    cadence: "per-tick (debug build) + PT",
  },
  {
    family: "no-orphan-ownership",
    statement: "No entity exists without a valid owner or with a removed owner; a dangling reference is an error.",
    owner: "CTY + TER",
    cadence: "per-tick (debug build) + PT",
  },
  {
    family: "budget-reconciles",
    statement: "For every country and period: income - spending = change in reserves + change in debt (relative tolerance 1e-9).",
    owner: "ECO + FIN",
    cadence: "monthly (budget cadence) + PT",
  },
  {
    family: "contract-no-overdelivery",
    statement: "Sum of deliveries per contract <= contracted amount; every delivery decrements real stock and transfers ownership at delivery time.",
    owner: "TRD + MKT",
    cadence: "per-delivery (daily) + PT",
  },
  {
    family: "population-change-has-cause",
    statement: "Cohort population delta = births - deaths + migration +/- a recorded event; every event record references its cause.",
    owner: "POP",
    cadence: "monthly (population cadence) + PT",
  },
  {
    family: "no-unit-teleport",
    statement: "Unit displacement per tick <= allowed movement on the transport graph; position changes only via logistics with time and cost.",
    owner: "MIL + LOG + WAR",
    cadence: "per-tick (daily) + PT",
  },
  {
    family: "treaty-state-consistent",
    statement: "Treaty status is identical for both sides and in every derived view (map, panel, archive); every status change has a recorded event.",
    owner: "DIP",
    cadence: "event-driven + PT",
  },
] as const;

export type InvariantFamilyId = (typeof INVARIANT_FAMILIES)[number]["family"];

/** How often a family is checked (TST.003 cadence column). */
export type InvariantCadence = "per-tick" | "monthly" | "per-delivery" | "event-driven";

/** A single check outcome. */
export interface InvariantCheckResult {
  ok: boolean;
  /** Human detail — REQUIRED on failure (empty string is fine on success). */
  detail: string;
}

export interface InvariantRecord {
  /** Unique name — duplicate registration is rejected. */
  name: string;
  /** Which of the 8 families this invariant belongs to. */
  family: InvariantFamilyId;
  /** Owning domain code — 0 invariants without an owner. */
  owner: string;
  /** Check cadence. */
  cadence: InvariantCadence;
  /** The check itself. Domain checks land in later phases; stubs probe state. */
  check: (state: unknown) => InvariantCheckResult;
}

export class InvariantRegistryError extends Error {
  constructor(message: string) {
    super(`InvariantRegistryError: ${message}`);
    this.name = "InvariantRegistryError";
  }
}

export interface InvariantRegistry {
  register(record: InvariantRecord): void;
  /** All registered invariants (registration order). */
  list(): InvariantRecord[];
  /** Register the 8 TST.003 family stubs (idempotent per family). */
  loadFamilyStubs(): { registered: number; families: InvariantFamilyId[] };
  /** Run every registered invariant against a state snapshot. */
  runAll(state: unknown): { name: string; family: InvariantFamilyId; owner: string; result: InvariantCheckResult }[];
  get size(): number;
}

const FAMILY_IDS = new Set<string>(INVARIANT_FAMILIES.map((f) => f.family));
const CADENCES = new Set<string>(["per-tick", "monthly", "per-delivery", "event-driven"]);

export function createInvariantRegistry(): InvariantRegistry {
  const byName = new Map<string, InvariantRecord>();
  const order: InvariantRecord[] = [];

  return {
    register(record: InvariantRecord): void {
      if (!record.name || typeof record.name !== "string") {
        throw new InvariantRegistryError("invariant name is required");
      }
      if (byName.has(record.name)) {
        throw new InvariantRegistryError(`duplicate invariant name "${record.name}" (names are unique)`);
      }
      if (!record.owner || typeof record.owner !== "string") {
        throw new InvariantRegistryError(`invariant "${record.name}" has no owner (0 invariants without an owner)`);
      }
      if (!FAMILY_IDS.has(record.family)) {
        throw new InvariantRegistryError(`invariant "${record.name}" references unknown family "${String(record.family)}" (the 8 TST.003 families only)`);
      }
      if (!CADENCES.has(record.cadence)) {
        throw new InvariantRegistryError(`invariant "${record.name}" has unknown cadence "${String(record.cadence)}"`);
      }
      if (typeof record.check !== "function") {
        throw new InvariantRegistryError(`invariant "${record.name}" has no check function`);
      }
      byName.set(record.name, record);
      order.push(record);
    },

    list(): InvariantRecord[] {
      return [...order];
    },

    loadFamilyStubs(): { registered: number; families: InvariantFamilyId[] } {
      const families: InvariantFamilyId[] = [];
      for (const family of INVARIANT_FAMILIES) {
        const stubName = `stub:${family.family}`;
        if (byName.has(stubName)) continue;
        this.register({
          name: stubName,
          family: family.family,
          owner: family.owner,
          cadence: family.cadence.startsWith("per-tick") || family.cadence.startsWith("monthly")
            ? (family.cadence.startsWith("per-tick") ? "per-tick" : "monthly")
            : family.cadence.startsWith("per-delivery") ? "per-delivery" : "event-driven",
          check: (state: unknown): InvariantCheckResult => ({
            ok: state !== null && state !== undefined,
            detail: `family stub for "${family.family}" — domain checks register against this family in later phases`,
          }),
        });
        families.push(family.family);
      }
      return { registered: families.length, families };
    },

    runAll(state: unknown): { name: string; family: InvariantFamilyId; owner: string; result: InvariantCheckResult }[] {
      return order.map((invariant) => ({
        name: invariant.name,
        family: invariant.family,
        owner: invariant.owner,
        result: invariant.check(state),
      }));
    },

    get size(): number {
      return order.length;
    },
  };
}
