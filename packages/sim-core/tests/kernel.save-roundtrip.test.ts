/**
 * @tst-id TC-0044
 * @tst-layer integration
 * @tst-class C-INT
 * @tst-evidence UT,IT
 * @tst-requirement WBS-002040
 * @tst-wbs WBS-002040
 * @tst-owner KRN
 * @tst-status active
 *
 * Kernel state round-trip through the SAV container hook (WBS-002040
 * acceptance): serialise the kernel stores, the ID registries, the PRNG
 * stream states and the ledger through the versioned serializer hooks,
 * pour them into a MINIMAL SAV-spec binary container (128-byte header +
 * 48-byte chunk rows + payload area, per the frozen SAV#Container layout),
 * read everything back and assert:
 *  - the FIRST recomputed state hash equals the hash stored in the header
 *    of the same day (KRN#state recovery rule);
 *  - the restored PRNG streams produce IDENTICAL next outputs;
 *  - store images, ledger balances and journal records are exact;
 *  - save → load → save is BYTE-IDENTICAL (bit-stable container);
 *  - corruption rejects at the boundary with named errors: flipped
 *    payload byte (payload checksum), flipped header byte (header
 *    checksum), future formatVersion (ERR_FUTURE_VERSION), truncation.
 *
 * The container HERE is a test harness implementing the SAV#Container
 * layout; the real @farmandeh/save package (P05+) owns the production
 * container, compression and the migration chain (out of scope here).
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
  entityStoreSectionId,
  serializeEntityStore,
  serializeLedgerAccounts,
  serializeLedgerJournal,
  serializePrngStreams,
} from "../src/kernel/serde.ts";
import type { SerdeSection } from "../src/kernel/serde.ts";
import { computeStateHash } from "../src/kernel/hash/stateHash.ts";
import { EntityStore } from "../src/kernel/registry.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";
import { SYSTEM_CODES } from "../src/kernel/schema.ts";
import { AccountStore } from "../src/kernel/ledger/accounts.ts";
import { LedgerJournal, transfer } from "../src/kernel/ledger/transfer.ts";
import { PhiloxStream, fnv1a64 } from "../src/kernel/streams.ts";
import { KernelScheduler } from "../src/kernel/systems/scheduler.ts";
import { SystemRegistry } from "../src/kernel/systems/registry.ts";
import { CommandBus } from "../src/kernel/commands/bus.ts";
import { FaultEnvelope } from "../src/kernel/errors/taxonomy.ts";
import { InvariantRegistry } from "../src/kernel/invariants/registry.ts";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";

// ─── minimal SAV-spec container (test harness) ─────────────────────────────

const HEADER_SIZE = 128;
const CHUNK_ROW_SIZE = 48;
const MAGIC = "FARMSAVE";
const FORMAT_VERSION = 1;
const SCENARIO_ID = 3; // S2025 (ASM-SAV-06 proposed mapping)
const SCENARIO_VERSION = 1;
const KRN_DOMAIN_INDEX = SYSTEM_CODES.indexOf("KRN");

/** FNV-1a 32-bit over bytes (the harness checksum choice — SAV owns the real one). */
function fnv1a32(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i] as number;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

interface ContainerInput {
  readonly buildId: string;
  readonly masterSeed: bigint;
  readonly saveDay: number;
  readonly calendar: { readonly year: number; readonly month: number; readonly day: number };
  readonly stateHash: string; // 16 hex digits
  readonly sections: readonly SerdeSection[];
}

class ByteSink {
  readonly bytes: number[] = [];
  u8(v: number): void { this.bytes.push(v & 0xff); }
  u16(v: number): void { this.bytes.push(v & 0xff, (v >>> 8) & 0xff); }
  i32(v: number): void { this.u32(v | 0); }
  u32(v: number): void { this.bytes.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff); }
  u64(v: bigint): void { let x = v & 0xffff_ffff_ffff_ffffn; for (let i = 0; i < 8; i++) { this.bytes.push(Number(x & 0xffn)); x >>= 8n; } }
}

