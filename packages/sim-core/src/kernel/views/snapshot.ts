/**
 * packages/sim-core/src/kernel/views/snapshot.ts — the read-only
 * view-model snapshot builder and delta encoder (WBS-002030, KRN#views,
 * AUTO-048, ASM-KRN-07, RISK-055).
 *
 * UI rule (FND#truth-vs-ui): panels and charts read ONLY published
 * read-only views — no direct sim-core imports, zero write paths. A
 * snapshot message carries an INTEGER `version` field (int32 view-schema
 * version); forward incompatibility is detected by comparing versions
 * (aligned with AUTO-056). The delta message has EXACTLY 4 operation
 * types (ASM-KRN-07):
 *
 *   init    full replacement of one view table (carries a snapshot)
 *   upsert  add / replace rows
 *   patch   update specific fields of existing rows
 *   remove  remove rows from the view
 *
 * Snapshot shape:
 *   { version, day, tables: { [typeCode]: ViewRow[] } }
 *   ViewRow = { id, fields: { [fieldName]: number } }
 * Rows are in ASCENDING stable-id order (the deterministic iteration
 * order); tables are keyed by store typeCode in the caller's register
 * order (the kernel orchestrator keeps the register stable).
 *
 * Mutation of returned objects is BLOCKED: snapshots and deltas are
 * deep-frozen — every mutation attempt throws (strict-mode TypeError).
 *
 * Determinism: same stores + same day → byte-identical canonical JSON
 * (fixed key order, ascending ids); no clocks, no randomness, no
 * unordered-container iteration (table walks run over sorted keys).
 */

import { CorruptInputError } from "../errors/taxonomy.ts";
import type { EntityStore } from "../registry.ts";
import type { SoaColumn } from "../soa.ts";

/** The view-schema version (int32, positive — AUTO-056 comparison point). */
export const VIEW_SCHEMA_VERSION = 1;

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

/** A delta operation — exactly one of the 4 ASM-KRN-07 kinds. */
export type DeltaOp =
  | { readonly op: "init"; readonly table: string; readonly rows: readonly ViewRow[] }
  | { readonly op: "upsert"; readonly table: string; readonly rows: readonly ViewRow[] }
  | { readonly op: "patch"; readonly table: string; readonly patches: readonly RowPatch[] }
  | { readonly op: "remove"; readonly table: string; readonly ids: readonly number[] };

/** The delta message (Worker → UI, AUTO-048). */
export interface DeltaMessage {
  readonly version: number;
  readonly day: number;
  readonly ops: readonly DeltaOp[];
}

/**
 * Working state of one table while a delta is applied: sorted id array
 * (the deterministic walk order) + a point-lookup row map (never
 * iterated — LINT-DET-ORDER).
 */
interface TableState {
  ids: number[];
  rows: Map<number, ViewRow>;
}

/** The snapshot message (Worker → UI, AUTO-048). */
export interface ViewModelSnapshot {
  readonly version: number;
  readonly day: number;
  readonly tables: Readonly<Record<string, readonly ViewRow[]>>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Deep-freeze a returned view object: every mutation attempt throws. */
function deepFreeze<T>(value: T): T {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      deepFreeze(value[i]);
    }
    return Object.freeze(value);
  }
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    return Object.freeze(value);
  }
  return value;
}

/**
 * Build the immutable view-model snapshot of the authoritative stores.
 * Rows are ascending by stable id; tables follow the given register
 * order. The result (and everything inside it) is frozen.
 */
export function buildSnapshot(stores: readonly EntityStore[], day: number): ViewModelSnapshot {
  if (!Array.isArray(stores)) {
    throw new CorruptInputError("E-VIEW-STORES", `stores must be an array of EntityStore, got ${typeof stores}`);
  }
  if (!Number.isInteger(day) || day < 0) {
    throw new CorruptInputError("E-VIEW-DAY", `day must be a non-negative integer, got ${String(day)}`);
  }
  const tables: Record<string, readonly ViewRow[]> = {};
  for (let i = 0; i < stores.length; i++) {
    const store = stores[i];
    if (store === null || typeof store !== "object") {
      throw new CorruptInputError("E-VIEW-STORES", `stores[${i}] must be an EntityStore`);
    }
    tables[store.store.typeCode] = snapshotTable(store);
  }
  return deepFreeze({ version: VIEW_SCHEMA_VERSION, day, tables }) as ViewModelSnapshot;
}

