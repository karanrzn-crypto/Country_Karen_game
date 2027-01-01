/**
 * packages/ui/tests/view-model.test.ts — TC-0453: the Zustand view-model
 * stores fed by read-only snapshots and deltas (WBS-038043, UIX#Data-flow,
 * AUTO-048/AUTO-055, ASM-KRN-07).
 *
 * THE ACCEPTANCE (the task's own words):
 *   1. "Snapshot plus 1000 random deltas reproduce the reference state
 *      with 0 differences in 100 seeded runs" — the property core: a
 *      seeded generator builds a snapshot + 1000 random deltas; an
 *      INDEPENDENT reference reducer (a deliberately different
 *      implementation: plain object-of-objects, no sorted ids, no
 *      copy-on-write) maintains the truth; the store's tables are
 *      compared to it after EVERY delta (field-by-field, 0 differences).
 *   2. "An out-of-order delta is rejected in 100% of cases" — replays
 *      (seq <= lastSeq) and gaps (seq > lastSeq + 1) both refuse, across
 *      seeded shuffles and targeted sequences.
 *
 * Plus the contract locks: the version handshake, the atomicity of a
 * refused message (state byte-identical), the input non-mutation (the
 * frozen-message rule), the needs-resync flag on a gap, the
 * no-delta-before-snapshot rule, and the typed refusal codes by name.
 */
import { describe, expect, it } from "vitest";
import {
  VIEW_MESSAGE_VERSION,
  ViewModelRefusal,
  createViewModelStore,
  type DeltaEnvelope,
  type DeltaMessage,
  type DeltaOp,
  type SnapshotEnvelope,
  type ViewRow,
  type ViewModelSnapshot,
} from "../src/state/viewModel.ts";
import { createSeededPrng, deriveSeed, logSeed } from "@farmandeh/test-utils";

const DEFAULT_SEED_BASE = 20260102;
const SUITE_SEED = deriveSeed(DEFAULT_SEED_BASE, "TC-0453-view-model");
logSeed("TC-0453", SUITE_SEED);

// ------------------------------------------------------------ test helpers

function row(id: number, fields: Record<string, number>): ViewRow {
  return { id, fields };
}

function snapshotMsg(seq: number, tables: Record<string, ViewRow[]>, day = 0): SnapshotEnvelope {
  const snapshot: ViewModelSnapshot = { version: VIEW_MESSAGE_VERSION, day, tables };
  return { kind: "snapshot", seq, snapshot };
}

function deltaMsg(seq: number, ops: DeltaOp[], day = 0): DeltaEnvelope {
  const delta: DeltaMessage = { version: VIEW_MESSAGE_VERSION, day, ops };
  return { kind: "delta", seq, delta };
}

/** Deep-freeze a message so ANY mutation attempt by the store throws. */
function deepFreeze<T>(value: T): T {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) deepFreeze(value[i]);
    return Object.freeze(value);
  }
  if (typeof value === "object" && value !== null) {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    return Object.freeze(value);
  }
  return value;
}

// ------------------------------------------- the INDEPENDENT reference reducer

/**
 * The reference truth: a deliberately different implementation (plain
 * object-of-objects rows, no sorted id arrays, no copy-on-write, no
 * freezing) that applies the same ASM-KRN-07 semantics. If the store and
 * this ever disagree, one of them is wrong — the property test finds it.
 */
interface RefTable {
  [id: number]: Record<string, number>;
}
interface RefState {
  tables: Record<string, RefTable>;
}

function refApplySnapshot(state: RefState, snapshot: ViewModelSnapshot): void {
  state.tables = {};
  for (const typeCode of Object.keys(snapshot.tables)) {
    const table: RefTable = {};
    for (const row of snapshot.tables[typeCode] ?? []) table[row.id] = { ...row.fields };
    state.tables[typeCode] = table;
  }
}

