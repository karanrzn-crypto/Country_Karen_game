/**
 * packages/sim-core/src/kernel/api/index.ts — the STABLE PUBLIC API anchor
 * of the kernel (WBS-002044, KRN#modules L4 "kernel/core", AUTO-048,
 * AUTO-013, DEC-012).
 *
 * This module is the ONE surface every consumer outside the kernel uses:
 *   - domain systems (P06+: CTY, POP, ECO, …) call the four groups;
 *   - the Worker host (REL/UIX, AUTO-048) marshals the versioned message
 *     contract below over postMessage — UI and render never import the
 *     kernel directly, they only receive messages;
 *   - tools (TST replay, PRF profiling) also stay on this surface.
 *
 * The facade exposes EXACTLY 4 groups (the frozen spec shape):
 *   commands    — command submission (schedule + immediate run + catalog)
 *   queries     — read-only store rows and ledger balances
 *   snapshots   — build/publish/subscribe of the read-only view model
 *   diagnostics — read-only diagnostics records and explanation records
 *
 * Versioning: KERNEL_API_VERSION stamps every message envelope; a packet
 * with a different version is rejected at the boundary (E-CORRUPT class,
 * E-API-VERSION code) with NO partial application — the frozen-spec
 * compatibility rule (0 breaking changes; a new version means a new
 * explicit migration, never a silent reinterpretation).
 *
 * Determinism (CS-05/CS-06, LINT-DET-*): no wall clocks, no Math.random,
 * no unordered-container iteration. The store register and the listener
 * list are point-lookup/ordered-array structures; listeners fire in
 * registration order.
 */

import type { CommandHooks, CommandTypeDescriptor, ScheduleOutcome } from "../commands/bus.ts";
import { CommandBus } from "../commands/bus.ts";
import type { CommandResult } from "../commands/results.ts";
import { CorruptInputError } from "../errors/taxonomy.ts";
import type { AccountFamily, AccountInfo, AccountStore } from "../ledger/accounts.ts";
import { ACCOUNT_FAMILIES } from "../ledger/accounts.ts";
import type { EntityStore } from "../registry.ts";
import { buildSnapshot, encodeDelta } from "../views/snapshot.ts";
import type { ViewModelSnapshot, DeltaMessage } from "../views/snapshot.ts";
import type { ExplanationRecord, LogRecord } from "../diagnostics/log.ts";
import type { DiagnosticsLog } from "../diagnostics/log.ts";

/** The public API contract version (bumped ONLY with an explicit migration). */
export const KERNEL_API_VERSION = 1;

// ------------------------------------------------------------------ helpers

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expectCondition(condition: boolean, code: string, message: string): void {
  if (!condition) {
    throw new CorruptInputError(code, message);
  }
}

/** Non-negative integer check shared by the query/message validators. */
function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

// ------------------------------------------------------------------- groups

/** Group 1 — commands: the ONLY way state-changing intent enters the sim. */
export interface KernelApiCommands {
  /** Queue a validated envelope on the bounded scheduled queue (player/AI path). */
  submit(env: unknown): ScheduleOutcome;
  /** Run the five-stage pipeline immediately (script/test path — same stages). */
  runImmediate(env: unknown): CommandResult;
  /** Register one command type in the domain catalog (duplicate codes reject). */
  registerCommandType(descriptor: CommandTypeDescriptor, hooks?: CommandHooks): void;
  /** Scheduled-queue occupancy (observation only). */
  queueLength(): number;
  /** Whether a command id was already scheduled (uniqueness probe). */
  hasSeen(commandId: number): boolean;
}

