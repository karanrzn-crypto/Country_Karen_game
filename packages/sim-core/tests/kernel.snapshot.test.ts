/**
 * @tst-id TC-0040
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-002030
 * @tst-wbs WBS-002030
 * @tst-owner KRN
 * @tst-status active
 *
 * Read-only view-model snapshot builder and delta encoder (WBS-002030
 * acceptance):
 *  - the snapshot carries an INTEGER version field (int32 view schema);
 *  - 100% of 50 mutation attempts on the returned objects THROW
 *    (deep-frozen — strict-mode TypeError);
 *  - the delta payload for 200 000 entities with 1% changed rows is at
 *    most 1 MB (canonical JSON byte length);
 *  - the delta message has EXACTLY 4 operation kinds (init / upsert /
 *    patch / remove — ASM-KRN-07) and applyDelta(prev, delta) rebuilds
 *    curr (round-trip equality);
 *  - version mismatch is rejected (forward incompatibility, AUTO-056).
 */
import { describe, expect, it } from "vitest";
import {
  DELTA_OP_KINDS,
  VIEW_SCHEMA_VERSION,
  applyDelta,
  buildSnapshot,
  canonicalDeltaJson,
  canonicalSnapshotJson,
  deltaPayloadBytes,
  encodeDelta,
} from "../src/kernel/views/snapshot.ts";
import { EntityStore } from "../src/kernel/registry.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";
import { CorruptInputError } from "../src/kernel/errors/taxonomy.ts";

const PROVINCE_SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "POP",
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "unrest", kind: "float64", unit: "ratio", nullable: false },
    { name: "terrain", kind: "uint8", nullable: false },
  ],
  initialCapacity: 8,
};

function makeProvinceStore(count: number): EntityStore {
  const store = new EntityStore(PROVINCE_SCHEMA);
  const population = store.store.column("population") as Float64Array;
  const unrest = store.store.column("unrest") as Float64Array;
  const terrain = store.store.column("terrain") as Uint8Array;
  for (let i = 0; i < count; i++) {
    const id = store.add({}); // append + id assignment
    const dense = store.lookup(id) as number;
    population[dense] = 1000 + (i % 977);
    unrest[dense] = (i % 101) / 101;
    terrain[dense] = i % 5;
  }
  return store;
}

