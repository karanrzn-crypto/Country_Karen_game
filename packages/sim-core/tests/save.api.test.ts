/**
 * @tst-id TC-0059
 * @tst-layer integration
 * @tst-class C-INT
 * @tst-evidence UT,IT
 * @tst-requirement WBS-004025
 * @tst-wbs WBS-004025, WBS-004023, WBS-004024
 * @tst-owner SAV
 * @tst-status active
 *
 * The save/load public API anchor (WBS-004025) — the COMBINED suite that
 * wires all three dependencies into one CI run:
 *   1. the container block (WBS-004015/004018/004020 — pack, verify,
 *      migrate) through a real registry,
 *   2. the atomic writer (WBS-004024) over the real packer output,
 *   3. the three commands (WBS-004023) on a real kernel CommandBus.
 *
 * What is proven END TO END here (not in the unit suites):
 *  - save -> validate -> load round trip through the anchor: the loaded
 *    image is byte-identical to the saved chunks and the header fields
 *    survive (with a REAL deflate-6 codec);
 *  - the load path applies ONLY fully verified images — a corrupted file
 *    (single-bit flip) rejects at the boundary and the sink NEVER runs;
 *  - the same operations through the COMMAND BUS produce the same files
 *    and status view models (one code path, two entry styles);
 *  - API boundary typing: bad slot names reject with ERR_SLOT_NAME,
 *    missing deps reject with E-API-DEPS;
 *  - SAVE_API_VERSION is stamped and readable by consumers.
 */
import { describe, expect, it } from "vitest";
import { deflateSync, inflateSync } from "node:zlib";
import { CommandBus } from "../src/kernel/commands/bus.ts";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";
import { CorruptInputError } from "../src/kernel/errors/taxonomy.ts";
import { SaveRegistry } from "../src/save/registry.ts";
import { packSaveContainer } from "../src/save/container.ts";
import type { LoadedSave } from "../src/save/container.ts";
import { COMPRESSION_DEFLATE } from "../src/save/compression.ts";
import type { SaveCodec } from "../src/save/compression.ts";
import { SAVE_FORMAT_VERSION } from "../src/save/header.ts";
import {
  SAVE_API_VERSION,
  createSaveApi,
  saveRegistryResolver,
  slotFilePath,
} from "../src/save/index.ts";
import type { SaveImageSink } from "../src/save/index.ts";

/** The spike-recorded deflate-6 codec (host injection, as in TC-0052). */
const deflate6: SaveCodec = {
  method: COMPRESSION_DEFLATE,
  compress: (raw) => deflateSync(raw, { level: 6 }),
  decompress: (stored) => inflateSync(stored),
};

/** The in-memory host file adapter (deterministic, no node:fs in sim-core). */
class MemoryFileAdapter {
  readonly files = new Map<string, Uint8Array>();
  writeFileSync(path: string, data: Uint8Array): void {
    this.files.set(path, new Uint8Array(data));
  }
  flushFileSync(): void {
    /* in-memory: buffers are always durable */
  }
  renameSync(from: string, to: string): void {
    const data = this.files.get(from);
    if (data === undefined) throw new Error(`ENOENT: ${from}`);
    this.files.delete(from);
    this.files.set(to, data);
  }
  unlinkSync(path: string): void {
    this.files.delete(path);
  }
  existsSync(path: string): boolean {
    return this.files.has(path);
  }
  readFileSync(path: string): Uint8Array {
    const data = this.files.get(path);
    if (data === undefined) throw new Error(`ENOENT: ${path}`);
    return data;
  }
}

/** Stamp a u32 LE schemaVersion onto a payload (the chunk contract). */
function stamped(schemaVersion: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + body.length);
  new DataView(out.buffer).setUint32(0, schemaVersion, true);
  out.set(body, 4);
  return out;
}