function packContainer(input: ContainerInput): Uint8Array {
  const out = new ByteSink();
  for (let i = 0; i < MAGIC.length; i++) out.u8(MAGIC.charCodeAt(i));
  out.u32(FORMAT_VERSION);
  out.u64(fnv1a64(input.buildId));
  out.u16(SCENARIO_ID);
  out.u32(SCENARIO_VERSION);
  out.u64(input.masterSeed);
  out.u64(BigInt(input.saveDay));
  out.u16(input.calendar.year);
  out.u8(input.calendar.month);
  out.u8(input.calendar.day);
  out.u64(BigInt(`0x${input.stateHash}`));
  out.u32(input.sections.length);
  out.u32(0); // flags — manual save
  out.u8(0); // compression — raw (the harness does not compress)
  for (let i = 0; i < 29; i++) out.u8(0); // reserved
  out.u32(0); // headerChecksum placeholder — filled below
  for (let i = 0; i < 32; i++) out.u8(0); // reservedTail — header is EXACTLY 128 bytes
  if (out.bytes.length !== HEADER_SIZE) throw new Error(`harness header size ${out.bytes.length} != 128`);
  const chunkTableOffset = HEADER_SIZE;
  const payloadOffset = chunkTableOffset + input.sections.length * CHUNK_ROW_SIZE;
  // payload area first (offsets are absolute)
  const payloads: Uint8Array[] = input.sections.map((s) => s.payload);
  let cursor = payloadOffset;
  const rows = new ByteSink();
  for (let i = 0; i < input.sections.length; i++) {
    const section = input.sections[i] as SerdeSection;
    const payload = payloads[i] as Uint8Array;
    rows.u32(i + 1); // chunkId — assigned by the (test) registry, 1..n
    rows.u16(KRN_DOMAIN_INDEX);
    rows.u32(section.schemaVersion);
    rows.u32(0); // flags — not derived
    rows.u64(BigInt(cursor));
    rows.u64(BigInt(payload.length));
    rows.u64(BigInt(payload.length));
    rows.u32(fnv1a32(payload));
    for (let b = 0; b < 6; b++) rows.u8(0); // reserved
    cursor += payload.length;
  }
  const header = Uint8Array.from(out.bytes);
  new DataView(header.buffer).setUint32(92, fnv1a32(header.subarray(0, 92)), true);
  let payloadTotal = 0;
  for (const payload of payloads) payloadTotal += payload.length; // integer sum — canonical explicit loop (LINT-DET-ORDER)
  const total = payloadOffset + payloadTotal;
  const file = new Uint8Array(total);
  file.set(header, 0);
  file.set(Uint8Array.from(rows.bytes), chunkTableOffset);
  cursor = payloadOffset;
  for (const payload of payloads) {
    file.set(payload, cursor);
    cursor += payload.length;
  }
  return file;
}

interface ParsedContainer {
  readonly buildIdHash: bigint;
  readonly masterSeed: bigint;
  readonly saveDay: number;
  readonly stateHash: string;
  readonly sections: readonly { readonly chunkId: number; readonly schemaVersion: number; readonly payload: Uint8Array }[];
}