/** Group 2 — queries: read-only store rows and ledger balances. */
export interface KernelApiQueries {
  /** Type codes of the store register, in register (hash-input) order. */
  storeTypeCodes(): readonly string[];
  /** Live entity count of one store (unknown typeCode rejects). */
  storeCount(typeCode: string): number;
  /** Whether a stable entity id is live in the given store. */
  storeHas(typeCode: string, id: number): boolean;
  /** One row as a frozen field-name→value record (null when the id is dead). */
  storeRow(typeCode: string, id: number): Readonly<Record<string, number>> | null;
  /** Ascending live ids of one store (the deterministic iteration order). */
  storeLiveIds(typeCode: string): Uint32Array;
  /** Live account count of the ledger. */
  ledgerCount(): number;
  /** Account id of (family, owner, assetId) or null when absent. */
  ledgerLookup(family: AccountFamily, owner: number, assetId: string): number | null;
  /** Balance of one account (null when the account is not live). */
  ledgerBalance(accountId: number): number | null;
  /** Account info record (null when the account is not live). */
  ledgerAccountInfo(accountId: number): AccountInfo | null;
  /** Interned asset keys ("family:assetId") of the ledger, in table order. */
  ledgerAssets(): readonly string[];
}

/** What a snapshot subscriber receives on publish (registration order). */
export interface SnapshotDelivery {
  readonly apiVersion: number;
  readonly day: number;
  readonly snapshot: ViewModelSnapshot;
  /** Delta vs the previous published snapshot (null on the first publish). */
  readonly delta: DeltaMessage | null;
}

/** Snapshot listener handle — call to unsubscribe (idempotent). */
export type Unsubscribe = () => void;

/** Group 3 — snapshots: the read-only view model and its subscription. */
export interface KernelApiSnapshots {
  /** Build the immutable snapshot of all stores for a day (no publish). */
  build(day: number): ViewModelSnapshot;
  /**
   * Publish the day's snapshot: builds it, encodes the delta vs the last
   * published snapshot and delivers both to every subscriber, in
   * registration order. Returns the delivery payload.
   */
  publish(day: number): SnapshotDelivery;
  /** The last published snapshot (null before the first publish). */
  lastPublished(): ViewModelSnapshot | null;
  /** Subscribe to publishes; returns an idempotent unsubscribe handle. */
  subscribe(listener: (delivery: SnapshotDelivery) => void): Unsubscribe;
}

/** Group 4 — diagnostics: read-only log records and explanation records. */
export interface KernelApiDiagnostics {
  /** Domain codes that hold at least one record (the frozen SYSTEM_CODES table order). */
  domains(): readonly string[];
  /** The stored records of one domain (oldest→newest; frozen view). */
  records(systemCode: string): readonly LogRecord[];
  /** Record count of one domain (0 for unknown domains). */
  recordCount(systemCode: string): number;
  /** Records dropped by the ring buffer of one domain. */
  dropped(systemCode: string): number;
  /** Records dropped by the per-day sampling cap (all domains). */
  samplingDropped(): number;
  /** Per-domain ring capacity (the ASM-KRN-06 bound). */
  bufferCapacity(): number;
  /** Build one decision-explanation record (AUTO-042; max 5 factors). */
  buildExplanation(input: unknown): ExplanationRecord;
}

/** The frozen four-group facade — the stable public API object itself. */
export interface KernelApi {
  readonly commands: KernelApiCommands;
  readonly queries: KernelApiQueries;
  readonly snapshots: KernelApiSnapshots;
  readonly diagnostics: KernelApiDiagnostics;
}

/** Collaborators injected by the orchestrator (no service locator). */
export interface KernelApiDeps {
  readonly bus: CommandBus;
  /** The store register — order is hash-input order and must stay stable. */
  readonly stores: readonly EntityStore[];
  readonly accounts: AccountStore;
  readonly diagnostics: DiagnosticsLog;
}

// ------------------------------------------------------- snapshot internals

interface Subscription {
  readonly listener: (delivery: SnapshotDelivery) => void;
  active: boolean;
}

// ------------------------------------------------------------ construction

function isCommandBusLike(value: unknown): value is CommandBus {
  if (typeof value !== "object" || value === null) return false;
  const v = value as CommandBus;
  return typeof v.schedule === "function" && typeof v.runCommand === "function" && typeof v.registerCommandType === "function";
}

function isAccountStoreLike(value: unknown): value is AccountStore {
  if (typeof value !== "object" || value === null) return false;
  const v = value as AccountStore;
  return typeof v.lookup === "function" && typeof v.getBalance === "function" && typeof v.info === "function";
}