function refApplyDelta(state: RefState, delta: DeltaMessage): void {
  for (const op of delta.ops) {
    if (op.op === "init") {
      const table: RefTable = {};
      for (const row of op.rows) table[row.id] = { ...row.fields };
      state.tables[op.table] = table;
    } else if (op.op === "upsert") {
      const table = state.tables[op.table] ?? (state.tables[op.table] = {});
      for (const row of op.rows) table[row.id] = { ...row.fields };
    } else if (op.op === "patch") {
      const table = state.tables[op.table];
      if (table === undefined) throw new Error(`reference: patch on unknown table ${op.table}`);
      for (const patch of op.patches) {
        const existing = table[patch.id];
        if (existing === undefined) throw new Error(`reference: patch on unknown row ${patch.id}`);
        table[patch.id] = { ...existing, ...patch.fields };
      }
    } else {
      const table = state.tables[op.table];
      if (table === undefined) throw new Error(`reference: remove on unknown table ${op.table}`);
      for (const id of op.ids) {
        if (table[id] === undefined) throw new Error(`reference: remove on unknown row ${id}`);
        delete table[id];
      }
    }
  }
}

/** Field-by-field comparison of the store's tables against the reference. */
function diffStoreVsReference(
  storeTables: Readonly<Record<string, { ids: readonly number[]; rows: Readonly<Map<number, ViewRow>> }>>,
  reference: RefState,
): string[] {
  const differences: string[] = [];
  const storeTableNames = Object.keys(storeTables).sort();
  const refTableNames = Object.keys(reference.tables).sort();
  if (storeTableNames.join(",") !== refTableNames.join(",")) {
    differences.push(`table sets differ: store=[${storeTableNames.join(",")}] reference=[${refTableNames.join(",")}]`);
    return differences;
  }
  for (const typeCode of refTableNames) {
    const storeTable = storeTables[typeCode];
    const refTable = reference.tables[typeCode];
    if (storeTable === undefined || refTable === undefined) continue;
    const storeIds = [...storeTable.ids].sort((a, b) => a - b);
    const refIds = Object.keys(refTable)
      .map((k) => Number(k))
      .sort((a, b) => a - b);
    if (storeIds.join(",") !== refIds.join(",")) {
      differences.push(`table ${typeCode}: id sets differ (store=[${storeIds.join(",")}] ref=[${refIds.join(",")}])`);
      continue;
    }
    // ids ascending invariant
    for (let i = 1; i < storeTable.ids.length; i++) {
      if ((storeTable.ids[i - 1] as number) >= (storeTable.ids[i] as number)) {
        differences.push(`table ${typeCode}: ids not strictly ascending at ${String(i)}`);
      }
    }
    for (const id of refIds) {
      const storeRow = storeTable.rows.get(id);
      const refRow = refTable[id];
      if (storeRow === undefined || refRow === undefined) continue;
      const storeFieldNames = Object.keys(storeRow.fields).sort();
      const refFieldNames = Object.keys(refRow).sort();
      if (storeFieldNames.join(",") !== refFieldNames.join(",")) {
        differences.push(`table ${typeCode} row ${String(id)}: field sets differ`);
        continue;
      }
      for (const field of refFieldNames) {
        const a = storeRow.fields[field];
        const b = refRow[field];
        if (!(a === b || (Number.isNaN(a as number) && Number.isNaN(b as number)))) {
          differences.push(`table ${typeCode} row ${String(id)} field ${field}: ${String(a)} !== ${String(b)}`);
        }
      }
    }
  }
  return differences;
}

// --------------------------------------------------- the seeded delta stream

const FIELD_NAMES = ["alpha", "beta", "gamma", "delta"] as const;
const TABLE_NAMES = ["country", "province", "market"] as const;

