/**
 * @tst-id TC-0043
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-002043
 * @tst-wbs WBS-002043
 * @tst-owner KRN
 * @tst-status active
 *
 * The versioned serializer hooks (WBS-002043 acceptance):
 *  - payloads stamp the schema version; a mismatched DECLARED or STAMPED
 *    version rejects with E-SERDE-VERSION (no partial application);
 *  - the same state serialises to BYTE-IDENTICAL payloads across calls
 *    and across independently built instances (bit-stable saves);
 *  - entity stores / ledger accounts / journal / PRNG streams round-trip
 *    exactly (images, live ids, dense mappings, balances, journal records,
 *    next-word PRNG output) and id sequences continue past `allocated`
 *    with tombstones staying dead;
 *  - corrupt images reject at the boundary: truncation, trailing bytes,
 *    non-ascending tombstones, broken partitions, NaN in non-nullable
 *    fields, Infinity, duplicate ids, wrong section ids.
 */
import { describe, expect, it } from "vitest";
import {
  KERNEL_SERDE_SCHEMA_VERSION,
  LEDGER_ACCOUNTS_SECTION_ID,
  LEDGER_JOURNAL_SECTION_ID,
  PRNG_STREAMS_SECTION_ID,
  deserializeEntityStore,
  deserializeLedgerAccounts,
  deserializeLedgerJournal,
  deserializePrngStreams,
  serializeEntityStore,
  serializeLedgerAccounts,
  serializeLedgerJournal,
  serializePrngStreams,
} from "../src/kernel/serde.ts";
import type { SerdeSection } from "../src/kernel/serde.ts";
import { EntityStore } from "../src/kernel/registry.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";
import { AccountStore } from "../src/kernel/ledger/accounts.ts";
import { LedgerJournal, transfer } from "../src/kernel/ledger/transfer.ts";
import { createSystemStream, PhiloxStream } from "../src/kernel/streams.ts";

const MIXED_SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "POP",
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "unrest", kind: "float64", unit: "ratio", nullable: true },
    { name: "terrain", kind: "uint8", nullable: false },
    { name: "neighbour", kind: "uint32", nullable: false },
    { name: "shortCode", kind: "int16", nullable: false },
  ],
  initialCapacity: 4,
};