function parseContainer(file: Uint8Array): ParsedContainer {
  if (file.length < HEADER_SIZE) {
    throw new Error("ERR_TRUNCATED: file shorter than the 128-byte header");
  }
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  for (let i = 0; i < MAGIC.length; i++) {
    if ((file[i] as number) !== MAGIC.charCodeAt(i)) {
      throw new Error("ERR_HEADER_CHECKSUM: bad magic — not a FARMSAVE container");
    }
  }
  const storedChecksum = view.getUint32(92, true);
  const actualChecksum = fnv1a32(file.subarray(0, 92));
  if (storedChecksum !== actualChecksum) {
    throw new Error(`ERR_HEADER_CHECKSUM: header checksum mismatch (stored ${storedChecksum}, computed ${actualChecksum})`);
  }
  const formatVersion = view.getUint32(8, true);
  if (formatVersion > FORMAT_VERSION) {
    throw new Error(`ERR_FUTURE_VERSION: file formatVersion ${formatVersion} is newer than this build (${FORMAT_VERSION}) — no guessing, no partial open`);
  }
  if (formatVersion < FORMAT_VERSION) {
    throw new Error(`ERR_SAVE_TOO_OLD: file formatVersion ${formatVersion} predates the migration chain start — rejected with a clear message`);
  }
  const chunkCount = view.getUint32(54, true);
  const compression = file[62] as number;
  if (compression !== 0) {
    throw new Error(`ERR_UNSUPPORTED_COMPRESSION: harness reads raw only, got ${compression}`);
  }
  const sections: ParsedContainer["sections"][number][] = [];
  let cursor = HEADER_SIZE + chunkCount * CHUNK_ROW_SIZE;
  for (let i = 0; i < chunkCount; i++) {
    const row = HEADER_SIZE + i * CHUNK_ROW_SIZE;
    const chunkId = view.getUint32(row, true);
    const schemaVersion = view.getUint32(row + 6, true);
    const dataOffset = Number(view.getBigUint64(row + 14, true));
    const compressedSize = Number(view.getBigUint64(row + 22, true));
    const uncompressedSize = Number(view.getBigUint64(row + 30, true));
    const payloadChecksum = view.getUint32(row + 38, true);
    if (compressedSize !== uncompressedSize) {
      throw new Error("ERR_UNSUPPORTED_COMPRESSION: compressed size differs — raw sections only");
    }
    if (dataOffset !== cursor || dataOffset + compressedSize > file.length) {
      throw new Error(`ERR_TRUNCATED: chunk ${chunkId} payload out of bounds (offset ${dataOffset}, size ${compressedSize}, file ${file.length})`);
    }
    const payload = file.subarray(dataOffset, dataOffset + compressedSize);
    const actual = fnv1a32(payload);
    if (actual !== payloadChecksum) {
      throw new Error(`ERR_PAYLOAD_CHECKSUM: chunk ${chunkId} payload checksum mismatch (stored ${payloadChecksum}, computed ${actual}) — corruption is detected, not repaired (RISK-016, AUTO-061)`);
    }
    sections.push({ chunkId, schemaVersion, payload: payload.slice() });
    cursor += compressedSize;
  }
  if (cursor !== file.length) {
    throw new Error("ERR_TRUNCATED: trailing bytes after the last chunk payload");
  }
  return {
    buildIdHash: view.getBigUint64(12, true),
    masterSeed: view.getBigUint64(26, true),
    saveDay: Number(view.getBigInt64(34, true)),
    stateHash: view.getBigUint64(46, true).toString(16).padStart(16, "0"),
    sections,
  };
}

// ─── a real kernel world driven by the scheduler ──────────────────────────

const PROVINCE: EntitySchema = {
  typeCode: "province",
  ownerSystem: "POP",
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "unrest", kind: "float64", unit: "ratio", nullable: true },
  ],
  initialCapacity: 4,
};

const FACTORY: EntitySchema = {
  typeCode: "factory",
  ownerSystem: "IND",
  fields: [
    { name: "output", kind: "float64", unit: "t", nullable: false },
    { name: "level", kind: "uint8", nullable: false },
  ],
  initialCapacity: 4,
};

const BUILD_ID = "farmandeh-p04-wave4-roundtrip";
const MASTER_SEED = 0xfeed_face_cafe_baben;
const SAVE_DAY = 35;

interface World {
  readonly province: EntityStore;
  readonly factory: EntityStore;
  readonly accounts: AccountStore;
  readonly journal: LedgerJournal;
  readonly scheduler: KernelScheduler;
}

