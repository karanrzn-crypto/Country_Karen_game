/**
 * packages/sim-core/src/save/migrate.ts — the migration chain RUNNER with
 * ordered pure migrators and the version gate (WBS-004020, spec SAV
 * #container Compatibility / WBS-004005, AUTO-056).
 *
 * The frozen chain contract:
 *   - format upgrades pass ONLY through the chain: an ORDERED sequence of
 *     PURE migrations, each covering EXACTLY ONE version step
 *     v(n) -> v(n+1) — a 5-version chain (v1..v5) has exactly 4 slots
 *     (M1->2, M2->3, M3->4, M4->5); no step covers two hops, no combined
 *     steps, no step is skipped silently;
 *   - migrations run IN MEMORY at load time only — no save file is ever
 *     silently rewritten (the next manual save writes a fresh file in the
 *     current version; the old file stays untouched as the slot's future
 *     rotating backup, per the Compatibility rules);
 *   - a missing slot refuses with ERR_MISSING_MIGRATOR (named slot, the
 *     file never partially opens);
 *   - versions older than the chain start (v1) refuse with
 *     ERR_SAVE_TOO_OLD;
 *   - back-migration officially does not exist: running the chain toward a
 *     LOWER version is a caller bug refused with ERR_MIGRATION_DIRECTION
 *     (the forward-only three-state review lives in header.ts).
 *
 * What a step transforms: the in-memory MigrationImage — the header's
 * migration-owned companions (scenario identity, seed, day, calendar,
 * flags, stateHash) plus the verified chunk payloads and their schema
 * versions. scenarioVersion is NEVER migrated (SCN owns it, ASM-023); a
 * step that returns a changed scenarioVersion violates the contract and
 * the container's load path rejects the image with ERR_SCENARIO_MISMATCH
 * (checked where the header meets the build's installed scenario, not
 * here — this module only carries the field through byte-identical).
 *
 * hashMigrationImage: the canonical deterministic image hash (FNV-1a-64
 * over the canonical encoding below, chunks ascending by
 * (domainCode, chunkId)). A step that changes state re-stamps
 * header.stateHash with exactly this function — the golden museum tests
 * (WBS-004021) compare it against the stored reference hash, and the
 * stateHash itself is EXCLUDED from the hashed encoding (a hash cannot
 * contain itself).
 *
 * Determinism: pure integer/BigInt arithmetic, point Map lookups only (no
 * Map/Set iteration — LINT-DET-ORDER), explicit-comparator sort of a plain
 * array, zero wall-clock and zero Math.random.
 */
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import { fnv1a64Init, fnv1a64Update, fnv1a64Hex } from "../kernel/hash/stateHash.ts";

/** One chunk of the in-memory image a migration step transforms. */
export interface MigrationChunk {
  /** The numeric id the registry allocated (stable within a build). */
  readonly chunkId: number;
  /** Owning domain (3-letter system code string). */
  readonly domainCode: string;
  /** The chunk's data-schema version at the IMAGE's format version. */
  readonly schemaVersion: number;
  /** True when the chunk is derived (deterministically reproducible). */
  readonly derived?: boolean;
  /** The chunk payload (begins with the u32 LE schemaVersion stamp). */
  readonly payload: Uint8Array;
}

/**
 * The header fields a migration step OWNS. scenarioVersion is carried but
 * never migrated (SCN's data); stateHash is re-stamped by every step that
 * changes state, via hashMigrationImage.
 */
export interface MigrationHeader {
  readonly scenarioId: number;
  readonly scenarioVersion: number;
  readonly seed: bigint;
  readonly saveDay: number;
  readonly calendar: { readonly year: number; readonly month: number; readonly day: number };
  readonly flags: number;
  readonly stateHash: bigint;
}

/** The in-memory save image: what the chain migrates, step by step. */
export interface MigrationImage {
  readonly header: MigrationHeader;
  readonly chunks: readonly MigrationChunk[];
}

/**
 * One chain slot: a PURE migration from format version `fromVersion` to
 * exactly `fromVersion + 1` (image in, image out — no I/O, no wall clock,
 * no Math.random; AUTO-050).
 */
export interface MigrationStep {
  /** The version this step migrates FROM (>= 1); TO is fromVersion + 1. */
  readonly fromVersion: number;
  readonly migrate: (image: MigrationImage) => MigrationImage;
}

