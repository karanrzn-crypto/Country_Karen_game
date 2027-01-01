/**
 * packages/ui/src/state/viewModel.ts — the Zustand view-model stores fed by
 * read-only snapshots and deltas from the Worker (WBS-038043, UIX#Data-flow,
 * AUTO-048/AUTO-055, ASM-KRN-07, FND#truth-vs-ui).
 *
 * WHAT THIS MODULE OWNS: the UI-side half of the snapshot/delta contract.
 * The simulation runs in a separate Worker and is the ONLY owner of
 * authoritative state; the UI receives view messages and NEVER writes
 * simulation state — the one write path towards the core is the command
 * packet (WBS-038046, not this module).
 *
 * THE MESSAGE CONTRACT (the UI-side mirror of KRN#hash-and-views — the
 * messages cross the Worker boundary as structured clones, so the shapes
 * are structurally compatible but NEVER imported from sim-core; the
 * boundary rule ui -> contracts/render-map forbids it by design):
 *
 *   snapshot envelope  { kind: "snapshot", seq, snapshot }
 *     snapshot = { version: 1, day, tables: { [typeCode]: ViewRow[] } }
 *     — a FULL replacement of the view tables (read-only, rows ascending
 *       by stable id); version is the int32 view-schema version and a
 *       mismatch is a typed refusal (forward incompatibility detection,
 *       AUTO-056-aligned).
 *   delta envelope     { kind: "delta", seq, delta }
 *     delta = { version: 1, day, ops: DeltaOp[] } with EXACTLY the 4
 *     ASM-KRN-07 operation kinds:
 *       init    full replacement of ONE table (carries the table)
 *       upsert  add / replace rows of an existing table
 *       patch   update specific fields of existing rows
 *       remove  remove rows from an existing table
 *
 * SEQUENCE CHECKS (UIX#Data-flow rules 3-4): messages carry a unique
 * monotonic `seq`. A snapshot is accepted when its seq advances the store
 * (a stale replay is refused); a delta must be EXACTLY lastSeq + 1 — a
 * replay (seq <= lastSeq) is refused and a GAP (seq > lastSeq + 1) is
 * refused AND flags the store stale/needs-resync: the host then requests
 * a full snapshot and no panel reports itself up-to-date until it lands
 * (the resync request itself is WBS-038045's transport work).
 *
 * FAILURE DISCIPLINE (CS-09): every rejection is a typed ViewModelRefusal
 * (UIX-VM-*) and application is ATOMIC per message — a refused message
 * leaves the store state byte-identical (validate first, apply to a copy,
 * commit once). The store NEVER mutates an input message and the stored
 * structures are frozen (read-only views).
 *
 * DETERMINISM: row order is the ascending stable-id order everywhere (the
 * kernel's canonical walk); the per-table row map is point-lookup only —
 * it is never iterated (LINT-DET-ORDER discipline adopted in the UI state
 * layer so view state is reproducible). No clocks, no entropy: rendering
 * nondeterminism (AUTO-051) lives in the render layer, not here.
 *
 * React binding is deliberately NOT here: the selector subscriptions that
 * re-render only changed view-models are WBS-038044; this module stays a
 * vanilla (DOM-free, React-free) store that those hooks will wrap.
 */

import { createStore } from "zustand/vanilla";
import type { StoreApi } from "zustand/vanilla";

// ------------------------------------------------------------ the contract

/** The view-schema version this store accepts (must equal the message's). */
export const VIEW_MESSAGE_VERSION = 1;

/** The EXACTLY-4 delta operation kinds (ASM-KRN-07). */
export const DELTA_OP_KINDS = ["init", "upsert", "patch", "remove"] as const;
export type DeltaOpKind = (typeof DELTA_OP_KINDS)[number];

/** One row of a view table — the stable id plus the row's field values. */
export interface ViewRow {
  readonly id: number;
  readonly fields: Readonly<Record<string, number>>;
}

/** A field-level patch of one existing row. */
export interface RowPatch {
  readonly id: number;
  readonly fields: Readonly<Record<string, number>>;
}

/** One delta operation — exactly one of the 4 ASM-KRN-07 kinds. */
export type DeltaOp =
  | { readonly op: "init"; readonly table: string; readonly rows: readonly ViewRow[] }
  | { readonly op: "upsert"; readonly table: string; readonly rows: readonly ViewRow[] }
  | { readonly op: "patch"; readonly table: string; readonly patches: readonly RowPatch[] }
  | { readonly op: "remove"; readonly table: string; readonly ids: readonly number[] };