function buildWorld(): World {
  const registry = new SystemRegistry([PROVINCE, FACTORY]);
  registry.register({ name: "pop.growth", systemCode: "POP", cadence: "daily", reads: [], writes: ["province.population"] });
  registry.register({ name: "ind.output", systemCode: "IND", cadence: "daily", reads: ["province.population"], writes: ["factory.output"] });
  const province = new EntityStore(PROVINCE);
  const factory = new EntityStore(FACTORY);
  const provinceIds = [province.add({ population: 900_000, unrest: 0.05 }), province.add({ population: 1_400_000, unrest: Number.NaN })];
  const factoryIds = [factory.add({ output: 120.5, level: 3 }), factory.add({ output: 80, level: 1 }), factory.add({ output: 300, level: 9 })];
  factory.remove(factoryIds[2] as number); // tombstone + swap-remove shuffles the dense order
  provinceIds.push(province.add({ population: 2_000_000, unrest: 0.2 }));
  province.remove(provinceIds[0] as number); // another tombstone

  const accounts = new AccountStore();
  const treasury = accounts.createAccount("money", 0, "GAU", { boundary: true });
  const provinceAccount = accounts.createAccount("money", 1, "GAU");
  const wheatAccount = accounts.createAccount("goods", 1, "goods:wheat:t");
  const irrAccount = accounts.createAccount("money", 2, "cur:IRR");
  accounts.remove(irrAccount); // ledger tombstone
  const journal = new LedgerJournal();
  journal.beginDay(1);
  transfer(accounts, journal, "money", treasury, provinceAccount, 5_000.5, "bootstrap");
  transfer(accounts, journal, "goods", treasury, wheatAccount, 250, "seed-stock");

  const scheduler = new KernelScheduler({
    registry,
    bus: new CommandBus(DEFAULT_KERNEL_TUNABLES),
    envelope: new FaultEnvelope("init"),
    invariants: new InvariantRegistry(),
    stores: [province, factory],
    masterSeed: MASTER_SEED,
    tunables: DEFAULT_KERNEL_TUNABLES,
    hashHeader: { buildId: BUILD_ID, schemaVersion: 1 },
  });
  scheduler.registerSystemCallback("pop.growth", (ctx) => {
    const store = ctx.store("province");
    const population = store.store.column("population") as Float64Array;
    for (const id of Array.from(store.liveIds())) {
      const dense = store.lookup(id) as number;
      population[dense] = (population[dense] as number) + Math.floor(ctx.stream.nextUniform() * 50);
    }
  });
  scheduler.registerSystemCallback("ind.output", (ctx) => {
    const store = ctx.store("factory");
    const output = store.store.column("output") as Float64Array;
    for (const id of Array.from(store.liveIds())) {
      const dense = store.lookup(id) as number;
      output[dense] = (output[dense] as number) * (1 + ctx.stream.nextUniform() * 0.001);
    }
  });
  for (let day = 2; day <= SAVE_DAY; day++) {
    const report = scheduler.runDay(day);
    if (report.halted) throw new Error("unexpected halt in the round-trip world");
    if (day % 7 === 0) {
      journal.beginDay(day);
      transfer(accounts, journal, "money", treasury, provinceAccount, 100 + day, `subsidy:${day}`);
    }
  }
  return { province, factory, accounts, journal, scheduler };
}

function stateHashOf(world: World, day: number): string {
  return computeStateHash([world.province, world.factory], {
    buildId: BUILD_ID,
    schemaVersion: 1,
    seed: Number(MASTER_SEED & 0xffff_ffffn),
    day,
  });
}

function sectionsOf(world: World): SerdeSection[] {
  return [
    serializeEntityStore(world.province),
    serializeEntityStore(world.factory),
    serializeLedgerAccounts(world.accounts),
    serializeLedgerJournal(world.journal),
    serializePrngStreams(MASTER_SEED, world.scheduler.streamsSnapshot()),
  ];
}