/** The result of one chain run (the diagnostics the load path reports). */
export interface MigrationRun {
  /** The file's format version when the run started. */
  readonly fromVersion: number;
  /** The version the run migrated to (the reader's supported version). */
  readonly toVersion: number;
  /** The fromVersion of every executed step, in execution order. */
  readonly stepsRun: readonly number[];
  /** The migrated in-memory image (the file on disk stays untouched). */
  readonly image: MigrationImage;
}

function reject(code: string, detail: string): never {
  throw new CorruptInputError(code, detail);
}

function isFunction(value: unknown): value is (image: MigrationImage) => MigrationImage {
  return typeof value === "function";
}

/**
 * The registered migration chain. Construction is FAIL-FAST: every step
 * needs an integer fromVersion >= 1 and a function migrate
 * (ERR_MIGRATION_FIELD), and two steps for the SAME slot refuse with
 * ERR_DUPLICATE_MIGRATOR — a slot has exactly one migrator, never a
 * silent overwrite (the registry's duplicate rule, applied to slots).
 * Gaps are ALLOWED at construction: a build that ships no migrator for a
 * slot refuses at RUN time with ERR_MISSING_MIGRATOR (the named,
 * testable failure of the version gate — locked by WBS-004020's
 * 50/50 missing-step acceptance).
 */
export class MigrationChain {
  private readonly slots: ReadonlyMap<number, MigrationStep>;

  constructor(steps: readonly MigrationStep[]) {
    const slots = new Map<number, MigrationStep>();
    if (!Array.isArray(steps)) {
      reject("ERR_MIGRATION_FIELD", "MigrationChain: steps must be an array of { fromVersion, migrate }");
    }
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i] as MigrationStep | null | undefined;
      if (step === undefined || step === null || typeof step !== "object") {
        reject("ERR_MIGRATION_FIELD", `steps[${i}]: must be { fromVersion, migrate }, got ${String(step)}`);
      }
      const s = step as MigrationStep;
      if (!Number.isInteger(s.fromVersion) || s.fromVersion < 1) {
        reject("ERR_MIGRATION_FIELD", `steps[${i}]: fromVersion must be an integer >= 1 (slot n migrates vN to vN+1), got ${String(s.fromVersion)}`);
      }
      if (!isFunction(s.migrate)) {
        reject("ERR_MIGRATION_FIELD", `steps[${i}] (slot ${String(s.fromVersion)}): migrate must be a pure function (image) => image`);
      }
      if (slots.has(s.fromVersion)) {
        reject(
          "ERR_DUPLICATE_MIGRATOR",
          `slot ${String(s.fromVersion)} (v${String(s.fromVersion)} -> v${String(s.fromVersion + 1)}) is registered twice — one slot has exactly one migrator, re-registering never silently overwrites`,
        );
      }
      slots.set(s.fromVersion, s);
    }
    this.slots = slots;
  }

  /** The migrator of one slot, or undefined when the build ships none. */
  stepFor(fromVersion: number): MigrationStep | undefined {
    return this.slots.get(fromVersion);
  }

  /** Number of registered slots. */
  get size(): number {
    return this.slots.size;
  }
}

/**
 * The version gate: the ordered step list that migrates fromVersion to
 * toVersion. Refuses, with named errors:
 *   - non-integer versions                     (ERR_MIGRATION_FIELD);
 *   - fromVersion < 1 — older than the chain
 *     start v1                                 (ERR_SAVE_TOO_OLD);
 *   - fromVersion > toVersion — back-migration
 *     officially does not exist                (ERR_MIGRATION_DIRECTION);
 *   - any missing slot in [fromVersion, toVersion)
 *                                              (ERR_MISSING_MIGRATOR,
 *                                               naming the first gap).
 * fromVersion === toVersion returns [] (the direct-load path: the chain
 * runs zero steps, by construction not by silence).
 */
export function planMigration(
  fromVersion: number,
  toVersion: number,
  chain: MigrationChain,
): readonly MigrationStep[] {
  if (!Number.isInteger(fromVersion) || !Number.isInteger(toVersion)) {
    reject("ERR_MIGRATION_FIELD", `planMigration: versions must be integers, got from=${String(fromVersion)} to=${String(toVersion)}`);
  }
  if (fromVersion < 1) {
    reject(
      "ERR_SAVE_TOO_OLD",
      `format version ${String(fromVersion)} predates the migration chain start (v1) — rejected with a clear message; the file stays untouched`,
    );
  }
  if (fromVersion > toVersion) {
    reject(
      "ERR_MIGRATION_DIRECTION",
      `asked to migrate v${String(fromVersion)} DOWN to v${String(toVersion)} — back-migration officially does not exist (the chain is forward-only; a newer save only loads in the build that wrote it)`,
    );
  }
  const plan: MigrationStep[] = [];
  for (let slot = fromVersion; slot < toVersion; slot++) {
    const step = chain.stepFor(slot);
    if (step === undefined) {
      reject(
        "ERR_MISSING_MIGRATOR",
        `the migration chain has no migrator for slot ${String(slot)} (v${String(slot)} -> v${String(slot + 1)}) — the file stays untouched; this build cannot load saves older than its chain covers`,
      );
    }
    plan.push(step);
  }
  return plan;
}

