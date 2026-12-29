/**
 * @tst-id TC-0434
 * @tst-layer integration
 * @tst-class C-INT
 * @tst-evidence IT,GR,PT
 * @tst-requirement WBS-008062
 * @tst-wbs WBS-008062, WBS-008039, WBS-008026
 * @tst-owner GEO
 * @tst-status active
 *
 * The save/load round-trip of the GEO records through the SAV container
 * (WBS-008062 acceptance — the integration test of WBS-008039's
 * serializer):
 *
 *  - the two GEO chunks (territory layers + id-mapping ledger) built by
 *    the LEAF geo package's registration factories feed a REAL SAV
 *    registry + SaveApi (root-linked @farmandeh/sim-core, the domain
 *    test-consumption pattern of @farmandeh/test-utils) with the real
 *    deflate-6 codec and the in-memory host file adapter;
 *  - ROUND-TRIP: 4,589 province records (>= the acceptance's 4,500) and
 *    their 3 layer fields survive save -> load with 0 field differences
 *    and an IDENTICAL state hash (kernel FNV-1a-64 over both payloads)
 *    in 10 of 10 runs; the mapping ledger round-trips with 0 field
 *    differences too; two saves of the same state are byte-identical;
 *  - CORRUPTION: a 1-byte corruption of the slot file is detected by
 *    the container's checksums in 10 of 10 seeded cases (CorruptInputError
 *    at the boundary) and the sink NEVER receives a partially verified
 *    image;
 *  - save corruption and recovery SCENARIOS belong to SAV.ST and are
 *    deliberately not modelled here.
 */
import { describe, expect, it } from "vitest";
import { deflateSync, inflateSync } from "node:zlib";
// The SAV anchor, consumed from the root workspace link (the sanctioned
// domain-test pattern — the geo package itself stays a leaf: geo/src
// imports no workspace package; boundary rules cover src only).
import {
  SAVE_API_VERSION,
  createSaveApi,
  saveRegistryResolver,
  slotFilePath,
  type SaveImageSink,
  type SaveImageSource,
} from "@farmandeh/sim-core/src/save/index.ts";
import { SaveRegistry } from "@farmandeh/sim-core/src/save/registry.ts";
import { CorruptInputError } from "@farmandeh/sim-core/src/kernel/errors/taxonomy.ts";
import { fnv1a64Hex, fnv1a64Init, fnv1a64Update } from "@farmandeh/sim-core/src/kernel/hash/stateHash.ts";
import type { SaveCodec } from "@farmandeh/sim-core/src/save/compression.ts";
import { COMPRESSION_DEFLATE } from "@farmandeh/sim-core/src/save/compression.ts";
import type { LoadedSave } from "@farmandeh/sim-core/src/save/container.ts";
import {
  buildMappingChunkRegistration,
  buildTerritoryChunkRegistration,
  serializeMappingLedger,
  serializeTerritoryLayers,
  type GeoChunkRegistration,
  type MappingLedgerState,
} from "../src/serialize.ts";
import { MappingRecordWriter } from "../src/ids.ts";
import type { TerritoryLayerRecord } from "../src/territory-layers.ts";
import { loadProvinces } from "./geo-data-helper.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

const KNOWN_COUNTRIES = [364, 792, 840, 1_000_003, 1_000_017];

/** The spike-recorded deflate-6 codec (host injection, as in TC-0059). */
const deflate6: SaveCodec = {
  method: COMPRESSION_DEFLATE,
  compress: (raw) => deflateSync(raw, { level: 6 }),
  decompress: (stored) => inflateSync(stored),
};

/** The in-memory host file adapter (deterministic, no node:fs). */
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

/** The deterministic geo state under test (the committed 4,589 provinces). */
interface GeoState {
  territory: TerritoryLayerRecord[];
  ledger: MappingLedgerState;
}