function isDiagnosticsLogLike(value: unknown): value is DiagnosticsLog {
  if (typeof value !== "object" || value === null) return false;
  const v = value as DiagnosticsLog;
  return typeof v.records === "function" && typeof v.explanation === "function" && typeof v.activeDomains === "function";
}

function isEntityStoreLike(value: unknown): value is EntityStore {
  if (typeof value !== "object" || value === null) return false;
  const v = value as EntityStore;
  return typeof v.lookup === "function" && typeof v.store?.column === "function" && typeof v.store?.typeCode === "string";
}

/**
 * Create the public API facade over the injected collaborators. Structural
 * dependency checks reject at the boundary (E-CORRUPT class): a facade over
 * malformed deps would otherwise lock poor shapes into the frozen surface.
 */
export function createKernelApi(deps: KernelApiDeps): KernelApi {
  if (!isPlainObject(deps)) {
    throw new CorruptInputError("E-API-DEPS", "kernel API deps must be a plain object { bus, stores, accounts, diagnostics }");
  }
  expectCondition(isCommandBusLike(deps.bus), "E-API-DEPS", "deps.bus must be a CommandBus (schedule/runCommand/registerCommandType)");
  expectCondition(Array.isArray(deps.stores), "E-API-DEPS", "deps.stores must be an array of EntityStore (the register, hash-input order)");
  for (let i = 0; i < deps.stores.length; i++) {
    expectCondition(
      isEntityStoreLike(deps.stores[i]),
      "E-API-DEPS",
      `deps.stores[${i}] must be an EntityStore (lookup + SoaStore with column/typeCode)`,
    );
  }
  expectCondition(isAccountStoreLike(deps.accounts), "E-API-DEPS", "deps.accounts must be an AccountStore (lookup/getBalance/info)");
  expectCondition(isDiagnosticsLogLike(deps.diagnostics), "E-API-DEPS", "deps.diagnostics must be a DiagnosticsLog (records/explanation/activeDomains)");

  const bus = deps.bus;
  const accounts = deps.accounts;
  const diagnostics = deps.diagnostics;

  // point-lookup register (typeCode → store); NEVER iterated (determinism)
  const storeByCode = new Map<string, EntityStore>();
  for (let i = 0; i < deps.stores.length; i++) {
    const store = deps.stores[i] as EntityStore;
    const code = store.store.typeCode;
    if (storeByCode.has(code)) {
      throw new CorruptInputError("E-API-DEPS", `duplicate store typeCode "${code}" in the register (codes are unique)`);
    }
    storeByCode.set(code, store);
  }
  const register: readonly EntityStore[] = deps.stores.slice();

  function storeOf(typeCode: string): EntityStore {
    const store = storeByCode.get(typeCode);
    if (store === undefined) {
      throw new CorruptInputError("E-API-STORE", `no store with typeCode ${JSON.stringify(typeCode)} in the register`);
    }
    return store;
  }

  const commands: KernelApiCommands = {
    submit(env: unknown): ScheduleOutcome {
      return bus.schedule(env);
    },
    runImmediate(env: unknown): CommandResult {
      return bus.runCommand(env);
    },
    registerCommandType(descriptor: CommandTypeDescriptor, hooks?: CommandHooks): void {
      bus.registerCommandType(descriptor, hooks ?? {});
    },
    queueLength(): number {
      return bus.queueLength;
    },
    hasSeen(commandId: number): boolean {
      return bus.hasSeen(commandId);
    },
  };

  const queries: KernelApiQueries = {
    storeTypeCodes(): readonly string[] {
      const codes: string[] = [];
      for (let i = 0; i < register.length; i++) codes.push((register[i] as EntityStore).store.typeCode);
      return codes;
    },
    storeCount(typeCode: string): number {
      return storeOf(typeCode).count;
    },
    storeHas(typeCode: string, id: number): boolean {
      return storeOf(typeCode).has(id);
    },
    storeRow(typeCode: string, id: number): Readonly<Record<string, number>> | null {
      const store = storeOf(typeCode);
      const dense = store.lookup(id);
      if (dense === undefined) return null;
      const names = store.store.columnNames; // ["id", ...schema fields]
      const row: Record<string, number> = {};
      for (let f = 1; f < names.length; f++) {
        const name = names[f] as string;
        row[name] = (store.store.column(name) as Float64Array | Int32Array)[dense] as number;
      }
      return Object.freeze(row);
    },
    storeLiveIds(typeCode: string): Uint32Array {
      return storeOf(typeCode).liveIds();
    },
    ledgerCount(): number {
      return accounts.count;
    },
    ledgerLookup(family: AccountFamily, owner: number, assetId: string): number | null {
      return accounts.lookup(family, owner, assetId) ?? null;
    },
    ledgerBalance(accountId: number): number | null {
      return accounts.has(accountId) ? accounts.getBalance(accountId) : null;
    },
    ledgerAccountInfo(accountId: number): AccountInfo | null {
      return accounts.has(accountId) ? accounts.info(accountId) : null;
    },
    ledgerAssets(): readonly string[] {
      const out: string[] = [];
      for (let i = 0; i < accounts.assetCount; i++) out.push(accounts.assetIdAt(i));
      return out;
    },
  };

  // subscription state — ordered array, listeners fire in registration order
  const subscriptions: Subscription[] = [];
  let lastSnapshot: ViewModelSnapshot | null = null;

  const snapshots: KernelApiSnapshots = {
    build(day: number): ViewModelSnapshot {
      return buildSnapshot(register, day);
    },
    publish(day: number): SnapshotDelivery {
      const snapshot = buildSnapshot(register, day);
      const delta = lastSnapshot === null ? null : encodeDelta(lastSnapshot, snapshot);
      lastSnapshot = snapshot;
      const delivery: SnapshotDelivery = Object.freeze({
        apiVersion: KERNEL_API_VERSION,
        day,
        snapshot,
        delta: delta === null ? null : Object.freeze(delta),
      });
      // registration order; a throwing listener is an E-FAULT-class defect
      // in the HOST bridge and propagates (no swallow, no partial continue)
      for (let i = 0; i < subscriptions.length; i++) {
        const sub = subscriptions[i] as Subscription;
        if (sub.active) sub.listener(delivery);
      }
      return delivery;
    },
    lastPublished(): ViewModelSnapshot | null {
      return lastSnapshot;
    },
    subscribe(listener: (delivery: SnapshotDelivery) => void): Unsubscribe {
      expectCondition(typeof listener === "function", "E-API-SUBSCRIBE", "snapshot listener must be a function");
      const sub: Subscription = { listener, active: true };
      subscriptions.push(sub);
      let done = false;
      return () => {
        if (done) return; // idempotent unsubscribe
        done = true;
        sub.active = false;
        const at = subscriptions.indexOf(sub);
        if (at >= 0) subscriptions.splice(at, 1);
      };
    },
  };

  const diagnosticsGroup: KernelApiDiagnostics = {
    domains(): readonly string[] {
      return diagnostics.activeDomains();
    },
    records(systemCode: string): readonly LogRecord[] {
      return diagnostics.records(systemCode);
    },
    recordCount(systemCode: string): number {
      return diagnostics.size(systemCode);
    },
    dropped(systemCode: string): number {
      return diagnostics.dropped(systemCode);
    },
    samplingDropped(): number {
      return diagnostics.samplingDropped;
    },
    bufferCapacity(): number {
      return diagnostics.bufferCapacity;
    },
    buildExplanation(input: unknown): ExplanationRecord {
      return diagnostics.explanation(input);
    },
  };

  return Object.freeze({
    commands: Object.freeze(commands),
    queries: Object.freeze(queries),
    snapshots: Object.freeze(snapshots),
    diagnostics: Object.freeze(diagnosticsGroup),
  });
}