/** Build the test registry: two real domain chunks. */
function buildRegistry(): SaveRegistry {
  const registry = new SaveRegistry();
  registry.register({
    domainCode: "KRN",
    chunkId: "KRN/ledger-accounts",
    schemaVersion: 1,
    owner: "KRN/ledger",
    checksumScope: "uncompressed-payload",
    migrate: (data) => data,
    serialize: () => new Uint8Array(0),
    reconstruct: () => undefined,
  });
  registry.register({
    domainCode: "GEO",
    chunkId: "GEO/provinces",
    schemaVersion: 2,
    owner: "GEO/province",
    checksumScope: "uncompressed-payload",
    migrate: (data) => data,
    serialize: () => new Uint8Array(0),
    reconstruct: () => undefined,
  });
  return registry;
}

/** The current state image the host serialises (deterministic bytes). */
function imageSourceOf(saveDay: number) {
  const world = new Uint8Array(2048);
  for (let i = 0; i < world.length; i++) world[i] = (i * 7 + saveDay) % 256;
  return {
    header: {
      scenarioId: 1,
      scenarioVersion: 4,
      seed: 0x5eed_1234n,
      saveDay,
      calendar: { year: 1405, month: 10, day: 6 },
      stateHash: 0x1234_5678_9abc_def0n,
      flags: 0,
    },
    chunks: [
      {
        chunkId: 1, // KRN/ledger-accounts (registry allocation order)
        domainCode: "KRN",
        schemaVersion: 1,
        payload: stamped(1, new Uint8Array([9, 8, 7, 6])),
      },
      {
        chunkId: 2, // GEO/provinces
        domainCode: "GEO",
        schemaVersion: 2,
        payload: stamped(2, world),
      },
    ],
  };
}

/** A sink that captures the applied image (the live-state swap-in double). */
class CapturingSink implements SaveImageSink {
  applied: LoadedSave[] = [];
  applyImage(save: LoadedSave): void {
    this.applied.push(save);
  }
  get callCount(): number {
    return this.applied.length;
  }
}