/** Generate one seeded run's snapshot + the 1000 random deltas. */
function generateRun(seed: number): { snapshot: SnapshotEnvelope; deltas: DeltaEnvelope[] } {
  const rng = createSeededPrng(seed);
  const tableCount = 1 + rng.int(3);
  const tables: Record<string, ViewRow[]> = {};
  const liveTables: Record<string, RefTable> = {};
  for (let t = 0; t < tableCount; t++) {
    const typeCode = TABLE_NAMES[t] as string;
    const rows: ViewRow[] = [];
    const rowCount = rng.int(40);
    for (let r = 0; r < rowCount; r++) {
      const fields: Record<string, number> = {};
      for (let f = 0; f < FIELD_NAMES.length; f++) {
        fields[FIELD_NAMES[f] as string] = Math.round(rng.next() * 10000) / 100;
      }
      rows.push(row(r * 3 + t * 100 + 1, fields));
    }
    tables[typeCode] = rows;
    liveTables[typeCode] = {};
    for (const r of rows) liveTables[typeCode]![r.id] = { ...r.fields };
  }
  const snapshot = snapshotMsg(1, tables, 0);

  const deltas: DeltaEnvelope[] = [];
  let day = 0;
  const reference: RefState = { tables: liveTables };
  for (let i = 0; i < 1000; i++) {
    const ops: DeltaOp[] = [];
    const opCount = 1 + rng.int(6);
    for (let o = 0; o < opCount; o++) {
      const op = generateOp(rng, liveTables);
      // apply IMMEDIATELY so the next op of the SAME delta sees the
      // updated state (the kernel encoder only ever emits valid sequences)
      refApplyDelta(reference, { version: VIEW_MESSAGE_VERSION, day, ops: [op] });
      ops.push(op);
    }
    day += rng.int(3);
    deltas.push(deltaMsg(i + 2, ops, day));
  }
  return { snapshot, deltas };
}

/** Build one random op against the CURRENT live-table state (applied immediately). */
function generateOp(rng: ReturnType<typeof createSeededPrng>, liveTables: Record<string, RefTable>): DeltaOp {
  const tableNames = Object.keys(liveTables);
  const typeCode = tableNames[rng.int(tableNames.length)] as string;
  const table = liveTables[typeCode]!;
  const ids = Object.keys(table).map(Number);
  const kind = rng.next();
  if (kind < 0.1 || ids.length === 0) {
    // init — full table replacement
    const rows: ViewRow[] = [];
    const rowCount = rng.int(40);
    const fresh: RefTable = {};
    for (let r = 0; r < rowCount; r++) {
      const fields: Record<string, number> = {};
      for (let f = 0; f < FIELD_NAMES.length; f++) {
        fields[FIELD_NAMES[f] as string] = Math.round(rng.next() * 10000) / 100;
      }
      const id = r * 3 + 1 + rng.int(2);
      if (fresh[id] !== undefined) continue;
      rows.push(row(id, fields));
      fresh[id] = { ...fields };
    }
    liveTables[typeCode] = fresh;
    return { op: "init", table: typeCode, rows };
  }
  if (kind < 0.5) {
    // upsert — a mix of new and existing ids
    const rows: ViewRow[] = [];
    const n = 1 + rng.int(8);
    for (let r = 0; r < n; r++) {
      const fields: Record<string, number> = {};
      for (let f = 0; f < FIELD_NAMES.length; f++) {
        fields[FIELD_NAMES[f] as string] = Math.round(rng.next() * 10000) / 100;
      }
      const reuseExisting = rng.next() < 0.5 && ids.length > 0;
      const id = reuseExisting ? ids[rng.int(ids.length)]! : rng.int(100000);
      if (rows.some((x) => x.id === id)) continue;
      rows.push(row(id, fields));
    }
    return { op: "upsert", table: typeCode, rows };
  }
  if (kind < 0.8) {
    // patch — existing rows only, 1-3 changed fields
    const patches: Array<{ id: number; fields: Record<string, number> }> = [];
    const n = 1 + rng.int(Math.min(8, ids.length));
    for (let r = 0; r < n; r++) {
      const id = ids[rng.int(ids.length)]!;
      if (patches.some((p) => p.id === id)) continue;
      const fields: Record<string, number> = {};
      const fieldCount = 1 + rng.int(FIELD_NAMES.length);
      for (let f = 0; f < fieldCount; f++) {
        fields[FIELD_NAMES[f] as string] = Math.round(rng.next() * 10000) / 100;
      }
      patches.push({ id, fields });
    }
    return { op: "patch", table: typeCode, patches };
  }
  // remove — existing rows only
  const idsToRemove: number[] = [];
  const n = rng.int(Math.min(5, ids.length));
  for (let r = 0; r < n; r++) {
    const id = ids[rng.int(ids.length)]!;
    if (idsToRemove.includes(id)) continue;
    idsToRemove.push(id);
  }
  return { op: "remove", table: typeCode, ids: idsToRemove };
}