// -------------------------------------------------- Worker message contract

/**
 * The versioned Worker message contract (AUTO-048). One request kind per
 * facade operation the host/UI may invoke remotely; the PUSHED snapshot
 * channel is the `snapshots.subscribe` facade call the HOST wires once per
 * session (subscription lifetime belongs to the host, not to a message).
 * The packet shapes are FROZEN: unknown fields reject at the boundary.
 */
export type KernelApiRequest =
  | { readonly kernelApiVersion: number; readonly kind: "command.submit"; readonly envelope: unknown }
  | { readonly kernelApiVersion: number; readonly kind: "command.run"; readonly envelope: unknown }
  | { readonly kernelApiVersion: number; readonly kind: "query.store-count"; readonly typeCode: string }
  | { readonly kernelApiVersion: number; readonly kind: "query.store-row"; readonly typeCode: string; readonly id: number }
  | { readonly kernelApiVersion: number; readonly kind: "query.ledger-balance"; readonly accountId: number }
  | { readonly kernelApiVersion: number; readonly kind: "query.ledger-account"; readonly accountId: number }
  | { readonly kernelApiVersion: number; readonly kind: "query.ledger-lookup"; readonly family: string; readonly owner: number; readonly assetId: string }
  | { readonly kernelApiVersion: number; readonly kind: "query.ledger-count" }
  | { readonly kernelApiVersion: number; readonly kind: "snapshot.build"; readonly day: number }
  | { readonly kernelApiVersion: number; readonly kind: "snapshot.publish"; readonly day: number }
  | { readonly kernelApiVersion: number; readonly kind: "snapshot.last" }
  | { readonly kernelApiVersion: number; readonly kind: "diagnostics.domains" }
  | { readonly kernelApiVersion: number; readonly kind: "diagnostics.records"; readonly systemCode: string }
  | { readonly kernelApiVersion: number; readonly kind: "diagnostics.stats" };