describe("TC-0044 kernel state round-trip through the SAV container hook (WBS-002040)", () => {
  it("save → container → load: identical hash, PRNG outputs, images; bit-stable second save", () => {
    const world = buildWorld();
    const storedHash = stateHashOf(world, SAVE_DAY);
    const file = packContainer({
      buildId: BUILD_ID,
      masterSeed: MASTER_SEED,
      saveDay: SAVE_DAY,
      calendar: { year: 2026, month: 12, day: 27 },
      stateHash: storedHash,
      sections: sectionsOf(world),
    });

    // ── load ──
    const parsed = parseContainer(file);
    expect(parsed.masterSeed).toBe(MASTER_SEED);
    expect(parsed.saveDay).toBe(SAVE_DAY);
    expect(parsed.stateHash).toBe(storedHash);
    expect(parsed.sections).toHaveLength(5);
    const byOrder = parsed.sections;
    const province = deserializeEntityStore(PROVINCE, {
      sectionId: entityStoreSectionId("province"),
      schemaVersion: byOrder[0]?.schemaVersion ?? KERNEL_SERDE_SCHEMA_VERSION,
      payload: byOrder[0]?.payload as Uint8Array,
    });
    const factory = deserializeEntityStore(FACTORY, {
      sectionId: entityStoreSectionId("factory"),
      schemaVersion: byOrder[1]?.schemaVersion ?? KERNEL_SERDE_SCHEMA_VERSION,
      payload: byOrder[1]?.payload as Uint8Array,
    });
    const accounts = deserializeLedgerAccounts({ sectionId: LEDGER_ACCOUNTS_SECTION_ID, schemaVersion: byOrder[2]?.schemaVersion ?? 1, payload: byOrder[2]?.payload as Uint8Array });
    const journal = deserializeLedgerJournal({ sectionId: LEDGER_JOURNAL_SECTION_ID, schemaVersion: byOrder[3]?.schemaVersion ?? 1, payload: byOrder[3]?.payload as Uint8Array });
    const prng = deserializePrngStreams({ sectionId: PRNG_STREAMS_SECTION_ID, schemaVersion: byOrder[4]?.schemaVersion ?? 1, payload: byOrder[4]?.payload as Uint8Array });

    // 1 — the FIRST recomputed hash equals the stored hash of the same day
    expect(computeStateHash([province, factory], {
      buildId: BUILD_ID,
      schemaVersion: 1,
      seed: Number(MASTER_SEED & 0xffff_ffffn),
      day: SAVE_DAY,
    })).toBe(storedHash);

    // 2 — restored PRNG streams produce IDENTICAL next outputs (16 words each)
    expect(prng.masterSeed).toBe(MASTER_SEED);
    for (const entry of prng.streams) {
      const live = world.scheduler.streamsSnapshot().find((s) => s.systemCode === entry.systemCode);
      expect(live).toBeDefined();
      const a = PhiloxStream.fromState(entry.state);
      const b = PhiloxStream.fromState((live as { state: Parameters<typeof PhiloxStream.fromState>[0] }).state);
      for (let i = 0; i < 16; i++) expect(a.nextU64()).toBe(b.nextU64());
    }

    // 3 — images, balances, journal records are exact
    expect(province.snapshotState()).toEqual(world.province.snapshotState());
    expect(factory.snapshotState()).toEqual(world.factory.snapshotState());
    const balancesBefore: string[] = [];
    world.accounts.forEachAccountAscending((_id, info) => balancesBefore.push(JSON.stringify(info)));
    const balancesAfter: string[] = [];
    accounts.forEachAccountAscending((_id, info) => balancesAfter.push(JSON.stringify(info)));
    expect(balancesAfter).toEqual(balancesBefore);
    expect(journal.count).toBe(world.journal.count);
    for (let i = 0; i < world.journal.count; i++) {
      expect(journal.recordAt(i)).toEqual(world.journal.recordAt(i));
    }

    // 4 — save → load → save is byte-identical (bit-stable container)
    const secondFile = packContainer({
      buildId: BUILD_ID,
      masterSeed: parsed.masterSeed,
      saveDay: parsed.saveDay,
      calendar: { year: 2026, month: 12, day: 27 },
      stateHash: storedHash,
      sections: [
        serializeEntityStore(province),
        serializeEntityStore(factory),
        serializeLedgerAccounts(accounts),
        serializeLedgerJournal(journal),
        serializePrngStreams(prng.masterSeed, prng.streams),
      ],
    });
    expect(Array.from(secondFile)).toEqual(Array.from(file));
  });

  it("corruption and future versions reject at the boundary with named errors", () => {
    const world = buildWorld();
    const file = packContainer({
      buildId: BUILD_ID,
      masterSeed: MASTER_SEED,
      saveDay: SAVE_DAY,
      calendar: { year: 2026, month: 12, day: 27 },
      stateHash: stateHashOf(world, SAVE_DAY),
      sections: sectionsOf(world),
    });

    // flipped payload byte → payload checksum
    const flipped = file.slice();
    const payloadStart = HEADER_SIZE + 5 * CHUNK_ROW_SIZE;
    flipped[payloadStart + 10] = (flipped[payloadStart + 10] as number) ^ 0xff;
    expect(() => parseContainer(flipped)).toThrow(/ERR_PAYLOAD_CHECKSUM/);

    // flipped header byte → header checksum
    const badHeader = file.slice();
    badHeader[40] = (badHeader[40] as number) ^ 0x01;
    expect(() => parseContainer(badHeader)).toThrow(/ERR_HEADER_CHECKSUM/);

    // future formatVersion → no guessing, no partial open
    const future = file.slice();
    new DataView(future.buffer, future.byteOffset, future.byteLength).setUint32(8, 2, true);
    // re-checksum the tampered header so the version rule is what fires
    new DataView(future.buffer, future.byteOffset, future.byteLength).setUint32(92, fnv1a32(future.subarray(0, 92)), true);
    expect(() => parseContainer(future)).toThrow(/ERR_FUTURE_VERSION/);

    // truncation
    expect(() => parseContainer(file.slice(0, file.length - 7))).toThrow(/ERR_TRUNCATED/);
    expect(() => parseContainer(file.slice(0, 64))).toThrow(/ERR_TRUNCATED|ERR_HEADER_CHECKSUM/);
  });
});
