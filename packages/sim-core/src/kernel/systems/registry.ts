/**
 * packages/sim-core/src/kernel/systems/registry.ts — system registration
 * with declared read/write sets and the scheduler DAG (WBS-002031,
 * KRN#scheduler, AUTO-052, KRN registration rules).
 *
 * A system registration declares:
 *   name        unique system name (the stable identifier in reports)
 *   systemCode  one of the 40 system codes (SYSTEM_CODES) — also the
 *               level-1 PRNG stream key and the ownership identity
 *   cadence     daily | weekly | monthly | quarterly | annual (the tick
 *               cadence — TIM owns the clock; the registry only records
 *               and exposes it)
 *   reads       field-level access keys "typeCode.fieldName"
 *   writes      field-level access keys "typeCode.fieldName"
 *
 * Registration rules (KRN registration test rules):
 *   - a registration with NEITHER a readSet NOR a writeSet is rejected;
 *   - every key must resolve against the registered store catalog
 *     (unknown store/field → E-CORRUPT class, the registration packet is
 *     corrupt data at the boot boundary);
 *   - a WRITE on a store whose ownerSystem is a different code is an
 *     UNDECLARED ACCESS → E-REG-UNDECLARED (the ONLY undeclared-access
 *     code — the single-writer ownership rule, KRN#ownership);
 *   - a store may have at most ONE writer system (a second writer is
 *     rejected, E-REG-WRITER — corruption of the ownership matrix);
 *   - a registration whose writer→reader edges would close a dependency
 *     cycle is rejected with E-REG-CYCLE (the ONLY cycle code); the
 *     registry stays unchanged after any rejection.
 *
 * DAG and execution order (KRN#scheduler): for every store, one edge from
 * the WRITER to each READER; the topological order is (topological rank,
 * then system name ascending) — the stable tie-break makes the order a
 * pure function of the DECLARED SET, identical across registration orders
 * (same graph in, same order out, whatever the arrival order).
 *
 * The PRNG stream of a system is derived from its systemCode (streams.ts
 * level-1 keys); its invariants register in the invariant registry — the
 * kernel-side registration here carries the access sets and the cadence.
 *
 * Determinism: no clocks, no randomness; the per-name maps are
 * point-lookup only — every graph walk runs over name-SORTED arrays.
 */

import { SYSTEM_CODES } from "../schema.ts";
import type { EntitySchema, SystemCode } from "../schema.ts";
import { CorruptInputError } from "../errors/taxonomy.ts";

/** System tick cadences — EXACTLY 5 values, fine → coarse (mirrors TIM). */
export const SYSTEM_CADENCES = ["daily", "weekly", "monthly", "quarterly", "annual"] as const;
export type SystemCadence = (typeof SYSTEM_CADENCES)[number];

/** Cadence period in simulation days (due iff day >= 1 && day % period === 0). */
export const SYSTEM_CADENCE_PERIOD_DAYS: Readonly<Record<SystemCadence, number>> = {
  daily: 1,
  weekly: 7,
  monthly: 30,
  quarterly: 90,
  annual: 365,
};

/** A canonical access key: "typeCode.fieldName" (field-level declaration). */
export type AccessKey = string;

/** One system registration (the kernel-side declaration packet). */
export interface SystemRegistration {
  readonly name: string;
  readonly systemCode: SystemCode;
  readonly cadence: SystemCadence;
  readonly reads: readonly AccessKey[];
  readonly writes: readonly AccessKey[];
}

/** Boot report — the DAG report the diagnostics log consumes (KRN outputs). */
export interface BootReport {
  readonly systemCount: number;
  readonly topologicalOrder: readonly string[];
  readonly edgeCount: number;
}

const NAME_RE = /^[a-z][a-z0-9]*(\.[a-z][a-zA-Z0-9]*)*$/;
const ACCESS_KEY_RE = /^[a-z][a-z0-9_]*\.[a-z][a-zA-Z0-9]*$/;