/** One response per request kind — same version stamp, frozen shapes. */
export type KernelApiResponse =
  | { readonly kernelApiVersion: number; readonly kind: "command.submitted"; readonly outcome: ScheduleOutcome }
  | { readonly kernelApiVersion: number; readonly kind: "command.run-result"; readonly result: CommandResult }
  | { readonly kernelApiVersion: number; readonly kind: "query.store-count"; readonly count: number }
  | { readonly kernelApiVersion: number; readonly kind: "query.store-row"; readonly row: Readonly<Record<string, number>> | null }
  | { readonly kernelApiVersion: number; readonly kind: "query.ledger-balance"; readonly balance: number | null }
  | { readonly kernelApiVersion: number; readonly kind: "query.ledger-account"; readonly info: AccountInfo | null }
  | { readonly kernelApiVersion: number; readonly kind: "query.ledger-lookup"; readonly accountId: number | null }
  | { readonly kernelApiVersion: number; readonly kind: "query.ledger-count"; readonly count: number }
  | { readonly kernelApiVersion: number; readonly kind: "snapshot.built"; readonly snapshot: ViewModelSnapshot }
  | { readonly kernelApiVersion: number; readonly kind: "snapshot.published"; readonly delivery: SnapshotDelivery }
  | { readonly kernelApiVersion: number; readonly kind: "snapshot.last"; readonly snapshot: ViewModelSnapshot | null }
  | { readonly kernelApiVersion: number; readonly kind: "diagnostics.domains"; readonly domains: readonly string[] }
  | { readonly kernelApiVersion: number; readonly kind: "diagnostics.records"; readonly records: readonly LogRecord[] }
  | { readonly kernelApiVersion: number; readonly kind: "diagnostics.stats"; readonly domains: readonly string[]; readonly samplingDropped: number; readonly bufferCapacity: number };

/** The frozen request-kind table (point-lookup, never iterated). */
const REQUEST_KINDS = new Set([
  "command.submit", "command.run",
  "query.store-count", "query.store-row", "query.ledger-balance",
  "query.ledger-account", "query.ledger-lookup", "query.ledger-count",
  "snapshot.build", "snapshot.publish", "snapshot.last",
  "diagnostics.domains", "diagnostics.records", "diagnostics.stats",
]);

