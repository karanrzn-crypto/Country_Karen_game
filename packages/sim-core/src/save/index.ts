/**
 * packages/sim-core/src/save/index.ts — the STABLE PUBLIC API anchor of
 * the save domain (WBS-004025, AUTO-048, RISK-011; owner SAV/architect).
 *
 * This module is the ONE surface every consumer outside SAV uses to
 * persist and restore a campaign:
 *   - the kernel CommandBus gets the three commands via
 *     api.registerCommands(bus) (the UI path — commands + status view
 *     models only, WBS-004023);
 *   - host tools (autosave policy, the P27 backup rotation, tests) call
 *     save/load/validate DIRECTLY;
 *   - everything below this anchor (header, chunk table, SoA serializer,
 *     compression, checksums, registry, migrations, atomic writer) is
 *     implementation detail and may change inside P04+ WITHOUT touching
 *     this surface (the WBS-004025 planned-risk note, closed).
 *
 * Versioning: SAVE_API_VERSION stamps the surface; a caller that needs a
 * different version is a compile-time break, never a silent
 * reinterpretation (mirrors the kernel API anchor, WBS-002044).
 *
 * What is deliberately NOT here: save-slot UI, autosave scheduling and
 * backup rotation (P27), cloud sync — the anchor is the mechanical
 * save/load/validate surface only.
 *
 * Determinism (CS-05/CS-06): no clocks, no randomness; the slot path is
 * a pure function of (saveDir, slot); point lookups only.
 */
import { atomicWriteFile } from "./atomic-write.ts";
import type { AtomicFileAdapter } from "./atomic-write.ts";
import { registerSaveCommands } from "./commands.ts";
import type {
  SaveCommandRegistration,
  SaveCommandService,
  VerifiedSlot,
} from "./commands.ts";
import { SAVE_SLOT_PATTERN, validateSaveSlotPayload } from "./commands.ts";
import { packSaveContainer, readSaveContainer } from "./container.ts";
import type { LoadedSave, PackSaveOptions, SaveChunkInput, SaveChunkResolver } from "./container.ts";
import type { SaveCodec } from "./compression.ts";
import { SAVE_FORMAT_VERSION } from "./header.ts";
import type { MigrationChain } from "./migrate.ts";
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import type { CommandBus } from "../kernel/commands/bus.ts";
import type { SaveRegistry } from "./registry.ts";

/** The public save API contract version (bumped ONLY with an explicit migration). */
export const SAVE_API_VERSION = 1;

/** The slot file extension (frozen). */
export const SAVE_SLOT_EXTENSION = ".sav";

/**
 * The host file adapter: the atomic-write operations PLUS the read the
 * load/validate paths need. node:fs satisfies this shape directly; the
 * Worker host maps it onto the Origin Private File System; tests inject
 * the fault-injected in-memory double.
 */
export interface SaveFileAdapter extends AtomicFileAdapter {
  /** Read the full bytes of a path (throws on missing paths). */
  readFileSync(path: string): Uint8Array;
}

/** Adapter helper: the registry IS the container's chunk resolver. */
export function saveRegistryResolver(registry: SaveRegistry): SaveChunkResolver {
  return (numericId) => registry.resolveChunk(numericId);
}

/** Everything createSaveApi needs. */
export interface SaveApiDeps {
  /** Base directory of all slot files (created/managed by the host). */
  readonly saveDir: string;
  /** Build identity string — hashed into every written header. */
  readonly buildId: string;
  /** The file adapter (see SaveFileAdapter). */
  readonly adapter: SaveFileAdapter;
  /** Per-chunk codec (null/omitted = a raw, uncompressed save). */
  readonly codec?: SaveCodec | null;
  /** The migration chain for loading older files (optional). */
  readonly migrations?: MigrationChain;
  /** The registry-backed chunk resolver (optional but recommended). */
  readonly resolveChunk?: SaveChunkResolver;
  /** Supported format version (default SAVE_FORMAT_VERSION). */
  readonly supportedFormatVersion?: number;
}