interface SystemEntry {
  readonly def: SystemRegistration;
  /** store typeCodes written (sorted unique). */
  readonly writeStores: readonly string[];
  /** store typeCodes read (sorted unique). */
  readonly readStores: readonly string[];
}

/** Parse one access key into (store, field); throws on malformed shape. */
function parseAccessKey(key: string, setName: string): { store: string; field: string } {
  if (typeof key !== "string" || !ACCESS_KEY_RE.test(key)) {
    throw new CorruptInputError(
      "E-REG-KEY",
      `${setName} key ${JSON.stringify(key)} must be a field-level access key "typeCode.fieldName" (e.g. "province.population")`,
    );
  }
  const dot = key.indexOf(".");
  return { store: key.slice(0, dot), field: key.slice(dot + 1) };
}

/** Insert `value` into a sorted array if absent (binary search). */
function insertSorted(list: string[], value: string): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((list[mid] as string) < value) lo = mid + 1;
    else hi = mid;
  }
  if (lo < list.length && (list[lo] as string) === value) return;
  list.splice(lo, 0, value);
}

/**
 * The system registry: the boot-born register of declared systems plus
 * the dependency DAG (KRN state item 7). Registration order never leaks
 * into any observable output — topologicalOrder() is a pure function of
 * the declared set.
 */
export class SystemRegistry {
  private readonly catalog: readonly EntitySchema[];
  /** typeCode → field name set (point-lookup). */
  private readonly fieldsOf = new Map<string, Set<string>>();
  /** typeCode → ownerSystem code (the ownership matrix, point-lookup). */
  private readonly ownerOf = new Map<string, string>();
  /** name → entry (point-lookup only, never iterated). */
  private readonly byName = new Map<string, SystemEntry>();
  /** registered names kept name-sorted (insertSorted on register) — the deterministic walk order. */
  private readonly names: string[] = [];
  /** store typeCode → the writer system names (sorted — one code may own several writer systems, one per field set). */
  private readonly writersOf = new Map<string, string[]>();
  /** full access key "store.field" → its (single) writer system name. */
  private readonly fieldWriterOf = new Map<string, string>();
  /** adjacency: system name → successor names (writer → reader edges), sorted. */
  private readonly adjacency = new Map<string, string[]>();

  /**
   * @param catalog the registered store schemas — the ownership matrix
   * source (typeCode → fields + ownerSystem). Store shapes were validated
   * by the schema module at store construction; here the catalog itself
   * is checked (array, unique typeCodes).
   */
  constructor(catalog: readonly EntitySchema[]) {
    if (!Array.isArray(catalog)) {
      throw new CorruptInputError("E-REG-CATALOG", `catalog must be an array of EntitySchema, got ${typeof catalog}`);
    }
    const seenStores = new Set<string>();
    for (let i = 0; i < catalog.length; i++) {
      const schema = catalog[i] as EntitySchema | undefined;
      if (schema === null || schema === undefined || typeof schema !== "object") {
        throw new CorruptInputError("E-REG-CATALOG", `catalog[${i}] must be an EntitySchema object`);
      }
      if (seenStores.has(schema.typeCode)) {
        throw new CorruptInputError("E-REG-CATALOG", `catalog[${i}]: duplicate store typeCode "${schema.typeCode}"`);
      }
      seenStores.add(schema.typeCode);
      this.fieldsOf.set(schema.typeCode, new Set(schema.fields.map((f) => f.name)));
      this.ownerOf.set(schema.typeCode, schema.ownerSystem);
    }
    this.catalog = catalog.slice();
  }

  /** Whether a system with this name is registered. */
  has(name: string): boolean {
    return this.byName.has(name);
  }

  /** Number of registered systems. */
  get systemCount(): number {
    return this.byName.size;
  }

  /** The store catalog the registry validates against (defensive copy). */
  get stores(): readonly EntitySchema[] {
    return this.catalog.slice();
  }