/** Deterministic store with churn: adds, removals (tombstones), more adds. */
function buildChurnedStore(): EntityStore {
  const store = new EntityStore(MIXED_SCHEMA);
  const ids: number[] = [];
  for (let i = 0; i < 12; i++) {
    ids.push(store.add({}));
  }
  // column references are fetched ONLY after the last add — growth
  // reallocates the backing arrays and would leave stale references
  const population = store.store.column("population") as Float64Array;
  const unrest = store.store.column("unrest") as Float64Array;
  const terrain = store.store.column("terrain") as Uint8Array;
  const neighbour = store.store.column("neighbour") as Uint32Array;
  const shortCode = store.store.column("shortCode") as Int16Array;
  const writeRow = (i: number): void => {
    const dense = store.lookup(ids[i] as number) as number;
    population[dense] = 100_000 + i * 1_000.5;
    unrest[dense] = i % 3 === 0 ? Number.NaN : i * 0.01; // NaN only in the nullable column
    terrain[dense] = (i * 7) % 250;
    neighbour[dense] = 4_000_000_000 + i; // above i32 — u32 column
    shortCode[dense] = i % 2 === 0 ? -i * 11 : i * 11; // negative + positive i16
  };
  for (let i = 0; i < 12; i++) writeRow(i);
  // remove 3 mid-rows → swap-remove shuffles the dense order + tombstones
  store.remove(ids[2] as number);
  store.remove(ids[5] as number);
  store.remove(ids[9] as number);
  for (let i = 12; i < 16; i++) {
    ids.push(store.add({}));
    writeRow(i);
  }
  return store;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

describe("TC-0043 kernel serializer hooks (WBS-002043)", () => {
  it("payloads stamp the version; declared/stamped mismatches reject (E-SERDE-VERSION)", () => {
    const store = buildChurnedStore();
    const section = serializeEntityStore(store);
    expect(section.schemaVersion).toBe(KERNEL_SERDE_SCHEMA_VERSION);
    expect(section.sectionId).toBe("krn/store/province");
    // stamp: u32 LE 1 at payload start
    expect(Array.from(section.payload.slice(0, 4))).toEqual([1, 0, 0, 0]);
    // declared version mismatch
    const wrongDeclared: SerdeSection = { ...section, schemaVersion: 2 };
    expect(() => deserializeEntityStore(MIXED_SCHEMA, wrongDeclared)).toThrow(/E-SERDE-VERSION/);
    // stamped version mismatch (tampered first byte)
    const tampered = section.payload.slice();
    tampered[0] = 9;
    expect(() => deserializeEntityStore(MIXED_SCHEMA, { ...section, payload: tampered })).toThrow(/E-SERDE-VERSION/);
    // wrong section id
    expect(() => deserializeEntityStore(MIXED_SCHEMA, { ...section, sectionId: "krn/store/other" })).toThrow(/E-SERDE-SECTION/);
  });

  it("byte-identical payloads across calls and across equal independent instances", () => {
    const a = buildChurnedStore();
    const b = buildChurnedStore();
    const sa = serializeEntityStore(a);
    const sb = serializeEntityStore(b);
    expect(bytesEqual(sa.payload, sb.payload)).toBe(true);
    expect(bytesEqual(sa.payload, serializeEntityStore(a).payload)).toBe(true);
  });

  it("entity store round-trip: image, ids, dense mapping, tombstones, id continuation", () => {
    const original = buildChurnedStore();
    const section = serializeEntityStore(original);
    const restored = deserializeEntityStore(MIXED_SCHEMA, section);
    expect(restored.snapshotState()).toEqual(original.snapshotState());
    expect(Array.from(restored.liveIds())).toEqual(Array.from(original.liveIds()));
    for (const id of Array.from(original.liveIds())) {
      expect(restored.lookup(id)).toBe(original.lookup(id));
    }
    expect(restored.tombstones).toBe(3);
    // serialize(deserialize(x)) === serialize(x) — the second save is bit-stable
    expect(bytesEqual(serializeEntityStore(restored).payload, section.payload)).toBe(true);
    // tombstones stay dead after restore
    expect(restored.remove(2)).toBe(false); // id 2 was removed before the save
    // id sequence continues at allocated (16 handed out: 0..15)
    const next = restored.add({ population: 1 });
    expect(next).toBe(16);
    expect(restored.has(16)).toBe(true);
    // and the values written through the restored columns read back
    const population = restored.store.column("population") as Float64Array;
    population[restored.lookup(16) as number] = 42.5;
    expect(population[restored.lookup(16) as number]).toBe(42.5);
  });

  it("ledger accounts + journal round-trip with a removal, balances and lookups intact", () => {
    const accounts = new AccountStore();
    const treasury = accounts.createAccount("money", 0, "GAU", { boundary: true });
    const provinceA = accounts.createAccount("money", 1, "GAU");
    const provinceB = accounts.createAccount("money", 2, "GAU");
    const wheat = accounts.createAccount("goods", 1, "goods:wheat:t");
    accounts.createAccount("people", 3, "people:urban");
    const doomed = accounts.createAccount("money", 9, "cur:IRR");
    expect(accounts.remove(doomed)).toBe(true);
    const journal = new LedgerJournal();
    journal.beginDay(4);
    expect(transfer(accounts, journal, "money", treasury, provinceA, 1_000.25, "subsidy:a").ok).toBe(true);
    expect(transfer(accounts, journal, "money", treasury, provinceB, 2_500, "subsidy:b").ok).toBe(true);
    expect(transfer(accounts, journal, "goods", wheat, wheat, 1, "self").ok).toBe(false); // L-SAME-ACCOUNT
    journal.beginDay(5);
    expect(transfer(accounts, journal, "money", provinceA, provinceB, 0.5, "micro").ok).toBe(true);

    const restoredAccounts = deserializeLedgerAccounts(serializeLedgerAccounts(accounts));
    const restoredJournal = deserializeLedgerJournal(serializeLedgerJournal(journal));

    const before: string[] = [];
    accounts.forEachAccountAscending((_id, info) => before.push(JSON.stringify(info)));
    const after: string[] = [];
    restoredAccounts.forEachAccountAscending((_id, info) => after.push(JSON.stringify(info)));
    expect(after).toEqual(before);
    expect(restoredAccounts.getBalance(treasury)).toBe(-3_500.25); // boundary went negative — disclosed net flow
    expect(restoredAccounts.lookup("money", 1, "GAU")).toBe(provinceA);
    expect(restoredAccounts.lookup("money", 9, "cur:IRR")).toBeUndefined(); // removed stays removed
    expect(restoredAccounts.remove(doomed)).toBe(false); // tombstone dead
    const nextId = restoredAccounts.createAccount("money", 4, "GAU");
    expect(nextId).toBe(6); // 0..5 were handed out; the next continues at 6

    expect(restoredJournal.count).toBe(journal.count);
    for (let i = 0; i < journal.count; i++) {
      expect(restoredJournal.recordAt(i)).toEqual(journal.recordAt(i));
    }
    expect(restoredJournal.daySlice(4)).toEqual(journal.daySlice(4));
    restoredJournal.beginDay(6);
    expect(transfer(restoredAccounts, restoredJournal, "money", treasury, provinceA, 10, "after-load").ok).toBe(true);
    expect(restoredJournal.recordAt(3)?.recordId).toBe(3); // record ids continue
    expect(bytesEqual(serializeLedgerAccounts(restoredAccounts).payload, serializeLedgerAccounts(accounts).payload)).toBe(false); // state moved on — not a bug check, just sanity
  });

  it("PRNG streams round-trip mid-block: the next words are identical", () => {
    const seed = 0x1234_5678_9abc_def0n;
    const eco = createSystemStream(seed, "ECO").stream;
    const pop = createSystemStream(seed, "POP").stream;
    for (let i = 0; i < 7; i++) eco.nextU64(); // mid-block (pos 3 of 4)
    for (let i = 0; i < 9; i++) pop.nextU64();
    const section = serializePrngStreams(seed, [
      { systemCode: "ECO", state: eco.getState() },
      { systemCode: "POP", state: pop.getState() },
    ]);
    expect(section.sectionId).toBe(PRNG_STREAMS_SECTION_ID);
    const restored = deserializePrngStreams(section);
    expect(restored.masterSeed).toBe(seed);
    expect(restored.streams.map((s) => s.systemCode)).toEqual(["ECO", "POP"]);
    // next 16 words of the restored streams equal the originals'
    const savedEco = restored.streams[0]?.state;
    const savedPop = restored.streams[1]?.state;
    expect(savedEco).toBeDefined();
    expect(savedPop).toBeDefined();
    const a = PhiloxStream.fromState(savedEco as NonNullable<typeof savedEco>);
    const b = PhiloxStream.fromState(savedPop as NonNullable<typeof savedPop>);
    for (let i = 0; i < 16; i++) {
      expect(a.nextU64()).toBe(eco.nextU64());
      expect(b.nextU64()).toBe(pop.nextU64());
    }
    // an unregistered system code rejects at the boundary
    expect(() =>
      serializePrngStreams(seed, [{ systemCode: "XXX", state: eco.getState() }]),
    ).toThrow(/E-SERDE-PRNG-CODE/);
  });

  it("corrupt payloads reject at the boundary (truncation, trailing, bad images)", () => {
    const store = buildChurnedStore();
    const section = serializeEntityStore(store);
    // truncation
    const truncated = section.payload.slice(0, section.payload.length - 5);
    expect(() => deserializeEntityStore(MIXED_SCHEMA, { ...section, payload: truncated })).toThrow(/E-SERDE-TRUNCATED/);
    // trailing junk
    const padded = new Uint8Array(section.payload.length + 3);
    padded.set(section.payload);
    padded[section.payload.length] = 1;
    expect(() => deserializeEntityStore(MIXED_SCHEMA, { ...section, payload: padded })).toThrow(/E-SERDE-TRAILING/);

    // hand-built broken images → EntityStore.restore rejects (E-CORRUPT)
    const image = store.snapshotState();
    expect(() =>
      EntityStore.restore(MIXED_SCHEMA, { ...image, tombstones: [5, 2, 9] }),
    ).toThrow(/strictly ascending/);
    expect(() =>
      EntityStore.restore(MIXED_SCHEMA, { ...image, allocated: image.allocated + 1 }),
    ).toThrow(/partition/);
    expect(() =>
      EntityStore.restore(MIXED_SCHEMA, { ...image, rows: [...image.rows, image.rows[0]] }),
    ).toThrow(/duplicated|partition/);
    const nanRow = image.rows.map((row, i) =>
      i === 0 ? { id: (row as { id: number }).id, values: [Number.NaN, 0, 0, 0, 0] } : row,
    );
    expect(() => EntityStore.restore(MIXED_SCHEMA, { ...image, rows: nanRow })).toThrow(/not nullable/);
    const infRow = image.rows.map((row, i) =>
      i === 0 ? { id: (row as { id: number }).id, values: [Infinity, 0, 0, 0, 0] } : row,
    );
    expect(() => EntityStore.restore(MIXED_SCHEMA, { ...image, rows: infRow })).toThrow(/finite/);

    // account image corruption
    const accounts = new AccountStore();
    accounts.createAccount("money", 0, "GAU");
    const accSection = serializeLedgerAccounts(accounts);
    expect(() => deserializeLedgerAccounts({ ...accSection, sectionId: LEDGER_ACCOUNTS_SECTION_ID, payload: accSection.payload.slice(0, 6) })).toThrow(/E-SERDE/);
    // journal image corruption
    const journal = new LedgerJournal();
    journal.beginDay(1);
    const jSection = serializeLedgerJournal(journal);
    expect(jSection.sectionId).toBe(LEDGER_JOURNAL_SECTION_ID);
    const badJournal = { nextRecordId: 1, currentDay: 5, records: [{ recordId: 0, day: 7, fromAccountId: 0, toAccountId: 1, amount: 1, causeRef: "" }] };
    expect(() => LedgerJournal.restore(badJournal)).toThrow(/E-CORRUPT/);
  });
});