/** Per-kind frozen field table for the boundary validation. */
const KIND_FIELDS: Readonly<Record<string, readonly string[]>> = {
  "command.submit": ["kernelApiVersion", "kind", "envelope"],
  "command.run": ["kernelApiVersion", "kind", "envelope"],
  "query.store-count": ["kernelApiVersion", "kind", "typeCode"],
  "query.store-row": ["kernelApiVersion", "kind", "typeCode", "id"],
  "query.ledger-balance": ["kernelApiVersion", "kind", "accountId"],
  "query.ledger-account": ["kernelApiVersion", "kind", "accountId"],
  "query.ledger-lookup": ["kernelApiVersion", "kind", "family", "owner", "assetId"],
  "query.ledger-count": ["kernelApiVersion", "kind"],
  "snapshot.build": ["kernelApiVersion", "kind", "day"],
  "snapshot.publish": ["kernelApiVersion", "kind", "day"],
  "snapshot.last": ["kernelApiVersion", "kind"],
  "diagnostics.domains": ["kernelApiVersion", "kind"],
  "diagnostics.records": ["kernelApiVersion", "kind", "systemCode"],
  "diagnostics.stats": ["kernelApiVersion", "kind"],
};

/**
 * Boundary decoder for one Worker request packet. Rejects (E-CORRUPT
 * class, named codes) on: non-object packets, a missing/mismatched
 * kernelApiVersion (E-API-VERSION), unknown kinds (E-API-KIND), unknown
 * or missing fields (E-API-FIELD) and malformed field values. A rejected
 * packet is never partially applied.
 */
export function decodeKernelApiRequest(raw: unknown): KernelApiRequest {
  if (!isPlainObject(raw)) {
    throw new CorruptInputError("E-API-PACKET", `kernel API request must be a plain object, got ${typeof raw}`);
  }
  const version = raw.kernelApiVersion;
  if (typeof version !== "number" || !Number.isInteger(version)) {
    throw new CorruptInputError("E-API-VERSION", `kernelApiVersion must be an integer, got ${JSON.stringify(version)}`);
  }
  if (version !== KERNEL_API_VERSION) {
    throw new CorruptInputError("E-API-VERSION", `kernelApiVersion ${version} is not supported by this kernel (expected ${KERNEL_API_VERSION}; bumping the version needs an explicit migration — no silent reinterpretation)`);
  }
  const kind = raw.kind;
  if (typeof kind !== "string" || !REQUEST_KINDS.has(kind)) {
    throw new CorruptInputError("E-API-KIND", `unknown kernel API request kind ${JSON.stringify(kind)} (the kind table is frozen)`);
  }
  const fields = KIND_FIELDS[kind] as readonly string[];
  const known = new Set(fields);
  for (const key of Object.keys(raw)) {
    if (!known.has(key)) {
      throw new CorruptInputError("E-API-FIELD", `unknown field "${key}" for kernel API request kind "${kind}" (the packet shape is frozen)`);
    }
  }
  for (let i = 0; i < fields.length; i++) {
    if (raw[fields[i] as string] === undefined) {
      throw new CorruptInputError("E-API-FIELD", `missing mandatory field "${fields[i] as string}" for kernel API request kind "${kind}"`);
    }
  }
  if (kind === "query.store-count" || kind === "query.store-row") {
    if (typeof raw.typeCode !== "string") {
      throw new CorruptInputError("E-API-FIELD", `"${kind}".typeCode must be a string, got ${JSON.stringify(raw.typeCode)}`);
    }
  }
  if (kind === "query.store-row" && !isNonNegativeInt(raw.id)) {
    throw new CorruptInputError("E-API-FIELD", `"query.store-row".id must be a non-negative integer, got ${JSON.stringify(raw.id)}`);
  }
  if ((kind === "query.ledger-balance" || kind === "query.ledger-account") && !isNonNegativeInt(raw.accountId)) {
    throw new CorruptInputError("E-API-FIELD", `"${kind}".accountId must be a non-negative integer, got ${JSON.stringify(raw.accountId)}`);
  }
  if (kind === "query.ledger-lookup") {
    if (typeof raw.family !== "string" || !(ACCOUNT_FAMILIES as readonly string[]).includes(raw.family)) {
      throw new CorruptInputError("E-API-FIELD", `"query.ledger-lookup".family must be one of ${ACCOUNT_FAMILIES.join(" | ")}, got ${JSON.stringify(raw.family)}`);
    }
    if (!isNonNegativeInt(raw.owner)) {
      throw new CorruptInputError("E-API-FIELD", `"query.ledger-lookup".owner must be a non-negative integer, got ${JSON.stringify(raw.owner)}`);
    }
    if (typeof raw.assetId !== "string" || raw.assetId.length === 0) {
      throw new CorruptInputError("E-API-FIELD", `"query.ledger-lookup".assetId must be a non-empty string, got ${JSON.stringify(raw.assetId)}`);
    }
  }
  if ((kind === "snapshot.build" || kind === "snapshot.publish") && !isNonNegativeInt(raw.day)) {
    throw new CorruptInputError("E-API-FIELD", `"${kind}".day must be a non-negative integer, got ${JSON.stringify(raw.day)}`);
  }
  if (kind === "diagnostics.records" && (typeof raw.systemCode !== "string" || raw.systemCode.length === 0)) {
    throw new CorruptInputError("E-API-FIELD", `"diagnostics.records".systemCode must be a non-empty string, got ${JSON.stringify(raw.systemCode)}`);
  }
  return raw as unknown as KernelApiRequest;
}