/**
 * Run the chain: each planned step exactly once, in slot order, feeding
 * each step the previous step's image. The input image is never mutated
 * (steps are pure — the same image through the same chain is
 * byte-identical, locked by tests); the result carries the executed slot
 * ids for honest load diagnostics.
 */
export function runMigrationChain(
  image: MigrationImage,
  chain: MigrationChain,
  options: { readonly fromVersion: number; readonly toVersion: number },
): MigrationRun {
  const plan = planMigration(options.fromVersion, options.toVersion, chain);
  let current = image;
  const stepsRun: number[] = [];
  for (let i = 0; i < plan.length; i++) {
    const step = plan[i] as MigrationStep;
    current = step.migrate(current);
    stepsRun.push(step.fromVersion);
  }
  return {
    fromVersion: options.fromVersion,
    toVersion: options.toVersion,
    stepsRun,
    image: current,
  };
}

// ── the canonical image hash ─────────────────────────────────────────────

function u16le(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff];
}

function u32le(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
}

function u64le(value: bigint): number[] {
  const out: number[] = [];
  let v = value & 0xffff_ffff_ffff_ffffn;
  for (let i = 0; i < 8; i++) {
    out.push(Number(v & 0xffn));
    v >>= 8n;
  }
  return out;
}

function asciiBytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    out.push(text.charCodeAt(i) & 0xff);
  }
  return out;
}

/**
 * The canonical deterministic hash of a migration image (FNV-1a-64):
 *
 *   header  (stateHash EXCLUDED — a hash never contains itself):
 *     u16 scenarioId, u32 scenarioVersion, u64 seed, i64 saveDay,
 *     u16 calendar.year, u8 month, u8 day, u32 flags
 *   u32 chunkCount
 *   per chunk, ascending by (domainCode, chunkId):
 *     u32 chunkId, u32 schemaVersion, u8 derived, u16 domainCode length,
 *     domainCode bytes, u32 payload length, payload bytes
 *
 * Order-independent over the chunk list's input order (the encoding
 * sorts), sensitive to every payload byte (locked by tests).
 */
export function hashMigrationImage(image: MigrationImage): bigint {
  let h = fnv1a64Init();
  const { header } = image;
  h = fnv1a64Update(h, u16le(header.scenarioId));
  h = fnv1a64Update(h, u32le(header.scenarioVersion));
  h = fnv1a64Update(h, u64le(header.seed));
  h = fnv1a64Update(h, u64le(BigInt(header.saveDay)));
  h = fnv1a64Update(h, u16le(header.calendar.year));
  h = fnv1a64Update(h, [header.calendar.month, header.calendar.day]);
  h = fnv1a64Update(h, u32le(header.flags));
  const ordered = [...image.chunks].sort(
    (a, b) => (a.domainCode < b.domainCode ? -1 : a.domainCode > b.domainCode ? 1 : a.chunkId - b.chunkId),
  );
  h = fnv1a64Update(h, u32le(ordered.length));
  for (const chunk of ordered) {
    h = fnv1a64Update(h, u32le(chunk.chunkId));
    h = fnv1a64Update(h, u32le(chunk.schemaVersion));
    h = fnv1a64Update(h, [chunk.derived === true ? 1 : 0]);
    const domain = asciiBytes(chunk.domainCode);
    h = fnv1a64Update(h, u16le(domain.length));
    h = fnv1a64Update(h, domain);
    h = fnv1a64Update(h, u32le(chunk.payload.length));
    h = fnv1a64Update(h, chunk.payload);
  }
  return h;
}

/** The canonical image hash as 16 lowercase hex chars (fixture manifests). */
export function hashMigrationImageHex(image: MigrationImage): string {
  return fnv1a64Hex(hashMigrationImage(image));
}