/** Rows of one store in ascending-id order (frozen). */
function snapshotTable(store: EntityStore): readonly ViewRow[] {
  const ids = store.liveIds(); // ascending — the deterministic order
  const columnNames = store.store.columnNames;
  const columns = columnNames.map((name: string) => store.store.column(name));
  const rows: ViewRow[] = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as number;
    const dense = store.lookup(id);
    if (dense === undefined) continue;
    const fields: Record<string, number> = {};
    for (let c = 0; c < columns.length; c++) {
      const name = columnNames[c] as string;
      if (name === "id") continue;
      const col = columns[c] as SoaColumn;
      fields[name] = col[dense] as number;
    }
    rows.push(deepFreeze({ id, fields: deepFreeze(fields) }) as ViewRow);
  }
  return Object.freeze(rows);
}

/** Value equality with NaN-equals-NaN (Object.is semantics). */
function sameNumber(a: number, b: number): boolean {
  return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

/** Insert `value` into a sorted number array if absent (binary search). */
function insertSortedId(list: number[], value: number): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((list[mid] as number) < value) lo = mid + 1;
    else hi = mid;
  }
  if (lo < list.length && (list[lo] as number) === value) return;
  list.splice(lo, 0, value);
}

/** Field-level diff of two rows → the changed fields (null when equal). */
function rowDiff(prev: ViewRow, curr: ViewRow): Record<string, number> | null {
  const changed: Record<string, number> = {};
  let any = false;
  const keys = Object.keys(curr.fields);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as string;
    const before = prev.fields[key];
    const after = (curr.fields as Record<string, number>)[key] as number;
    if (before === undefined || !sameNumber(before, after)) {
      changed[key] = after;
      any = true;
    }
  }
  return any ? changed : null;
}

/**
 * Encode the delta from `prev` to `curr` — EXACTLY the 4 ASM-KRN-07
 * operation kinds:
 *   - a table present only in curr → init (carries the full table);
 *   - a table present only in prev → remove (all its row ids);
 *   - added rows → upsert; removed rows → remove; changed rows → patch
 *     with ONLY the changed fields.
 * Table ops are emitted in ascending table-key order (deterministic);
 * rows/ids/patches stay in ascending-id order. The result is deep-frozen.
 */
export function encodeDelta(prev: ViewModelSnapshot, curr: ViewModelSnapshot): DeltaMessage {
  if (!isPlainObject(prev) || !isPlainObject(curr)) {
    throw new CorruptInputError("E-VIEW-SNAPSHOT", "encodeDelta needs two snapshot objects");
  }
  if (prev.version !== curr.version) {
    throw new CorruptInputError(
      "E-VIEW-VERSION",
      `cannot encode a delta across view-schema versions (prev ${String(prev.version)} vs curr ${String(curr.version)}) — send a full snapshot instead (AUTO-056)`,
    );
  }
  // union of table keys, deduped via membership set, walked as a sorted
  // LIST (never unordered-container iteration — LINT-DET-ORDER)
  const seenTables = new Set<string>();
  const tableKeys: string[] = [];
  for (const key of Object.keys(prev.tables)) {
    if (!seenTables.has(key)) {
      seenTables.add(key);
      tableKeys.push(key);
    }
  }
  for (const key of Object.keys(curr.tables)) {
    if (!seenTables.has(key)) {
      seenTables.add(key);
      tableKeys.push(key);
    }
  }
  tableKeys.sort();
  const ops: DeltaOp[] = [];
  for (const table of tableKeys) {
    const before = prev.tables[table];
    const after = curr.tables[table];
    if (before === undefined && after === undefined) continue;
    if (before === undefined) {
      ops.push({ op: "init", table, rows: after as readonly ViewRow[] });
      continue;
    }
    if (after === undefined) {
      ops.push({ op: "remove", table, ids: before.map((r: ViewRow) => r.id) });
      continue;
    }
    // merge-walk both ascending-id row lists
    const upserts: ViewRow[] = [];
    const patches: RowPatch[] = [];
    const removes: number[] = [];
    let i = 0;
    let j = 0;
    while (i < before.length && j < after.length) {
      const b = before[i] as ViewRow;
      const a = after[j] as ViewRow;
      if (b.id < a.id) {
        removes.push(b.id);
        i += 1;
      } else if (b.id > a.id) {
        upserts.push(a);
        j += 1;
      } else {
        const diff = rowDiff(b, a);
        if (diff !== null) {
          patches.push({ id: a.id, fields: diff });
        }
        i += 1;
        j += 1;
      }
    }
    while (i < before.length) {
      removes.push((before[i] as ViewRow).id);
      i += 1;
    }
    while (j < after.length) {
      upserts.push(after[j] as ViewRow);
      j += 1;
    }
    if (upserts.length > 0) ops.push({ op: "upsert", table, rows: upserts });
    if (patches.length > 0) ops.push({ op: "patch", table, patches });
    if (removes.length > 0) ops.push({ op: "remove", table, ids: removes });
  }
  return deepFreeze({ version: curr.version, day: curr.day, ops }) as DeltaMessage;
}