/**
 * Execute one decoded request against the facade — the function the Worker
 * host calls in its onmessage handler (AUTO-048). Boundary rejections
 * (decoder) throw BEFORE any state is touched; the response carries the
 * same version stamp back to the UI side.
 */
export function dispatchKernelApiRequest(api: KernelApi, raw: unknown): KernelApiResponse {
  const req = decodeKernelApiRequest(raw);
  switch (req.kind) {
    case "command.submit":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "command.submitted", outcome: api.commands.submit(req.envelope) };
    case "command.run":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "command.run-result", result: api.commands.runImmediate(req.envelope) };
    case "query.store-count":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "query.store-count", count: api.queries.storeCount(req.typeCode) };
    case "query.store-row":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "query.store-row", row: api.queries.storeRow(req.typeCode, req.id) };
    case "query.ledger-balance":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "query.ledger-balance", balance: api.queries.ledgerBalance(req.accountId) };
    case "query.ledger-account":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "query.ledger-account", info: api.queries.ledgerAccountInfo(req.accountId) };
    case "query.ledger-lookup":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "query.ledger-lookup", accountId: api.queries.ledgerLookup(req.family as AccountFamily, req.owner, req.assetId) };
    case "query.ledger-count":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "query.ledger-count", count: api.queries.ledgerCount() };
    case "snapshot.build":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "snapshot.built", snapshot: api.snapshots.build(req.day) };
    case "snapshot.publish":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "snapshot.published", delivery: api.snapshots.publish(req.day) };
    case "snapshot.last":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "snapshot.last", snapshot: api.snapshots.lastPublished() };
    case "diagnostics.domains":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "diagnostics.domains", domains: api.diagnostics.domains() };
    case "diagnostics.records":
      return { kernelApiVersion: KERNEL_API_VERSION, kind: "diagnostics.records", records: api.diagnostics.records(req.systemCode) };
    case "diagnostics.stats":
      return {
        kernelApiVersion: KERNEL_API_VERSION,
        kind: "diagnostics.stats",
        domains: api.diagnostics.domains(),
        samplingDropped: api.diagnostics.samplingDropped(),
        bufferCapacity: api.diagnostics.bufferCapacity(),
      };
  }
}

/**
 * Encode one response for the Worker channel: the canonical JSON form of
 * the frozen response record (JSON-safe by construction — every payload
 * is a plain frozen record of primitives/arrays; typed arrays never cross
 * this boundary).
 */
export function encodeKernelApiResponse(response: KernelApiResponse): string {
  return JSON.stringify(response);
}