  /**
   * Register one system. Every rule is checked BEFORE any mutation — a
   * rejected registration leaves the registry byte-identical.
   */
  register(def: unknown): void {
    if (def === null || typeof def !== "object" || Array.isArray(def)) {
      throw new CorruptInputError("E-REG-PACKET", "system registration must be a plain object");
    }
    const packet = def as Partial<SystemRegistration>;
    const name = packet.name;
    if (typeof name !== "string" || !NAME_RE.test(name) || name.length > 96) {
      throw new CorruptInputError("E-REG-NAME", `system name must match ${NAME_RE.toString()} (<= 96 chars), got ${JSON.stringify(name)}`);
    }
    if (this.byName.has(name)) {
      throw new CorruptInputError("E-REG-DUP", `system "${name}" is already registered (names are unique)`);
    }
    const systemCode = packet.systemCode;
    if (typeof systemCode !== "string" || !(SYSTEM_CODES as readonly string[]).includes(systemCode)) {
      throw new CorruptInputError("E-REG-CODE", `systemCode must be one of the 40 system codes, got ${JSON.stringify(systemCode)}`);
    }
    const cadence = packet.cadence;
    if (typeof cadence !== "string" || !(SYSTEM_CADENCES as readonly string[]).includes(cadence)) {
      throw new CorruptInputError("E-REG-CADENCE", `cadence must be one of ${SYSTEM_CADENCES.join(" | ")} (exactly 5), got ${JSON.stringify(cadence)}`);
    }
    const reads = packet.reads;
    const writes = packet.writes;
    if (!Array.isArray(reads) || !Array.isArray(writes)) {
      throw new CorruptInputError("E-REG-SETS", `reads and writes must be arrays of access keys, got ${JSON.stringify(reads)}/${JSON.stringify(writes)}`);
    }
    if (reads.length === 0 && writes.length === 0) {
      throw new CorruptInputError("E-REG-EMPTY", `system "${name}" declares neither a readSet nor a writeSet — registration without read/write sets is rejected`);
    }
    // resolve every key against the catalog + ownership matrix
    // (list + membership set: dedup via point lookups, iteration over the
    // LIST — never over the unordered container, LINT-DET-ORDER)
    const readStoreList: string[] = [];
    const readStoreSeen = new Set<string>();
    const writeStoreList: string[] = [];
    const writeStoreSeen = new Set<string>();
    for (let i = 0; i < reads.length; i++) {
      const key = reads[i] as string;
      const { store, field } = parseAccessKey(key, "readSet");
      const fields = this.fieldsOf.get(store);
      if (fields === undefined) {
        throw new CorruptInputError("E-REG-KEY", `readSet key "${key}" names unknown store "${store}" (not in the catalog)`);
      }
      if (!fields.has(field)) {
        throw new CorruptInputError("E-REG-KEY", `readSet key "${key}" names unknown field "${field}" of store "${store}"`);
      }
      if (!readStoreSeen.has(store)) {
        readStoreSeen.add(store);
        readStoreList.push(store);
      }
    }
    for (let i = 0; i < writes.length; i++) {
      const key = writes[i] as string;
      const { store, field } = parseAccessKey(key, "writeSet");
      const fields = this.fieldsOf.get(store);
      if (fields === undefined) {
        throw new CorruptInputError("E-REG-KEY", `writeSet key "${key}" names unknown store "${store}" (not in the catalog)`);
      }
      if (!fields.has(field)) {
        throw new CorruptInputError("E-REG-KEY", `writeSet key "${key}" names unknown field "${field}" of store "${store}"`);
      }
      const owner = this.ownerOf.get(store);
      if (owner !== systemCode) {
        // the single-writer ownership rule: writing a store outside the
        // declared ownership is THE undeclared access
        throw new CorruptInputError(
          "E-REG-UNDECLARED",
          `system "${name}" (code ${systemCode}) declares a WRITE on store "${store}" owned by ${JSON.stringify(owner)} — access outside the declared ownership sets (single-writer rule, KRN#ownership)`,
        );
      }
      // FIELD-level single-writer: two systems writing the same field
      // would race (order-dependent results); one store may carry several
      // writer systems of its owner code, each over its OWN field set
      const existingFieldWriter = this.fieldWriterOf.get(key);
      if (existingFieldWriter !== undefined) {
        throw new CorruptInputError("E-REG-WRITER", `field "${key}" already has writer system "${existingFieldWriter}" — a store field has at most ONE writer system`);
      }
      if (!writeStoreSeen.has(store)) {
        writeStoreSeen.add(store);
        writeStoreList.push(store);
      }
    }
    // ---- DAG edges the candidate would add (writer → reader) ----
    // (a) candidate WRITES store S → edge candidate → every registered
    //     READER of S (self-reads are not cross-system dependencies);
    const outgoing: string[] = [];
    for (const store of writeStoreList) {
      for (const [readerName, reader] of this.sortedEntries()) {
        if (reader.readStores.includes(store)) {
          insertSorted(outgoing, readerName);
        }
      }
    }
    // (b) candidate READS store S with registered writer(s) W → edge W →
    //     candidate (every writer of the store the candidate reads)
    const incomingSources: string[] = [];
    for (const store of readStoreList) {
      const writers = this.writersOf.get(store) ?? [];
      for (let w = 0; w < writers.length; w++) {
        const writer = writers[w] as string;
        if (writer !== name) {
          insertSorted(incomingSources, writer);
        }
      }
    }
    // cycle check: all existing registrations are acyclic, so any new
    // cycle passes through the candidate — DFS from the candidate over
    // the augmented graph and see whether the candidate is reachable
    // from itself (E-REG-CYCLE, the ONLY cycle code)
    if (this.closesCycle(name, outgoing, incomingSources)) {
      throw new CorruptInputError(
        "E-REG-CYCLE",
        `registering "${name}" would close a cycle in the writer→reader dependency DAG (read/write dependency cycle — the boot is refused, KRN registration rules)`,
      );
    }
    // ---- commit (no rule can fail past this point) ----
    const entry: SystemEntry = {
      def: { name, systemCode, cadence, reads: reads.slice(), writes: writes.slice() },
      writeStores: writeStoreList.slice().sort(),
      readStores: readStoreList.slice().sort(),
    };
    this.byName.set(name, entry);
    insertSorted(this.names, name);
    for (const store of entry.writeStores) {
      const writers = this.writersOf.get(store);
      if (writers === undefined) {
        this.writersOf.set(store, [name]);
      } else {
        insertSorted(writers, name);
      }
    }
    for (let i = 0; i < writes.length; i++) {
      this.fieldWriterOf.set(writes[i] as string, name);
    }
    this.adjacency.set(name, outgoing);
    for (const source of incomingSources) {
      const list = this.adjacency.get(source);
      if (list !== undefined) {
        insertSorted(list, name);
      }
    }
  }