/** The current state image a save serialises (host/kernel supplied). */
export interface SaveImageSource {
  /** Header fields; chunkCount/compression/buildIdHash are computed. */
  readonly header: PackSaveOptions["header"];
  /** The domain chunks to persist (registry-allocated ids). */
  readonly chunks: readonly SaveChunkInput[];
}

/** The consumer of a fully verified image on load (the atomic swap-in). */
export interface SaveImageSink {
  /** Replace the live authoritative state from the verified image. */
  applyImage(save: LoadedSave): void;
}

/** The host wiring the SAV commands need (the UI path, AUTO-048). */
export interface SaveCommandWiring {
  /** Supplies the CURRENT state image when a SAV.save command runs. */
  readonly imageSource: () => SaveImageSource;
  /** Receives the verified image when a SAV.load command runs. */
  readonly sink: SaveImageSink;
}

/** The result of a direct (non-command) save call. */
export interface SaveOutcomeSaved {
  readonly outcome: "saved";
  readonly slot: string;
  readonly byteLength: number;
  readonly chunkCount: number;
  readonly formatVersion: number;
}

/** The result of a direct (non-command) load or validate call. */
export interface SaveOutcomeChecked {
  readonly outcome: "loaded" | "validated";
  readonly slot: string;
  readonly byteLength: number;
  readonly chunkCount: number;
  readonly formatVersion: number;
  readonly migratedFrom: number | null;
}

/**
 * The save/load/validate public surface (WBS-004025 anchor). The three
 * methods are the same operations the commands drive — one code path,
 * two entry styles (command bus vs. direct host call).
 */
export interface SaveApi {
  readonly version: typeof SAVE_API_VERSION;
  /** Pack the source image and atomically write the slot file. */
  save(slot: string, source: SaveImageSource): SaveOutcomeSaved;
  /** Read + fully verify the slot file and atomically swap it into `sink`. */
  load(slot: string, sink: SaveImageSink): SaveOutcomeChecked;
  /** Read + fully verify the slot file — no state change, status only. */
  validate(slot: string): SaveOutcomeChecked;
  /** Register the three SAV commands on a kernel bus (the UI path). */
  registerCommands(bus: CommandBus, wiring: SaveCommandWiring): SaveCommandRegistration;
}

/** The slot file path — a pure function of (saveDir, slot). */
export function slotFilePath(saveDir: string, slot: string): string {
  const base = saveDir.endsWith("/") ? saveDir.slice(0, -1) : saveDir;
  return `${base}/${slot}${SAVE_SLOT_EXTENSION}`;
}

/** Boundary validation of a slot name at the API surface (fail fast). */
function assertSlot(slot: string): void {
  const check = validateSaveSlotPayload({ slot });
  if (!check.ok || typeof slot !== "string" || !SAVE_SLOT_PATTERN.test(slot)) {
    throw new CorruptInputError(
      "ERR_SLOT_NAME",
      `save slot name invalid: ${typeof slot === "string" && !SAVE_SLOT_PATTERN.test(slot) ? `"${slot}" does not match ${SAVE_SLOT_PATTERN.toString()}` : check.ok ? "internal mismatch" : check.reason}`,
    );
  }
}

/**
 * Build the save API. All three operations share one wiring: the
 * container packer/reader (WBS-004015/004018 + the WBS-004020 migration
 * gate), the atomic writer (WBS-004024) and the command registrations
 * (WBS-004023).
 */