function buildGeoState(): GeoState {
  const rng = createSeededPrng(fnv1a32("TC-0434-save-roundtrip"));
  const territory: TerritoryLayerRecord[] = loadProvinces().map((p) => {
    const legal = rng.pick(KNOWN_COUNTRIES);
    const controller = rng.int(10) === 0 ? rng.pick(KNOWN_COUNTRIES) : legal;
    const claimantIds: number[] = [];
    const claimantCount = rng.int(3);
    for (let c = 0; c < claimantCount; c++) {
      const id = rng.pick(KNOWN_COUNTRIES);
      if (!claimantIds.includes(id)) claimantIds.push(id);
    }
    claimantIds.sort((a, b) => a - b);
    return { provinceId: p.properties.neId, legalSovereignId: legal, controllerId: controller, claimantIds };
  });

  const writer = new MappingRecordWriter();
  const appends = [
    writer.append({ gameDay: 1, eventRef: 9001, eventType: "split", predecessorIds: [10], successorIds: [11, 12], shareWeights: [0.6, 0.4], note: "roundtrip split" }),
    writer.append({ gameDay: 2, eventRef: 9002, eventType: "merge", predecessorIds: [12, 3], successorIds: [13], note: "roundtrip balanced merge" }),
    writer.append({ gameDay: 3, eventRef: 9003, eventType: "transfer", predecessorIds: [11], successorIds: [11], note: "roundtrip transfer" }),
  ];
  if (!appends.every((r) => r.ok)) throw new Error("fixture ledger must append cleanly");
  return { territory, ledger: writer.toJSON() };
}

/** The kernel's canonical FNV-1a-64 over both GEO payloads — the state hash. */
function geoStateHash(state: GeoState): string {
  let hash = fnv1a64Init();
  hash = fnv1a64Update(hash, serializeTerritoryLayers(state.territory));
  hash = fnv1a64Update(hash, serializeMappingLedger(state.ledger));
  return fnv1a64Hex(hash);
}

/**
 * The GEO domain host wiring: the registrations of the two chunks + the
 * apply loop a real host runs when the SAV API hands it a verified image.
 */
class GeoDomainHost {
  readonly registry = new SaveRegistry();
  private readonly byNumericId = new Map<number, GeoChunkRegistration>();

  /** The registrations in registry-allocation order (ascending numericId). */
  private readonly numericIds: number[] = [];
  appliedTerritory: readonly TerritoryLayerRecord[] | null = null;
  appliedLedger: MappingLedgerState | null = null;

  constructor(state: GeoState) {
    const territoryReg = buildTerritoryChunkRegistration(
      { territoryLayers: () => state.territory },
      { applyTerritoryLayers: (rows) => (this.appliedTerritory = rows) },
    );
    const mappingReg = buildMappingChunkRegistration(
      { mappingLedger: () => state.ledger },
      { applyMappingLedger: (s) => (this.appliedLedger = s) },
    );
    for (const reg of [territoryReg, mappingReg]) {
      const { numericId } = this.registry.register(reg);
      this.numericIds.push(numericId);
      this.byNumericId.set(numericId, reg);
    }
  }

  /** The current state image (header fields + the two chunk inputs). */
  imageSource(saveDay: number): SaveImageSource {
    const rows = this.numericIds.map((numericId) => {
      const reg = this.byNumericId.get(numericId)!;
      return {
        chunkId: numericId,
        domainCode: reg.domainCode,
        schemaVersion: reg.schemaVersion,
        payload: reg.serialize(),
      };
    });
    return {
      header: {
        scenarioId: 1,
        scenarioVersion: 1,
        seed: 0x5eed_1234n,
        saveDay,
        calendar: { year: 1405, month: 10, day: 9 },
        stateHash: 0n, // the geo state hash is compared by the test itself
        flags: 0,
      },
      chunks: rows,
    };
  }

  /** Apply a verified image chunk by chunk through the registrations. */
  applyImage(save: LoadedSave): void {
    for (const chunk of save.chunks) {
      const reg = this.byNumericId.get(chunk.row.chunkId);
      if (reg === undefined) throw new Error(`no GEO registration for numeric chunk id ${chunk.row.chunkId}`);
      reg.reconstruct(chunk.payload);
    }
  }
}

/** A sink that hands verified images to the domain host (never partial). */
class GeoHostSink implements SaveImageSink {
  private readonly host: GeoDomainHost;
  constructor(host: GeoDomainHost) {
    this.host = host;
  }
  applyImage(save: LoadedSave): void {
    this.host.applyImage(save);
  }
}