  /** Deterministic entry iteration: name-ascending (the sorted names array — never Map order). */
  private sortedEntries(): [string, SystemEntry][] {
    const out: [string, SystemEntry][] = [];
    for (const n of this.names) {
      out.push([n, this.byName.get(n) as SystemEntry]);
    }
    return out;
  }

  /**
   * Would the candidate's prospective edges close a cycle? The DFS walks
   * the EXISTING adjacency augmented with both prospective directions:
   * candidate → outgoing, and incomingSource → candidate.
   */
  private closesCycle(candidate: string, outgoing: readonly string[], incomingSources: readonly string[]): boolean {
    const successorsOf = (node: string): readonly string[] => {
      if (node === candidate) return outgoing;
      const base = this.adjacency.get(node) ?? [];
      return incomingSources.includes(node) ? [...base, candidate] : base;
    };
    const visited = new Set<string>();
    const stack: string[] = [...outgoing];
    while (stack.length > 0) {
      const node = stack.pop() as string;
      if (node === candidate) return true;
      if (visited.has(node)) continue;
      visited.add(node);
      const next = successorsOf(node);
      for (let i = 0; i < next.length; i++) {
        stack.push(next[i] as string);
      }
    }
    return false;
  }

  /**
   * The execution order: topological rank, then system name ascending
   * (the stable tie-break). Kahn's algorithm over the writer→reader
   * edges with a name-sorted ready list — a pure function of the
   * declared set, identical across registration orders.
   */
  topologicalOrder(): readonly string[] {
    const indegree = new Map<string, number>();
    const successorsOf = new Map<string, string[]>();
    for (const [name] of this.sortedEntries()) {
      indegree.set(name, 0);
      successorsOf.set(name, []);
    }
    for (const [name] of this.sortedEntries()) {
      const out = this.adjacency.get(name) ?? [];
      for (const target of out) {
        indegree.set(target, (indegree.get(target) as number) + 1);
        (successorsOf.get(name) as string[]).push(target);
      }
    }
    const ready: string[] = [];
    for (const name of this.names) {
      if ((indegree.get(name) ?? 0) === 0) {
        ready.push(name);
      }
    }
    ready.sort();
    const order: string[] = [];
    while (ready.length > 0) {
      const node = ready.shift() as string;
      order.push(node);
      const successors = successorsOf.get(node) as string[];
      for (const succ of successors) {
        const deg = (indegree.get(succ) as number) - 1;
        indegree.set(succ, deg);
        if (deg === 0) {
          insertSorted(ready, succ);
        }
      }
    }
    if (order.length !== this.byName.size) {
      throw new CorruptInputError("E-REG-CYCLE", "the dependency DAG contains a cycle — topological order is undefined (registration should have rejected it)");
    }
    return order;
  }