/** The snapshot payload (Worker → UI, AUTO-048). */
export interface ViewModelSnapshot {
  readonly version: number;
  readonly day: number;
  readonly tables: Readonly<Record<string, readonly ViewRow[]>>;
}

/** The delta payload (Worker → UI, AUTO-048). */
export interface DeltaMessage {
  readonly version: number;
  readonly day: number;
  readonly ops: readonly DeltaOp[];
}

/** The sequenced snapshot envelope the store consumes. */
export interface SnapshotEnvelope {
  readonly kind: "snapshot";
  readonly seq: number;
  readonly snapshot: ViewModelSnapshot;
}

/** The sequenced delta envelope the store consumes. */
export interface DeltaEnvelope {
  readonly kind: "delta";
  readonly seq: number;
  readonly delta: DeltaMessage;
}

/** The typed refusal (CS-09) — every rejection carries a stable code. */
export type ViewModelRefusalCode =
  | "UIX-VM-SHAPE" // not a plain object / wrong field types
  | "UIX-VM-VERSION" // message view-schema version mismatch
  | "UIX-VM-SEQ" // non-integer or non-positive sequence number
  | "UIX-VM-SEQ-STALE" // replay: seq already consumed
  | "UIX-VM-SEQ-GAP" // gap: a delta ahead of lastSeq + 1
  | "UIX-VM-NO-SNAPSHOT" // a delta arrived before any snapshot seeded the store
  | "UIX-VM-TABLE-UNKNOWN" // upsert/patch/remove names an unknown table
  | "UIX-VM-ROW-UNKNOWN" // patch/remove names an unknown row id
  | "UIX-VM-DUP-ID"; // duplicate row id within one message

export class ViewModelRefusal extends Error {
  readonly code: ViewModelRefusalCode;
  constructor(code: ViewModelRefusalCode, message: string) {
    super(message);
    this.name = "ViewModelRefusal";
    this.code = code;
  }
}

// --------------------------------------------------------- structural checks

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2147483647;
}

function isFields(value: unknown): value is Record<string, number> {
  if (!isPlainObject(value)) return false;
  for (const key of Object.keys(value)) {
    if (typeof key !== "string" || key.length === 0) return false;
    if (typeof value[key] !== "number") return false;
  }
  return true;
}

/** Validate one ViewRow payload (shape + id + fields); duplicates checked per batch. */
function checkViewRow(value: unknown, where: string): ViewRow {
  if (!isPlainObject(value)) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}: a row must be a plain object`);
  }
  if (!isId(value["id"])) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}: row.id must be a uint32 integer`);
  }
  if (!isFields(value["fields"])) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}: row.fields must map names to numbers`);
  }
  return { id: value["id"], fields: value["fields"] };
}

/** Validate rows of one table (ascending order NOT required in; sorted out). */
function checkRows(value: unknown, where: string): readonly ViewRow[] {
  if (!Array.isArray(value)) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}: rows must be an array`);
  }
  const seen = new Set<number>();
  const rows: ViewRow[] = [];
  for (let i = 0; i < value.length; i++) {
    const row = checkViewRow(value[i], `${where}[${String(i)}]`);
    if (seen.has(row.id)) {
      throw new ViewModelRefusal("UIX-VM-DUP-ID", `${where}: duplicate row id ${String(row.id)}`);
    }
    seen.add(row.id);
    rows.push(row);
  }
  return rows;
}

/** Validate a full snapshot payload; returns the normalised snapshot. */
function checkSnapshot(value: unknown): ViewModelSnapshot {
  if (!isPlainObject(value)) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", "snapshot must be a plain object");
  }
  if (value["version"] !== VIEW_MESSAGE_VERSION) {
    throw new ViewModelRefusal(
      "UIX-VM-VERSION",
      `snapshot.version must be ${String(VIEW_MESSAGE_VERSION)} (got ${String(value["version"])})`,
    );
  }
  if (!isId(value["day"])) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", "snapshot.day must be a non-negative integer");
  }
  if (!isPlainObject(value["tables"])) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", "snapshot.tables must be a plain object");
  }
  const tables: Record<string, readonly ViewRow[]> = {};
  for (const typeCode of Object.keys(value["tables"]).sort()) {
    tables[typeCode] = checkRows(value["tables"][typeCode], `snapshot.tables.${typeCode}`);
  }
  return { version: VIEW_MESSAGE_VERSION, day: value["day"], tables };
}