describe("TC-0434 GEO save/load round-trip through the SAV container (WBS-008062)", () => {
  it("the geo registrations feed a REAL SAV registry and SaveApi", () => {
    const state = buildGeoState();
    const host = new GeoDomainHost(state);
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({
      saveDir: "/saves",
      buildId: "farmandeh-geo-roundtrip",
      adapter,
      codec: deflate6,
      resolveChunk: saveRegistryResolver(host.registry),
    });
    expect(api.version).toBe(SAVE_API_VERSION);
    const saved = api.save("geo-slot", host.imageSource(7));
    expect(saved.outcome).toBe("saved");
    expect(saved.chunkCount).toBe(2);
    expect(adapter.existsSync(slotFilePath("/saves", "geo-slot"))).toBe(true);
  });

  it("ROUND-TRIP: 4,589 province layer records + ledger survive with 0 field differences and an identical state hash in 10 of 10 runs", () => {
    const state = buildGeoState();
    expect(state.territory.length).toBe(4_589); // >= the acceptance's 4,500
    const expectedHash = geoStateHash(state);

    const host = new GeoDomainHost(state);
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({
      saveDir: "/saves",
      buildId: "farmandeh-geo-roundtrip",
      adapter,
      codec: deflate6,
      resolveChunk: saveRegistryResolver(host.registry),
    });

    let previousFile: Uint8Array | null = null;
    for (let run = 0; run < 10; run++) {
      host.appliedTerritory = null;
      host.appliedLedger = null;
      const slot = `roundtrip-${run}`;
      api.save(slot, host.imageSource(7));

      // byte-stable saves: the same state saves to identical bytes
      const file = adapter.readFileSync(slotFilePath("/saves", slot));
      if (previousFile !== null) {
        expect(Buffer.from(file).equals(Buffer.from(previousFile))).toBe(true);
      }
      previousFile = file;

      const outcome = api.load(slot, new GeoHostSink(host));
      expect(outcome.outcome).toBe("loaded");
      expect(outcome.chunkCount).toBe(2);

      // the applied image is field-identical to the saved state
      expect(host.appliedTerritory).not.toBeNull();
      expect(host.appliedLedger).not.toBeNull();
      expect(host.appliedTerritory!.length).toBe(state.territory.length);
      const sorted = state.territory.slice().sort((a, b) => a.provinceId - b.provinceId);
      for (let i = 0; i < sorted.length; i++) {
        expect(host.appliedTerritory![i]).toEqual(sorted[i]);
      }
      expect(host.appliedLedger!.nextMappingId).toBe(state.ledger.nextMappingId);
      expect(host.appliedLedger!.records).toEqual(state.ledger.records);

      // the state hash of the RELOADED state is identical to the saved one
      const reloadedHash = geoStateHash({
        territory: host.appliedTerritory!.slice(),
        ledger: host.appliedLedger!,
      });
      expect(reloadedHash).toBe(expectedHash);
    }
  });

  it("a 1-byte corruption is detected in 10 of 10 seeded cases and never reaches the sink", () => {
    const state = buildGeoState();
    const host = new GeoDomainHost(state);
    const adapter = new MemoryFileAdapter();
    const api = createSaveApi({
      saveDir: "/saves",
      buildId: "farmandeh-geo-roundtrip",
      adapter,
      codec: deflate6,
      resolveChunk: saveRegistryResolver(host.registry),
    });
    api.save("corrupt-me", host.imageSource(7));
    const path = slotFilePath("/saves", "corrupt-me");

    const rng = createSeededPrng(fnv1a32("TC-0434-corruption-sweep"));
    const probed = new Set<number>();
    for (let run = 0; run < 10; run++) {
      // a distinct byte position per run, deep inside the trailing chunk
      // payload region (never the same offset twice)
      let offset = rng.int(400) + 40;
      while (probed.has(offset)) offset = rng.int(400) + 40;
      probed.add(offset);
      const bytes = adapter.readFileSync(path).slice();
      const index = bytes.length - offset;
      if (index < 32) throw new Error("fixture too small for the corruption sweep");
      bytes[index] = (bytes[index] as number) ^ 0x01;
      adapter.writeFileSync(path, bytes);

      host.appliedTerritory = null;
      expect(() => api.load("corrupt-me", new GeoHostSink(host))).toThrowError(CorruptInputError);
      // the sink NEVER ran — no partially verified image was applied
      expect(host.appliedTerritory).toBeNull();
    }
    expect(probed.size).toBe(10);
  });
});