  /** The cadence a system was registered with (throws when unknown). */
  cadenceOf(name: string): SystemCadence {
    const entry = this.byName.get(name);
    if (entry === undefined) {
      throw new CorruptInputError("E-REG-UNKNOWN", `no system named ${JSON.stringify(name)} is registered`);
    }
    return entry.def.cadence;
  }

  /** The systemCode a system was registered with (the PRNG level-1 key). */
  systemCodeOf(name: string): SystemCode {
    const entry = this.byName.get(name);
    if (entry === undefined) {
      throw new CorruptInputError("E-REG-UNKNOWN", `no system named ${JSON.stringify(name)} is registered`);
    }
    return entry.def.systemCode;
  }

  /** The declared read keys (defensive copy, declaration order preserved). */
  readsOf(name: string): readonly AccessKey[] {
    const entry = this.byName.get(name);
    if (entry === undefined) {
      throw new CorruptInputError("E-REG-UNKNOWN", `no system named ${JSON.stringify(name)} is registered`);
    }
    return entry.def.reads.slice();
  }

  /** The declared write keys (defensive copy, declaration order preserved). */
  writesOf(name: string): readonly AccessKey[] {
    const entry = this.byName.get(name);
    if (entry === undefined) {
      throw new CorruptInputError("E-REG-UNKNOWN", `no system named ${JSON.stringify(name)} is registered`);
    }
    return entry.def.writes.slice();
  }

  /**
   * Names of the systems whose cadence fires on `day`, in topological
   * order (due iff day >= 1 && day % period === 0 — same convention as
   * the invariants checker).
   */
  systemsDueOn(day: number): readonly string[] {
    if (!Number.isInteger(day) || day < 0) {
      throw new CorruptInputError("E-REG-DAY", `day must be a non-negative integer, got ${String(day)}`);
    }
    const due: string[] = [];
    for (const name of this.topologicalOrder()) {
      const period = SYSTEM_CADENCE_PERIOD_DAYS[this.cadenceOf(name)];
      if (day >= 1 && day % period === 0) {
        due.push(name);
      }
    }
    return due;
  }

  /**
   * The boot report (KRN output: "registration/DAG report — system count
   * and topological order" — the caller writes it to the diagnostics log).
   */
  bootReport(): BootReport {
    let edgeCount = 0;
    for (const [name] of this.sortedEntries()) {
      edgeCount += (this.adjacency.get(name) ?? []).length;
    }
    return {
      systemCount: this.byName.size,
      topologicalOrder: this.topologicalOrder(),
      edgeCount,
    };
  }
}