export function createSaveApi(deps: SaveApiDeps): SaveApi {
  if (typeof deps.saveDir !== "string" || deps.saveDir.length < 1) {
    throw new CorruptInputError("E-API-DEPS", "saveDir must be a non-empty string");
  }
  if (typeof deps.buildId !== "string" || deps.buildId.length < 1) {
    throw new CorruptInputError("E-API-DEPS", "buildId must be a non-empty string");
  }
  const supported = deps.supportedFormatVersion ?? SAVE_FORMAT_VERSION;
  const codec = deps.codec ?? null;

  /** Read a slot file fully verified, or throw CorruptInputError. */
  const readVerified = (slot: string): { readonly file: Uint8Array; readonly loaded: LoadedSave } => {
    const path = slotFilePath(deps.saveDir, slot);
    if (!deps.adapter.existsSync(path)) {
      throw new CorruptInputError("ERR_SLOT_MISSING", `no save file at "${path}" (slot "${slot}")`);
    }
    let file: Uint8Array;
    try {
      file = deps.adapter.readFileSync(path);
    } catch (error) {
      // a read error is a boundary failure — typed, never a guess
      throw new CorruptInputError("ERR_SLOT_READ", `reading "${path}" failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    // exactOptionalPropertyTypes-safe option assembly: optional deps are
    // spread in ONLY when present (never an explicit undefined)
    const loaded = readSaveContainer(file, {
      supportedFormatVersion: supported,
      codec,
      ...(deps.resolveChunk !== undefined ? { resolveChunk: deps.resolveChunk } : {}),
      ...(deps.migrations !== undefined ? { migrations: deps.migrations } : {}),
    });
    return { file, loaded };
  };

  const serviceFor = (wiring: SaveCommandWiring): SaveCommandService => ({
    verifySlot(slot: string): VerifiedSlot {
      const { file, loaded } = readVerified(slot);
      return {
        byteLength: file.length,
        chunkCount: loaded.header.chunkCount,
        formatVersion: loaded.header.formatVersion,
        migratedFrom: loaded.migration !== undefined ? loaded.header.formatVersion : null,
        image: loaded,
      };
    },
    saveSlot(slot: string) {
      // the current image comes from the host wiring at apply time — the
      // same pack+atomic-write code path as the direct SaveApi.save call
      const source = wiring.imageSource();
      return saveWithSource(slot, source);
    },
    applyVerifiedImage(slot: string, verified: VerifiedSlot): void {
      // the sink runs ONLY after full verification (stage 3 passed in
      // this same pipeline run) — it can never receive a partially
      // verified image (the WBS-004023 risk note, closed)
      void slot;
      wiring.sink.applyImage(verified.image as LoadedSave);
    },
  });

  const saveWithSource = (slot: string, source: SaveImageSource): SaveOutcomeSaved => {
    assertSlot(slot);
    const file = packSaveContainer(source.chunks, {
      buildId: deps.buildId,
      header: source.header,
      codec,
    });
    atomicWriteFile(deps.adapter, slotFilePath(deps.saveDir, slot), file);
    return {
      outcome: "saved",
      slot,
      byteLength: file.length,
      chunkCount: source.chunks.length,
      formatVersion: source.header.formatVersion ?? SAVE_FORMAT_VERSION,
    };
  };

  const api: SaveApi = {
    version: SAVE_API_VERSION,
    save: saveWithSource,
    load(slot: string, sink: SaveImageSink): SaveOutcomeChecked {
      assertSlot(slot);
      const { file, loaded } = readVerified(slot);
      // the sink runs ONLY after full verification — it can never receive
      // a partially verified image (the WBS-004023 risk note, closed)
      sink.applyImage(loaded);
      return {
        outcome: "loaded",
        slot,
        byteLength: file.length,
        chunkCount: loaded.header.chunkCount,
        formatVersion: loaded.header.formatVersion,
        migratedFrom: loaded.migration !== undefined ? loaded.header.formatVersion : null,
      };
    },
    validate(slot: string): SaveOutcomeChecked {
      assertSlot(slot);
      const { file, loaded } = readVerified(slot);
      return {
        outcome: "validated",
        slot,
        byteLength: file.length,
        chunkCount: loaded.header.chunkCount,
        formatVersion: loaded.header.formatVersion,
        migratedFrom: loaded.migration !== undefined ? loaded.header.formatVersion : null,
      };
    },
    registerCommands(bus: CommandBus, wiring: SaveCommandWiring): SaveCommandRegistration {
      return registerSaveCommands(bus, serviceFor(wiring));
    },
  };
  return api;
}

// NOTE: no re-exports here — every public symbol of the anchor surface is
// defined in this file; the underlying module symbols (tempPathFor, the
// command types, …) are already public via their own modules.