// ---------------------------------------------------------------- the suite

describe("TC-0453 the Zustand view-model stores (WBS-038043)", () => {
  it("case 1 — the acceptance property: snapshot + 1000 random deltas reproduce the reference state with 0 differences in 100 seeded runs", () => {
    let totalDeltas = 0;
    for (let run = 0; run < 100; run++) {
      const seed = deriveSeed(SUITE_SEED, `run-${String(run)}`);
      const { snapshot, deltas } = generateRun(seed);
      const store = createViewModelStore();
      const reference: RefState = { tables: {} };
      store.getState().applySnapshot(deepFreeze(snapshot));
      refApplySnapshot(reference, snapshot.snapshot);
      for (const delta of deltas) {
        store.getState().applyDelta(deepFreeze(delta));
        refApplyDelta(reference, delta.delta);
        totalDeltas++;
        const differences = diffStoreVsReference(store.getState().tables, reference);
        if (differences.length > 0) {
          // fail with the full context: run, delta seq, first differences
          throw new Error(
            `run ${String(run)} delta seq ${String(delta.seq)}: ${String(differences.length)} difference(s): ${differences.slice(0, 5).join(" | ")}`,
          );
        }
      }
      expect(store.getState().seeded).toBe(true);
      expect(store.getState().seq).toBe(1001);
    }
    expect(totalDeltas).toBe(100_000);
  }, 60_000);

  it("case 2 — an out-of-order delta is rejected in 100% of cases: replays and gaps across seeded shuffles", () => {
    let rejections = 0;
    for (let trial = 0; trial < 100; trial++) {
      const rng = createSeededPrng(deriveSeed(SUITE_SEED, `ooo-${String(trial)}`));
      const store = createViewModelStore();
      const tables = { country: [row(1, { alpha: 1 }), row(2, { alpha: 2 })] };
      store.getState().applySnapshot(snapshotMsg(1, tables));
      const deltas = [
        deltaMsg(2, [{ op: "patch", table: "country", patches: [{ id: 1, fields: { alpha: 10 } }] }]),
        deltaMsg(3, [{ op: "patch", table: "country", patches: [{ id: 1, fields: { alpha: 20 } }] }]),
        deltaMsg(4, [{ op: "patch", table: "country", patches: [{ id: 1, fields: { alpha: 30 } }] }]),
        deltaMsg(5, [{ op: "patch", table: "country", patches: [{ id: 1, fields: { alpha: 40 } }] }]),
      ];
      // apply a prefix, then throw a shuffled remainder at the store
      const prefix = 1 + rng.int(3);
      for (let i = 0; i < prefix; i++) store.getState().applyDelta(deltas[i] as DeltaEnvelope);
      const shuffled = rng.shuffle(deltas.slice(prefix));
      for (const delta of shuffled) {
        const currentSeq = store.getState().seq;
        const stale = delta.seq <= currentSeq;
        const gap = delta.seq > currentSeq + 1;
        if (stale || gap) {
          rejections++;
          expect(() => store.getState().applyDelta(deepFreeze(delta))).toThrow(ViewModelRefusal);
          const refusal = store.getState().lastRefusal;
          expect(refusal).not.toBeNull();
          if (stale) expect(refusal?.code).toBe("UIX-VM-SEQ-STALE");
          else expect(refusal?.code).toBe("UIX-VM-SEQ-GAP");
        } else {
          store.getState().applyDelta(deepFreeze(delta));
        }
      }
      expect(store.getState().seeded).toBe(true);
    }
    // the shuffles actually exercised the rejection path
    expect(rejections).toBeGreaterThan(0);
  });

  it("case 3 — a gap flags needsResync and a fresh snapshot clears it (the resync rule)", () => {
    const store = createViewModelStore();
    store.getState().applySnapshot(snapshotMsg(1, { country: [row(1, { alpha: 1 })] }));
    expect(() =>
      store.getState().applyDelta(deltaMsg(3, [{ op: "patch", table: "country", patches: [{ id: 1, fields: { alpha: 2 } }] }])),
    ).toThrow(ViewModelRefusal);
    expect(store.getState().needsResync).toBe(true);
    expect(store.getState().lastRefusal?.code).toBe("UIX-VM-SEQ-GAP");
    // the resync snapshot (any advancing seq) restores consistency
    store.getState().applySnapshot(snapshotMsg(7, { country: [row(1, { alpha: 5 })] }));
    expect(store.getState().needsResync).toBe(false);
    expect(store.getState().tables["country"]?.rows.get(1)?.fields["alpha"]).toBe(5);
    expect(store.getState().seq).toBe(7);
  });

  it("case 4 — a delta before any snapshot is the typed UIX-VM-NO-SNAPSHOT refusal", () => {
    const store = createViewModelStore();
    expect(() =>
      store.getState().applyDelta(deltaMsg(1, [{ op: "init", table: "country", rows: [row(1, { alpha: 1 })] }])),
    ).toThrow(ViewModelRefusal);
    expect(store.getState().lastRefusal?.code).toBe("UIX-VM-NO-SNAPSHOT");
    expect(store.getState().seeded).toBe(false);
  });

  it("case 5 — the version handshake: a foreign view-schema version is refused on both message kinds", () => {
    const store = createViewModelStore();
    const badSnapshot = deepFreeze({
      kind: "snapshot",
      seq: 1,
      snapshot: { version: 2, day: 0, tables: {} },
    });
    expect(() => store.getState().applySnapshot(badSnapshot)).toThrow(ViewModelRefusal);
    expect(store.getState().lastRefusal?.code).toBe("UIX-VM-VERSION");
    store.getState().applySnapshot(snapshotMsg(1, { country: [row(1, { alpha: 1 })] }));
    const badDelta = deepFreeze({
      kind: "delta",
      seq: 2,
      delta: { version: 7, day: 1, ops: [] },
    });
    expect(() => store.getState().applyDelta(badDelta)).toThrow(ViewModelRefusal);
    expect(store.getState().lastRefusal?.code).toBe("UIX-VM-VERSION");
  });

  it("case 6 — a refused message is atomic: the tables, day and seq stay byte-identical", () => {
    const store = createViewModelStore();
    store.getState().applySnapshot(snapshotMsg(1, { country: [row(1, { alpha: 1 })] }));
    const before = JSON.stringify({
      tables: Object.fromEntries(
        Object.entries(store.getState().tables).map(([k, t]) => [
          k,
          { ids: t.ids, rows: [...t.rows.entries()] },
        ]),
      ),
      day: store.getState().day,
      seq: store.getState().seq,
    });
    // three refusal flavours, each must leave everything untouched
    const refusals: Array<() => void> = [
      () => store.getState().applyDelta(deltaMsg(1, [])), // replay
      () => store.getState().applyDelta(deltaMsg(9, [])), // gap
      () =>
        store.getState().applyDelta(
          deltaMsg(2, [{ op: "patch", table: "country", patches: [{ id: 42, fields: { alpha: 0 } }] }]), // unknown row
        ),
      () =>
        store.getState().applyDelta(deltaMsg(2, [{ op: "remove", table: "ghost", ids: [1] }])), // unknown table
    ];
    for (const attempt of refusals) {
      expect(attempt).toThrow(ViewModelRefusal);
      const after = JSON.stringify({
        tables: Object.fromEntries(
          Object.entries(store.getState().tables).map(([k, t]) => [
            k,
            { ids: t.ids, rows: [...t.rows.entries()] },
          ]),
        ),
        day: store.getState().day,
        seq: store.getState().seq,
      });
      expect(after).toBe(before);
    }
  });

  it("case 7 — the store never mutates the input message (frozen envelopes apply cleanly)", () => {
    const store = createViewModelStore();
    const tables = { country: [row(1, { alpha: 1 }), row(5, { alpha: 5 }), row(3, { alpha: 3 })] };
    const snapshot = deepFreeze(snapshotMsg(1, tables));
    store.getState().applySnapshot(snapshot);
    expect(JSON.parse(JSON.stringify(snapshot.snapshot)).tables.country.length).toBe(3);
    const delta = deepFreeze(
      deltaMsg(2, [
        { op: "upsert", table: "country", rows: [row(7, { alpha: 7 })] },
        { op: "patch", table: "country", patches: [{ id: 1, fields: { alpha: 11 } }] },
        { op: "remove", table: "country", ids: [5] },
      ]),
    );
    store.getState().applyDelta(delta);
    expect(JSON.parse(JSON.stringify(delta.delta)).ops.length).toBe(3);
    // rows are stored ascending regardless of input order
    expect([...(store.getState().tables["country"]?.ids ?? [])]).toEqual([1, 3, 7]);
  });

  it("case 8 — the stored view structures are frozen (mutation attempts throw)", () => {
    const store = createViewModelStore();
    store.getState().applySnapshot(snapshotMsg(1, { country: [row(1, { alpha: 1 })] }));
    const table = store.getState().tables["country"];
    expect(table).toBeDefined();
    expect(() => {
      (table?.ids as unknown as number[]).push(99);
    }).toThrow();
    expect(() => {
      (table?.rows.get(1)?.fields as Record<string, number>)["alpha"] = 99;
    }).toThrow();
  });

  it("case 9 — the shape refusals carry the typed codes (bad ids, fields, ops, seq)", () => {
    const store = createViewModelStore();
    const badSnapshots: Array<[unknown, string]> = [
      [null, "UIX-VM-SHAPE"],
      [{ kind: "snapshot", seq: 1, snapshot: { version: 1, day: 0, tables: { c: [{ id: -1, fields: {} }] } } }, "UIX-VM-SHAPE"],
      [{ kind: "snapshot", seq: 1, snapshot: { version: 1, day: 0, tables: { c: [{ id: 1, fields: { a: "x" } }] } } }, "UIX-VM-SHAPE"],
      [{ kind: "snapshot", seq: 0, snapshot: { version: 1, day: 0, tables: {} } }, "UIX-VM-SEQ"],
    ];
    for (const [envelope, expectedCode] of badSnapshots) {
      expect(() => store.getState().applySnapshot(envelope)).toThrow(ViewModelRefusal);
      expect(store.getState().lastRefusal?.code).toBe(expectedCode);
    }
    // the delta-shaped ones through applyDelta on a seeded store
    store.getState().applySnapshot(snapshotMsg(1, {}));
    const badDeltas: Array<[unknown, string]> = [
      [{ kind: "delta", seq: 1.5, delta: { version: 1, day: 0, ops: [] } }, "UIX-VM-SEQ"],
      [{ kind: "delta", seq: 2, delta: { version: 1, day: 0, ops: [{ op: "explode", table: "c", ids: [] }] } }, "UIX-VM-SHAPE"],
      [{ kind: "delta", seq: 2, delta: { version: 1, day: 0, ops: [{ op: "init", table: "c", rows: [{ id: 1, fields: {} }, { id: 1, fields: {} }] }] } }, "UIX-VM-DUP-ID"],
    ];
    for (const [envelope, expectedCode] of badDeltas) {
      expect(() => store.getState().applyDelta(envelope)).toThrow(ViewModelRefusal);
      expect(store.getState().lastRefusal?.code).toBe(expectedCode);
    }
  });

  it("case 10 — NaN field values round-trip (Object.is semantics, the kernel's sameNumber rule)", () => {
    const store = createViewModelStore();
    store.getState().applySnapshot(snapshotMsg(1, { country: [row(1, { alpha: Number.NaN })] }));
    const value = store.getState().tables["country"]?.rows.get(1)?.fields["alpha"];
    expect(Number.isNaN(value)).toBe(true);
    store.getState().applyDelta(deltaMsg(2, [{ op: "patch", table: "country", patches: [{ id: 1, fields: { alpha: 3 } }] }]));
    expect(store.getState().tables["country"]?.rows.get(1)?.fields["alpha"]).toBe(3);
  });

  it("case 11 — reset returns the store to the empty unseeded state", () => {
    const store = createViewModelStore();
    store.getState().applySnapshot(snapshotMsg(1, { country: [row(1, { alpha: 1 })] }));
    store.getState().reset();
    expect(store.getState().seeded).toBe(false);
    expect(store.getState().seq).toBe(0);
    expect(Object.keys(store.getState().tables)).toHaveLength(0);
    expect(() =>
      store.getState().applyDelta(deltaMsg(2, [])),
    ).toThrow(ViewModelRefusal);
  });
});