describe("TC-0040 view snapshot + delta (WBS-002030)", () => {
  it("the snapshot carries an INTEGER version field (and the frozen table shape)", () => {
    const store = makeProvinceStore(5);
    const snapshot = buildSnapshot([store], 12);
    expect(Number.isInteger(snapshot.version)).toBe(true);
    expect(snapshot.version).toBe(VIEW_SCHEMA_VERSION);
    expect(snapshot.version).toBeGreaterThan(0);
    expect(snapshot.day).toBe(12);
    const rows = snapshot.tables["province"] as readonly { id: number }[];
    expect(rows.length).toBe(5);
    // rows ascending by stable id
    const ids = rows.map((r) => r.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    const first = rows[0] as { id: number; fields: Record<string, number> };
    expect(Object.keys(first.fields)).toEqual(["population", "unrest", "terrain"]);
    expect(first.fields["population"]).toBe(1000);
  });

  it("100% of 50 mutation attempts on the returned objects THROW", () => {
    const store = makeProvinceStore(4);
    const snapshot = buildSnapshot([store], 3);
    const next = buildSnapshot([store], 4);
    const delta = encodeDelta(snapshot, next);
    const rows = snapshot.tables["province"] as readonly { id: number; fields: Record<string, number> }[];
    const row = rows[0] as { id: number; fields: Record<string, number> };
    const deltaOp = delta.ops[0];
    const attempts: (() => void)[] = [
      () => {
        (snapshot as { version: number }).version = 99;
      },
      () => {
        (snapshot as { day: number }).day = 99;
      },
      () => {
        (snapshot as { tables: Record<string, unknown> }).tables["province"] = [];
      },
      () => {
        (snapshot.tables as Record<string, unknown[]>)["province"] = [];
      },
      () => {
        (rows as unknown[]).push(1);
      },
      () => {
        (rows as unknown as { length: number }).length = 0;
      },
      () => {
        (row as { id: number }).id = 999;
      },
      () => {
        (row.fields as Record<string, number>)["population"] = 1;
      },
      () => {
        (row.fields as Record<string, number>)["newField"] = 1;
      },
      () => {
        delete (row.fields as Record<string, number>)["unrest"];
      },
      () => {
        (delta as { day: number }).day = 99;
      },
      () => {
        (delta as unknown as { ops: unknown[] }).ops = [];
      },
    ];
    // 50 attempts total: the 12 above + 38 variations over every row/field
    for (let i = 0; i < 38; i++) {
      const target = rows[i % rows.length] as { id: number; fields: Record<string, number> };
      const field = i % 2 === 0 ? "population" : "unrest";
      attempts.push(() => {
        (target.fields as Record<string, number>)[field] = i;
      });
    }
    expect(attempts.length).toBe(50);
    let threw = 0;
    for (const attempt of attempts) {
      try {
        attempt();
      } catch {
        threw += 1;
      }
    }
    expect(threw).toBe(50);
    void deltaOp;
  });

  it("the delta message has EXACTLY 4 operation kinds; ops classify correctly", () => {
    expect(DELTA_OP_KINDS).toEqual(["init", "upsert", "patch", "remove"]);
    const store = makeProvinceStore(6);
    const prev = buildSnapshot([store], 10);
    // add 2 rows, change 2 rows, remove 1 row
    const ids = store.liveIds();
    store.remove(ids[5] as number);
    const population = store.store.column("population") as Float64Array;
    const d0 = store.lookup(ids[0] as number) as number;
    const d1 = store.lookup(ids[1] as number) as number;
    population[d0] = 424242;
    population[d1] = 434343;
    store.add({});
    const newId1 = store.liveIds()[store.liveIds().length - 1] as number;
    store.add({});
    const newId2 = store.liveIds()[store.liveIds().length - 1] as number;
    const curr = buildSnapshot([store], 11);
    const delta = encodeDelta(prev, curr);
    const kinds = delta.ops.map((op) => op.op);
    for (const kind of kinds) {
      expect(DELTA_OP_KINDS).toContain(kind);
    }
    // upsert: 2 added rows; patch: 2 changed rows; remove: 1 removed row
    const upsert = delta.ops.find((op) => op.op === "upsert");
    const patch = delta.ops.find((op) => op.op === "patch");
    const remove = delta.ops.find((op) => op.op === "remove");
    expect(upsert && upsert.op === "upsert" ? upsert.rows.length : 0).toBe(2);
    expect(patch && patch.op === "patch" ? patch.patches.length : 0).toBe(2);
    expect(remove && remove.op === "remove" ? remove.ids.length : 0).toBe(1);
    // the patch carries ONLY the changed field
    if (patch && patch.op === "patch") {
      const firstPatch = patch.patches[0] as { id: number; fields: Record<string, number> };
      expect(Object.keys(firstPatch.fields)).toEqual(["population"]);
      expect(firstPatch.fields["population"]).toBe(424242);
    }
    void newId1;
    void newId2;
  });

  /** An emptied table stays as an empty array (the UI keeps the table shell); key presence beyond rows is not part of the 4-op round-trip contract. */
  function dropEmptyTables(snapshot: { tables: Record<string, readonly unknown[]> }): { tables: Record<string, readonly unknown[]> } {
    const tables: Record<string, readonly unknown[]> = {};
    for (const key of Object.keys(snapshot.tables)) {
      const rows = (snapshot.tables as Record<string, readonly unknown[]>)[key] as readonly unknown[];
      if (rows.length > 0) {
        tables[key] = rows;
      }
    }
    return { tables };
  }

  it("a table appearing only in curr → init; a table vanishing → remove of all its rows", () => {
    const storeA = makeProvinceStore(3);
    const marketSchema: EntitySchema = {
      typeCode: "market",
      ownerSystem: "ECO",
      fields: [{ name: "price", kind: "float64", unit: "ratio", nullable: false }],
      initialCapacity: 4,
    };
    const storeB = new EntityStore(marketSchema);
    storeB.add({ price: 1 });
    const prev = buildSnapshot([storeA], 1);
    const curr = buildSnapshot([storeA, storeB], 2); // market is new
    const initDelta = encodeDelta(prev, curr);
    const init = initDelta.ops.find((op) => op.op === "init");
    expect(init && init.op === "init" ? init.rows.length : 0).toBe(1);
    // round trip
    expect(applyDelta(prev, initDelta)).toEqual(curr);
    // market vanishes again
    const back = buildSnapshot([storeA], 3);
    const removeDelta = encodeDelta(curr, back);
    const remove = removeDelta.ops.find((op) => op.op === "remove");
    expect(remove && remove.op === "remove" ? remove.ids.length : 0).toBe(1);
    // the emptied market table persists as an empty shell — compare row content
    const rebuilt = applyDelta(curr, removeDelta);
    expect(rebuilt.day).toBe(back.day);
    expect(dropEmptyTables(rebuilt)).toEqual(dropEmptyTables(back));
  });

  it("delta payload for 200 000 entities with 1% changed is at most 1 MB", () => {
    const store = makeProvinceStore(200_000);
    const prev = buildSnapshot([store], 100);
    // change exactly 1% of rows: one field each (deterministic stride)
    const population = store.store.column("population") as Float64Array;
    const ids = store.liveIds();
    const changed = 2000;
    for (let i = 0; i < changed; i++) {
      const id = ids[i * 100] as number; // rows 0, 100, 200, ... — 1% stride
      const dense = store.lookup(id) as number;
      population[dense] = 987654.5;
    }
    const curr = buildSnapshot([store], 101);
    const delta = encodeDelta(prev, curr);
    const patches = delta.ops.filter((op) => op.op === "patch");
    let patchCount = 0;
    for (let i = 0; i < patches.length; i++) {
      const op = patches[i] as Extract<(typeof patches)[number], { op: "patch" }>;
      patchCount += op.patches.length;
    }
    expect(patchCount).toBe(changed);
    const bytes = deltaPayloadBytes(delta);
    expect(bytes).toBeLessThanOrEqual(1_000_000);
    expect(bytes).toBeGreaterThan(0);
    // round-trip equality at scale
    expect(applyDelta(prev, delta)).toEqual(curr);
  });

  it("canonical JSON: same content → byte-identical across two builds", () => {
    const store1 = makeProvinceStore(30);
    const store2 = makeProvinceStore(30);
    const a = buildSnapshot([store1], 5);
    const b = buildSnapshot([store2], 5);
    expect(canonicalSnapshotJson(a)).toBe(canonicalSnapshotJson(b));
    const deltaA = encodeDelta(a, buildSnapshot([store1], 6));
    const deltaB = encodeDelta(b, buildSnapshot([store2], 6));
    expect(canonicalDeltaJson(deltaA)).toBe(canonicalDeltaJson(deltaB));
  });

  it("version mismatch is rejected on both sides (forward incompatibility, AUTO-056)", () => {
    const store = makeProvinceStore(2);
    const prev = buildSnapshot([store], 1);
    const next = buildSnapshot([store], 2);
    const delta = encodeDelta(prev, next);
    const future = { ...next, version: next.version + 1 } as typeof next;
    expect(() => encodeDelta(prev, future)).toThrow(CorruptInputError);
    const futureDelta = { ...delta, version: delta.version + 1 } as typeof delta;
    expect(() => applyDelta(prev, futureDelta)).toThrow(/E-VIEW-VERSION/);
  });

  it("applyDelta validates op shapes (unknown kind, unknown table, unknown row)", () => {
    const store = makeProvinceStore(2);
    const prev = buildSnapshot([store], 1);
    expect(() =>
      applyDelta(prev, { version: prev.version, day: 2, ops: [{ op: "truncate", table: "province" } as never] }),
    ).toThrow(/E-VIEW-OP/);
    expect(() =>
      applyDelta(prev, { version: prev.version, day: 2, ops: [{ op: "remove", table: "nosuch", ids: [1] }] }),
    ).toThrow(/E-VIEW-OP/);
    expect(() =>
      applyDelta(prev, { version: prev.version, day: 2, ops: [{ op: "patch", table: "province", patches: [{ id: 999, fields: { population: 1 } }] }] }),
    ).toThrow(/E-VIEW-OP/);
  });
});