/** Validate a full delta payload; returns the normalised delta. */
function checkDelta(value: unknown): DeltaMessage {
  if (!isPlainObject(value)) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", "delta must be a plain object");
  }
  if (value["version"] !== VIEW_MESSAGE_VERSION) {
    throw new ViewModelRefusal(
      "UIX-VM-VERSION",
      `delta.version must be ${String(VIEW_MESSAGE_VERSION)} (got ${String(value["version"])})`,
    );
  }
  if (!isId(value["day"])) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", "delta.day must be a non-negative integer");
  }
  if (!Array.isArray(value["ops"])) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", "delta.ops must be an array");
  }
  const ops: DeltaOp[] = [];
  for (let i = 0; i < value["ops"].length; i++) {
    ops.push(checkDeltaOp(value["ops"][i], `delta.ops[${String(i)}]`));
  }
  return { version: VIEW_MESSAGE_VERSION, day: value["day"], ops };
}

function checkDeltaOp(value: unknown, where: string): DeltaOp {
  if (!isPlainObject(value)) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}: an op must be a plain object`);
  }
  const kind = value["op"];
  if (typeof value["table"] !== "string" || value["table"].length === 0) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}: op.table must be a non-empty string`);
  }
  if (kind === "init" || kind === "upsert") {
    return { op: kind, table: value["table"], rows: checkRows(value["rows"], `${where}(${kind})`) };
  }
  if (kind === "patch") {
    const raw = value["patches"];
    if (!Array.isArray(raw)) {
      throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}(patch): patches must be an array`);
    }
    const patches: RowPatch[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < raw.length; i++) {
      const patch = raw[i];
      if (!isPlainObject(patch) || !isId(patch["id"]) || !isFields(patch["fields"])) {
        throw new ViewModelRefusal(
          "UIX-VM-SHAPE",
          `${where}(patch)[${String(i)}]: { id, fields } with numeric values required`,
        );
      }
      if (seen.has(patch["id"])) {
        throw new ViewModelRefusal("UIX-VM-DUP-ID", `${where}(patch): duplicate id ${String(patch["id"])}`);
      }
      seen.add(patch["id"]);
      patches.push({ id: patch["id"], fields: patch["fields"] });
    }
    return { op: "patch", table: value["table"], patches };
  }
  if (kind === "remove") {
    const raw = value["ids"];
    if (!Array.isArray(raw)) {
      throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}(remove): ids must be an array`);
    }
    const ids: number[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < raw.length; i++) {
      if (!isId(raw[i])) {
        throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}(remove)[${String(i)}]: a uint32 id required`);
      }
      if (seen.has(raw[i] as number)) {
        throw new ViewModelRefusal("UIX-VM-DUP-ID", `${where}(remove): duplicate id ${String(raw[i])}`);
      }
      seen.add(raw[i] as number);
      ids.push(raw[i] as number);
    }
    return { op: "remove", table: value["table"], ids };
  }
  throw new ViewModelRefusal("UIX-VM-SHAPE", `${where}: op must be one of ${DELTA_OP_KINDS.join("/")}`);
}

// ------------------------------------------------------------- table state

/**
 * Working state of one table: the ascending id array (the deterministic
 * walk order) plus a point-lookup row map (never iterated — LINT-DET-ORDER
 * discipline in the UI state layer).
 */
export interface TableState {
  readonly ids: readonly number[];
  readonly rows: Readonly<Map<number, ViewRow>>;
}

/** Deep-freeze stored view structures — mutation attempts throw (strict mode). */
function deepFreezeTables(tables: Record<string, TableState>): void {
  for (const typeCode of Object.keys(tables)) {
    const table = tables[typeCode];
    if (table === undefined) continue;
    Object.freeze(table.ids);
    Object.freeze(table.rows);
    table.rows.forEach((row) => {
      Object.freeze(row);
      Object.freeze(row.fields);
    });
  }
  Object.freeze(tables);
}

/** Build a TableState from unsorted rows (ids ascending, map point-lookup). */
function tableFromRows(rows: readonly ViewRow[]): TableState {
  const sorted = [...rows].sort((a, b) => a.id - b.id);
  const map = new Map<number, ViewRow>();
  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i] as ViewRow;
    map.set(row.id, { id: row.id, fields: { ...row.fields } });
  }
  return { ids: sorted.map((r) => r.id), rows: map };
}

/** Binary-search insertion index for `id` in the ascending ids array. */
function idInsertIndex(ids: readonly number[], id: number): number {
  let lo = 0;
  let hi = ids.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((ids[mid] as number) < id) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ---------------------------------------------------------- the pure applier

/** A pure tables applier input: the current tables (not mutated) + a payload. */
export type TablesApplierResult = Readonly<Record<string, TableState>>;

/** Build fresh tables from a validated snapshot (full replacement). */
export function tablesFromSnapshot(snapshot: ViewModelSnapshot): TablesApplierResult {
  const tables: Record<string, TableState> = {};
  for (const typeCode of Object.keys(snapshot.tables).sort()) {
    tables[typeCode] = tableFromRows(snapshot.tables[typeCode] as readonly ViewRow[]);
  }
  deepFreezeTables(tables);
  return tables;
}

/**
 * Apply ONE validated delta op to a copy-on-write tables record. Throws a
 * typed refusal (state untouched — the caller discards the copy on throw)
 * when an upsert/patch/remove names an unknown table or row. Deterministic:
 * ids stay ascending; the row map is point-lookup only.
 */
function applyOp(
  tables: Record<string, TableState>,
  op: DeltaOp,
  opIndex: number,
): void {
  const where = `delta.ops[${String(opIndex)}]`;
  if (op.op === "init") {
    tables[op.table] = tableFromRows(op.rows);
    return;
  }
  const table = tables[op.table];
  if (table === undefined) {
    throw new ViewModelRefusal(
      "UIX-VM-TABLE-UNKNOWN",
      `${where}: ${op.op} names table "${op.table}" which no snapshot or init created`,
    );
  }
  const ids = [...table.ids];
  const rows = new Map<number, ViewRow>(table.rows);
  if (op.op === "upsert") {
    for (let i = 0; i < op.rows.length; i++) {
      const row = op.rows[i] as ViewRow;
      const at = idInsertIndex(ids, row.id);
      if (ids[at] === row.id) {
        rows.set(row.id, { id: row.id, fields: { ...row.fields } });
      } else {
        ids.splice(at, 0, row.id);
        rows.set(row.id, { id: row.id, fields: { ...row.fields } });
      }
    }
  } else if (op.op === "patch") {
    for (let i = 0; i < op.patches.length; i++) {
      const patch = op.patches[i] as RowPatch;
      const existing = rows.get(patch.id);
      if (existing === undefined) {
        throw new ViewModelRefusal(
          "UIX-VM-ROW-UNKNOWN",
          `${where}: patch names row ${String(patch.id)} absent from table "${op.table}"`,
        );
      }
      rows.set(patch.id, { id: existing.id, fields: { ...existing.fields, ...patch.fields } });
    }
  } else {
    for (let i = 0; i < op.ids.length; i++) {
      const id = op.ids[i] as number;
      if (!rows.has(id)) {
        throw new ViewModelRefusal(
          "UIX-VM-ROW-UNKNOWN",
          `${where}: remove names row ${String(id)} absent from table "${op.table}"`,
        );
      }
      rows.delete(id);
      ids.splice(idInsertIndex(ids, id), 1);
    }
  }
  tables[op.table] = { ids, rows };
}

/** Apply a validated delta to a tables record, copy-on-write; atomic on refusal. */
export function tablesAfterDelta(
  tables: TablesApplierResult,
  delta: DeltaMessage,
): TablesApplierResult {
  const next: Record<string, TableState> = { ...tables };
  for (let i = 0; i < delta.ops.length; i++) {
    applyOp(next, delta.ops[i] as DeltaOp, i);
  }
  Object.freeze(next);
  return next;
}

// ------------------------------------------------------------- the store

/** The store's public state (read-only view data + sequence bookkeeping). */
export interface ViewModelState {
  /** The view tables (frozen; rows ascending; point-lookup maps). */
  readonly tables: TablesApplierResult;
  /** The day of the last APPLIED message. */
  readonly day: number;
  /** The sequence number of the last APPLIED message (0 = nothing applied). */
  readonly seq: number;
  /** True after a seq gap: the host must resync with a full snapshot. */
  readonly needsResync: boolean;
  /** True until the first snapshot seeds the store. */
  readonly seeded: boolean;
  /** The last refusal (diagnostics only; the state itself never carries it). */
  readonly lastRefusal: { readonly code: ViewModelRefusalCode; readonly message: string } | null;
  /** Apply a sequenced snapshot envelope (full replacement; seq must advance). */
  readonly applySnapshot: (envelope: unknown) => void;
  /** Apply a sequenced delta envelope (must be EXACTLY lastSeq + 1). */
  readonly applyDelta: (envelope: unknown) => void;
  /** Reset to the empty unseeded state (test/teardown path). */
  readonly reset: () => void;
}

/** The vanilla Zustand store handle (React hooks wrap it in WBS-038044). */
export type ViewModelStore = StoreApi<ViewModelState>;

function emptyStateFields(): Pick<ViewModelState, "tables" | "day" | "seq" | "needsResync" | "seeded" | "lastRefusal"> {
  const tables: Record<string, TableState> = {};
  Object.freeze(tables);
  return { tables, day: 0, seq: 0, needsResync: false, seeded: false, lastRefusal: null };
}

function checkSeq(envelope: unknown, kind: "snapshot" | "delta"): number {
  if (!isPlainObject(envelope)) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", `${kind} envelope must be a plain object`);
  }
  if (envelope["kind"] !== kind) {
    throw new ViewModelRefusal("UIX-VM-SHAPE", `envelope.kind must be "${kind}"`);
  }
  const seq = envelope["seq"];
  if (typeof seq !== "number" || !Number.isInteger(seq) || seq <= 0) {
    throw new ViewModelRefusal("UIX-VM-SEQ", `${kind} envelope.seq must be a positive integer`);
  }
  return seq;
}

/**
 * Create the view-model store. One store per Worker session; the host
 * (WBS-038045/038046 wiring) feeds envelopes from the message channel and
 * the React layer subscribes (WBS-038044). Application is ATOMIC: a
 * refused message leaves every state field untouched except `lastRefusal`.
 */
export function createViewModelStore(): ViewModelStore {
  return createStore<ViewModelState>()((set, get) => ({
    ...emptyStateFields(),

    applySnapshot: (envelope) => {
      let seq: number;
      let snapshot: ViewModelSnapshot;
      try {
        seq = checkSeq(envelope, "snapshot");
        snapshot = checkSnapshot((envelope as { snapshot: unknown })["snapshot"]);
      } catch (error) {
        if (error instanceof ViewModelRefusal) {
          set({ lastRefusal: { code: error.code, message: error.message } });
        }
        throw error;
      }
      const state = get();
      if (seq <= state.seq) {
        const refusal = {
          code: "UIX-VM-SEQ-STALE" as const,
          message: `snapshot seq ${String(seq)} replays the consumed seq ${String(state.seq)}`,
        };
        set({ lastRefusal: refusal });
        throw new ViewModelRefusal(refusal.code, refusal.message);
      }
      set({
        tables: tablesFromSnapshot(snapshot),
        day: snapshot.day,
        seq,
        needsResync: false,
        seeded: true,
        lastRefusal: null,
      });
    },

    applyDelta: (envelope) => {
      let seq: number;
      let delta: DeltaMessage;
      try {
        seq = checkSeq(envelope, "delta");
        delta = checkDelta((envelope as { delta: unknown })["delta"]);
      } catch (error) {
        if (error instanceof ViewModelRefusal) {
          set({ lastRefusal: { code: error.code, message: error.message } });
        }
        throw error;
      }
      const state = get();
      if (!state.seeded) {
        const refusal = {
          code: "UIX-VM-NO-SNAPSHOT" as const,
          message: "a delta arrived before any snapshot seeded the store (request a full snapshot)",
        };
        set({ lastRefusal: refusal });
        throw new ViewModelRefusal(refusal.code, refusal.message);
      }
      if (seq <= state.seq) {
        const refusal = {
          code: "UIX-VM-SEQ-STALE" as const,
          message: `delta seq ${String(seq)} replays the consumed seq ${String(state.seq)}`,
        };
        set({ lastRefusal: refusal });
        throw new ViewModelRefusal(refusal.code, refusal.message);
      }
      if (seq > state.seq + 1) {
        const refusal = {
          code: "UIX-VM-SEQ-GAP" as const,
          message: `delta seq ${String(seq)} jumps over seq ${String(state.seq + 1)} — resync required`,
        };
        set({ lastRefusal: refusal, needsResync: true });
        throw new ViewModelRefusal(refusal.code, refusal.message);
      }
      // atomic: validate + apply to a copy; a throw below discards everything
      const tables = tablesAfterDelta(state.tables, delta);
      set({ tables, day: delta.day, seq, lastRefusal: null });
    },

    reset: () => set({ ...emptyStateFields() }),
  }));
}