/**
 * Apply a delta to a snapshot — the UI-side reconstruction (and the
 * round-trip proof of the encoder). The delta's version MUST equal the
 * snapshot's version (forward incompatibility detection, AUTO-056).
 * Returns a NEW deep-frozen snapshot; inputs are never mutated.
 */
export function applyDelta(prev: ViewModelSnapshot, delta: DeltaMessage): ViewModelSnapshot {
  if (!isPlainObject(prev) || !isPlainObject(delta)) {
    throw new CorruptInputError("E-VIEW-INPUT", "applyDelta needs a snapshot and a delta object");
  }
  if (prev.version !== delta.version) {
    throw new CorruptInputError(
      "E-VIEW-VERSION",
      `delta version ${String(delta.version)} does not match snapshot version ${String(prev.version)} — a full snapshot is required (AUTO-056)`,
    );
  }
  if (!Array.isArray(delta.ops)) {
    throw new CorruptInputError("E-VIEW-OPS", "delta.ops must be an array");
  }
  const tables: Record<string, TableState> = {};
  for (const key of Object.keys(prev.tables)) {
    const rows = (prev.tables as Record<string, readonly ViewRow[]>)[key] as readonly ViewRow[];
    const state: TableState = { ids: [], rows: new Map<number, ViewRow>() };
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as ViewRow;
      state.ids.push(row.id); // prev rows are ascending-id already
      state.rows.set(row.id, row);
    }
    tables[key] = state;
  }
  for (let i = 0; i < delta.ops.length; i++) {
    const op: unknown = delta.ops[i];
    if (!isPlainObject(op)) {
      throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}] must be an operation object`);
    }
    const kind = (op as { op: unknown }).op;
    if (typeof kind !== "string" || !(DELTA_OP_KINDS as readonly string[]).includes(kind)) {
      throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}].op must be one of ${DELTA_OP_KINDS.join(" | ")} (exactly 4 kinds, ASM-KRN-07), got ${JSON.stringify(kind)}`);
    }
    const table = (op as { table: unknown }).table;
    if (typeof table !== "string" || table.length === 0) {
      throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}].table must be a non-empty string`);
    }
    if (kind === "init" || kind === "upsert") {
      const rows = (op as { rows?: unknown }).rows;
      if (!Array.isArray(rows)) {
        throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}] (${kind}) needs a rows array`);
      }
      const state: TableState = { ids: [], rows: new Map<number, ViewRow>() };
      if (kind === "upsert" && prev.tables[table] !== undefined) {
        // copy the existing rows from the prev TABLE ARRAY (ascending-id
        // walk — never unordered-container iteration)
        const existing = (prev.tables as Record<string, readonly ViewRow[]>)[table] as readonly ViewRow[];
        for (let r = 0; r < existing.length; r++) {
          const row = existing[r] as ViewRow;
          state.ids.push(row.id);
          state.rows.set(row.id, row);
        }
      }
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] as ViewRow;
        if (!isPlainObject(row) || typeof row.id !== "number" || !isPlainObject(row.fields)) {
          throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}].rows[${r}] must be { id, fields }`);
        }
        if (!state.rows.has(row.id)) {
          insertSortedId(state.ids, row.id);
        }
        state.rows.set(row.id, row);
      }
      tables[table] = state;
      continue;
    }
    const map = tables[table];
    if (map === undefined) {
      throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}] (${kind}) targets unknown table "${table}"`);
    }
    if (kind === "patch") {
      const patches = (op as { patches?: unknown }).patches;
      if (!Array.isArray(patches)) {
        throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}] (patch) needs a patches array`);
      }
      for (let p = 0; p < patches.length; p++) {
        const patch = patches[p] as RowPatch;
        const row = map.rows.get(patch.id);
        if (row === undefined) {
          throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}].patches[${p}] targets unknown row id ${String(patch.id)} in table "${table}"`);
        }
        const fields: Record<string, number> = { ...(row.fields as Record<string, number>) };
        for (const key of Object.keys(patch.fields)) {
          fields[key] = (patch.fields as Record<string, number>)[key] as number;
        }
        map.rows.set(row.id, deepFreeze({ id: row.id, fields: deepFreeze(fields) }) as ViewRow);
      }
      continue;
    }
    // remove
    const ids = (op as { ids?: unknown }).ids;
    if (!Array.isArray(ids)) {
      throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}] (remove) needs an ids array`);
    }
    for (let r = 0; r < ids.length; r++) {
      const id = ids[r] as number;
      if (!map.rows.delete(id)) {
        throw new CorruptInputError("E-VIEW-OP", `delta.ops[${i}].ids[${r}] removes unknown row id ${String(id)} in table "${table}"`);
      }
      const pos = map.ids.indexOf(id);
      if (pos >= 0) {
        map.ids.splice(pos, 1);
      }
    }
  }
  // materialise: rows ascending by id, tables in prev order then new
  // tables in first-touch order
  const outTables: Record<string, readonly ViewRow[]> = {};
  const orderedKeys = [
    ...Object.keys(prev.tables).filter((k: string) => tables[k] !== undefined),
    ...Object.keys(tables).filter((k: string) => prev.tables[k] === undefined),
  ];
  for (const key of orderedKeys) {
    const state = tables[key] as TableState;
    const rows: ViewRow[] = [];
    for (let i = 0; i < state.ids.length; i++) {
      rows.push(state.rows.get(state.ids[i] as number) as ViewRow);
    }
    outTables[key] = Object.freeze(rows);
  }
  return deepFreeze({ version: delta.version, day: delta.day, tables: outTables }) as ViewModelSnapshot;
}

/**
 * Canonical fixed-key-order JSON of a snapshot — byte-identical across
 * runs and machines for the same view content (table keys sorted, rows
 * ascending by id, field keys in insertion order which equals the store
 * column order).
 */
export function canonicalSnapshotJson(snapshot: ViewModelSnapshot): string {
  const tableKeys = Object.keys(snapshot.tables).sort();
  const parts: string[] = [];
  for (const table of tableKeys) {
    const rows = (snapshot.tables as Record<string, readonly ViewRow[]>)[table] as readonly ViewRow[];
    const rowParts: string[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as ViewRow;
      const fieldParts: string[] = [];
      for (const key of Object.keys(row.fields)) {
        const value = (row.fields as Record<string, number>)[key] as number;
        fieldParts.push(`"${key}":${JSON.stringify(value)}`);
      }
      rowParts.push(`{"id":${row.id},"fields":{${fieldParts.join(",")}}}`);
    }
    parts.push(`"${table}":[${rowParts.join(",")}]`);
  }
  return `{"version":${snapshot.version},"day":${snapshot.day},"tables":{${parts.join(",")}}}`;
}

/**
 * Canonical fixed-key-order JSON of a delta message — the payload-size
 * metric (UTF-8 byte length) and the determinism proof use this.
 */
export function canonicalDeltaJson(delta: DeltaMessage): string {
  const parts: string[] = [];
  for (let i = 0; i < delta.ops.length; i++) {
    const op = delta.ops[i] as DeltaOp;
    if (op.op === "init" || op.op === "upsert") {
      const rowParts: string[] = [];
      for (const row of op.rows) {
        const fieldParts: string[] = [];
        for (const key of Object.keys(row.fields)) {
          fieldParts.push(`"${key}":${JSON.stringify((row.fields as Record<string, number>)[key])}`);
        }
        rowParts.push(`{"id":${row.id},"fields":{${fieldParts.join(",")}}}`);
      }
      parts.push(`{"op":"${op.op}","table":"${op.table}","rows":[${rowParts.join(",")}]}`);
    } else if (op.op === "patch") {
      const patchParts: string[] = [];
      for (const patch of op.patches) {
        const fieldParts: string[] = [];
        for (const key of Object.keys(patch.fields)) {
          fieldParts.push(`"${key}":${JSON.stringify((patch.fields as Record<string, number>)[key])}`);
        }
        patchParts.push(`{"id":${patch.id},"fields":{${fieldParts.join(",")}}}`);
      }
      parts.push(`{"op":"patch","table":"${op.table}","patches":[${patchParts.join(",")}]}`);
    } else {
      parts.push(`{"op":"remove","table":"${op.table}","ids":[${op.ids.join(",")}]}`);
    }
  }
  return `{"version":${delta.version},"day":${delta.day},"ops":[${parts.join(",")}]}`;
}

/** UTF-8 byte length of the canonical delta JSON — the payload metric. */
export function deltaPayloadBytes(delta: DeltaMessage): number {
  const text = canonicalDeltaJson(delta);
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const lo = text.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        bytes += 4; // surrogate pair — one 4-byte UTF-8 sequence
        i += 1;
        continue;
      }
    }
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
  }
  return bytes;
}