describe("TC-0059 save/load public API anchor (WBS-004025)", () => {
  it("SAVE_API_VERSION is stamped and the slot path is a pure function", () => {
    expect(SAVE_API_VERSION).toBe(1);
    expect(slotFilePath("/saves", "main")).toBe("/saves/main.sav");
    expect(slotFilePath("/saves/", "main")).toBe("/saves/main.sav");
    expect(slotFilePath("saves", "a")).toBe("saves/a.sav");
  });

  it("save -> validate -> load round trip through the anchor (real codec)", () => {
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({
      saveDir: "/saves",
      buildId: "farmandeh-test-build",
      adapter,
      codec: deflate6,
      resolveChunk: saveRegistryResolver(buildRegistry()),
    });
    expect(api.version).toBe(SAVE_API_VERSION);

    const source = imageSourceOf(42);
    const saved = api.save("campaign", source);
    expect(saved.outcome).toBe("saved");
    expect(saved.slot).toBe("campaign");
    expect(saved.chunkCount).toBe(2);
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.byteLength).toBeGreaterThan(0);
    // the file landed at the canonical path, atomically
    const path = slotFilePath("/saves", "campaign");
    expect(adapter.existsSync(path)).toBe(true);
    expect(adapter.readFileSync(path).length).toBe(saved.byteLength);

    const validated = api.validate("campaign");
    expect(validated.outcome).toBe("validated");
    expect(validated.chunkCount).toBe(2);
    expect(validated.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(validated.migratedFrom).toBeNull();
    expect(validated.byteLength).toBe(saved.byteLength);

    const sink = new CapturingSink();
    const loaded = api.load("campaign", sink);
    expect(loaded.outcome).toBe("loaded");
    expect(loaded.chunkCount).toBe(2);
    expect(loaded.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(sink.callCount).toBe(1);
    const image = sink.applied[0] as LoadedSave;
    // header survives
    expect(image.header.saveDay).toBe(42);
    expect(image.header.seed).toBe(0x5eed_1234n);
    expect(image.header.scenarioId).toBe(1);
    // chunks survive byte-for-byte (decompressed, verified)
    expect(image.chunks).toHaveLength(2);
    const geo = image.chunks.find((c) => c.domainCode === "GEO");
    const krn = image.chunks.find((c) => c.domainCode === "KRN");
    expect(geo?.payload).toEqual(source.chunks[1]?.payload);
    expect(krn?.payload).toEqual(source.chunks[0]?.payload);
  });

  it("two saves of the same state are byte-identical (atomic writer, deterministic pack)", () => {
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({
      saveDir: "/saves",
      buildId: "farmandeh-test-build",
      adapter,
      codec: deflate6,
      resolveChunk: saveRegistryResolver(buildRegistry()),
    });
    api.save("slot-a", imageSourceOf(7));
    api.save("slot-b", imageSourceOf(7));
    expect(adapter.readFileSync(slotFilePath("/saves", "slot-a"))).toEqual(
      adapter.readFileSync(slotFilePath("/saves", "slot-b")),
    );
  });

  it("load applies ONLY fully verified images — a corrupted file never reaches the sink", () => {
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({
      saveDir: "/saves",
      buildId: "farmandeh-test-build",
      adapter,
      codec: deflate6,
      resolveChunk: saveRegistryResolver(buildRegistry()),
    });
    api.save("campaign", imageSourceOf(42));
    const path = slotFilePath("/saves", "campaign");
    // single-bit flip deep inside the GEO payload
    const bytes = adapter.readFileSync(path).slice();
    const flipIndex = bytes.length - 10;
    if (flipIndex < 0) throw new Error("fixture too small");
    bytes[flipIndex] = (bytes[flipIndex] as number) ^ 0x01;
    adapter.writeFileSync(path, bytes);
    const sink = new CapturingSink();
    expect(() => api.load("campaign", sink)).toThrowError(CorruptInputError);
    expect(sink.callCount).toBe(0);
    // validate rejects the same file the same way
    expect(() => api.validate("campaign")).toThrowError(CorruptInputError);
  });

  it("load of a missing slot is a typed boundary rejection, never a silent default", () => {
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({ saveDir: "/saves", buildId: "b", adapter });
    const sink = new CapturingSink();
    expect(() => api.load("ghost", sink)).toThrowError(/ERR_SLOT_MISSING/);
    expect(() => api.validate("ghost")).toThrowError(/ERR_SLOT_MISSING/);
    expect(sink.callCount).toBe(0);
  });

  it("the command bus drives the same code path: save, load and validate via commands", () => {
    const adapter = new MemoryFileAdapter();
    const registry = buildRegistry();
    const api = createSaveApi({
      saveDir: "/saves",
      buildId: "farmandeh-test-build",
      adapter,
      codec: deflate6,
      resolveChunk: saveRegistryResolver(registry),
    });
    const bus = new CommandBus(DEFAULT_KERNEL_TUNABLES);
    const source = imageSourceOf(100);
    const sink = new CapturingSink();
    const reg = api.registerCommands(bus, {
      imageSource: () => source,
      sink,
    });

    // SAV.save — executed, file written, status recorded
    const saveResult = bus.runCommand({
      commandId: 1, type: "SAV.save", issuerKind: "player", issuerEntityId: 0,
      issuedDay: 5, scheduledDay: 5, priority: 0, targets: [],
      payload: { slot: "via-command" }, causeRef: "",
    });
    expect(saveResult.status).toBe("executed");
    const path = slotFilePath("/saves", "via-command");
    expect(adapter.existsSync(path)).toBe(true);
    expect(reg.statuses.statusOf(1)?.outcome).toBe("saved");
    expect(reg.statuses.statusOf(1)?.slot).toBe("via-command");

    // SAV.validate — status only, sink untouched
    const validateResult = bus.runCommand({
      commandId: 2, type: "SAV.validate", issuerKind: "player", issuerEntityId: 0,
      issuedDay: 5, scheduledDay: 5, priority: 0, targets: [],
      payload: { slot: "via-command" }, causeRef: "",
    });
    expect(validateResult.status).toBe("executed");
    expect(reg.statuses.statusOf(2)?.outcome).toBe("validated");
    expect(sink.callCount).toBe(0);

    // SAV.load — verified image applied to the sink
    const loadResult = bus.runCommand({
      commandId: 3, type: "SAV.load", issuerKind: "player", issuerEntityId: 0,
      issuedDay: 5, scheduledDay: 5, priority: 0, targets: [],
      payload: { slot: "via-command" }, causeRef: "",
    });
    expect(loadResult.status).toBe("executed");
    expect(reg.statuses.statusOf(3)?.outcome).toBe("loaded");
    expect(sink.callCount).toBe(1);
    expect((sink.applied[0] as LoadedSave).header.saveDay).toBe(100);

    // malformed payload through the bus — the typed stage-1 rejection
    const bad = bus.runCommand({
      commandId: 4, type: "SAV.load", issuerKind: "player", issuerEntityId: 0,
      issuedDay: 5, scheduledDay: 5, priority: 0, targets: [],
      payload: { slot: "../escape" }, causeRef: "",
    });
    expect(bad.status).toBe("rejected");
    expect(bad.stage).toBe(1);
    expect(bad.code).toBe("R-SCHEMA-FIELD");
    expect(sink.callCount).toBe(1); // unchanged — nothing applied

    // missing slot through the bus — the typed stage-3 rejection
    const missing = bus.runCommand({
      commandId: 5, type: "SAV.load", issuerKind: "player", issuerEntityId: 0,
      issuedDay: 5, scheduledDay: 5, priority: 0, targets: [],
      payload: { slot: "ghost" }, causeRef: "",
    });
    expect(missing.status).toBe("rejected");
    expect(missing.stage).toBe(3);
    expect(missing.code).toBe("R-PRE-STATE");
    expect(sink.callCount).toBe(1); // still unchanged
  });

  it("API boundary: malformed slot names and deps reject with typed errors", () => {
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({ saveDir: "/saves", buildId: "b", adapter });
    expect(() => api.save("../escape", imageSourceOf(1))).toThrowError(/ERR_SLOT_NAME/);
    expect(() => api.validate("with space")).toThrowError(/ERR_SLOT_NAME/);
    expect(() => api.load("", new CapturingSink())).toThrowError(/ERR_SLOT_NAME/);
    expect(() => createSaveApi({ saveDir: "", buildId: "b", adapter })).toThrowError(/E-API-DEPS/);
    expect(() => createSaveApi({ saveDir: "/s", buildId: "", adapter })).toThrowError(/E-API-DEPS/);
  });

  it("the registry resolver routes unknown numeric ids to refusal (wired, not bypassed)", () => {
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({
      saveDir: "/saves",
      buildId: "b",
      adapter,
      resolveChunk: saveRegistryResolver(buildRegistry()),
    });
    // hand-pack a file whose chunk id 99 is NOT registered: the packer
    // accepts any known-domain chunk, but the READER with the registry
    // resolver refuses unregistered ids (ERR_CHUNK_DOMAIN) — the anchor
    // wires the registry into the load path, it cannot be bypassed
    const file = packSaveContainer(
      [{ chunkId: 99, domainCode: "KRN", schemaVersion: 1, payload: stamped(1, new Uint8Array([1])) }],
      { buildId: "b", header: imageSourceOf(1).header },
    );
    adapter.writeFileSync(slotFilePath("/saves", "rogue"), file);
    expect(() => api.load("rogue", new CapturingSink())).toThrowError(/ERR_CHUNK_DOMAIN/);
  });
});
