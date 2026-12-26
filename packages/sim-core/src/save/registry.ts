/**
 * packages/sim-core/src/save/registry.ts — the domain-chunk REGISTRY with
 * duplicate-id rejection (WBS-004022, SAV#registry contract WBS-004002).
 *
 * Every domain announces its save chunks through this registry — the
 * registration metadata has EXACTLY 6 mandatory fields (SAV#registry):
 *
 *   1. domainCode      3-letter system code (one of the 40, SYSTEM_CODES)
 *   2. chunkId         unique string ^[A-Z]{3}/[a-z0-9-]+$ (e.g. POP/cohorts),
 *                      unique across the WHOLE registry, even across domains;
 *                      the 3-letter prefix must be the owning domain
 *   3. schemaVersion   u32 >= 1 — the basis of this chunk's migration slots
 *   4. owner           "<domainCode>/<module path>" — who answers for drift
 *   5. migrate         PURE (data, fromVersion) => data — exactly one
 *                      version step; executed only by the chain runner
 *                      (WBS-004020 — this wave stores it, never runs it)
 *   6. checksumScope   "uncompressed-payload" (default) | "compressed-payload"
 *
 * plus the EXECUTION APPENDIX (code, not metadata — SAV#registry): the
 * serialize/reconstruct callback pair, and (SoA families only) the
 * declared SoA layout the generic serializer consumes (WBS-004016).
 *
 * Registration is FAIL-FAST: duplicates, missing fields, malformed ids
 * and unknown domains are rejected at registration time — before any
 * save or load ever runs (ERR_DUPLICATE_CHUNK_ID et al.; "inconsistent
 * ids, silent domain overwrite" is the named risk this kills).
 *
 * The registry is ALSO the numeric-id allocator: every registered chunk
 * gets a stable u32 (sequential, never reused) that the container's
 * chunk table carries. Domains register in a fixed order at startup, so
 * the mapping is stable within and across runs of the same build.
 */
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import { SYSTEM_CODES } from "../kernel/schema.ts";
import type { SoaColumnDecl } from "./soa.ts";

/** The checksum scope of a chunk (registry field 6, SAV#registry). */
export type SaveChecksumScope = "uncompressed-payload" | "compressed-payload";

/** The pure one-step migration hook (registry field 5; run by WBS-004020). */
export type SaveMigrateHook = (data: Uint8Array, fromVersion: number) => Uint8Array;

/** One domain registration — the 6 mandatory fields + the code appendix. */
export interface SaveChunkRegistration {
  /** Field 1: owning domain (3-letter system code). */
  readonly domainCode: string;
  /** Field 2: unique chunk id, ^[A-Z]{3}/[a-z0-9-]+$, prefix = domainCode. */
  readonly chunkId: string;
  /** Field 3: this chunk's data-schema version (u32 >= 1). */
  readonly schemaVersion: number;
  /** Field 4: "<domainCode>/<module path>" — the accountable owner. */
  readonly owner: string;
  /** Field 5: pure one-step migrator (stored here; the chain runner owns it). */
  readonly migrate: SaveMigrateHook;
  /** Field 6: checksum scope (default uncompressed-payload). */
  readonly checksumScope: SaveChecksumScope;
  // ── execution appendix (code, not metadata) ──
  /** Produce this chunk's canonical payload (stamped with schemaVersion). */
  readonly serialize: () => Uint8Array;
  /** Rebuild the domain's in-memory state from a verified payload. */
  readonly reconstruct: (payload: Uint8Array) => void;
  /** SoA families only: the declared layout (WBS-004016). */
  readonly soaLayout?: readonly SoaColumnDecl[];
  /**
   * The content-inventory DERIVED flag (SAV#content-inventory: every row
   * carries owner + flag): true when the chunk is deterministically
   * reproducible from base chunks — the only repairable class (P27). The
   * container reader cross-checks it against the table row so a flipped
   * flag bit is corruption, not policy drift.
   */
  readonly derived?: boolean;
}

/** A registered chunk, as the registry exposes it. */
export interface RegisteredSaveChunk extends SaveChunkRegistration {
  /** The stable numeric id the container's chunk table carries. */
  readonly numericId: number;
}

const CHUNK_ID_PATTERN = /^[A-Z]{3}\/[a-z0-9-]+$/;

function reject(code: string, detail: string): never {
  throw new CorruptInputError(code, detail);
}

function isFunction(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === "function";
}

/** Validate one registration against the 6-field contract (fail-fast). */
function validateRegistration(reg: SaveChunkRegistration): void {
  const MANDATORY: readonly (keyof SaveChunkRegistration)[] = [
    "domainCode",
    "chunkId",
    "schemaVersion",
    "owner",
    "migrate",
    "checksumScope",
    "serialize",
    "reconstruct",
  ];
  for (const field of MANDATORY) {
    if ((reg as unknown as Record<string, unknown>)[field as string] === undefined) {
      reject(
        "ERR_MISSING_FIELD",
        `registration of ${JSON.stringify(reg.chunkId ?? "<unidentified>")}: mandatory field "${field}" is missing — the 6-field contract plus the serialize/reconstruct appendix never registers partially`,
      );
    }
  }
  if (typeof reg.domainCode !== "string" || !(SYSTEM_CODES as readonly string[]).includes(reg.domainCode)) {
    reject(
      "ERR_DOMAIN_CODE",
      `registration of ${JSON.stringify(reg.chunkId)}: domainCode ${JSON.stringify(reg.domainCode)} is not one of the 40 registered system codes`,
    );
  }
  if (typeof reg.chunkId !== "string" || !CHUNK_ID_PATTERN.test(reg.chunkId)) {
    reject(
      "ERR_CHUNK_ID_PATTERN",
      `chunkId ${JSON.stringify(reg.chunkId)} does not match ^[A-Z]{3}/[a-z0-9-]+$ (e.g. "POP/cohorts")`,
    );
  }
  if (!reg.chunkId.startsWith(`${reg.domainCode}/`)) {
    reject(
      "ERR_CHUNK_ID_PATTERN",
      `chunkId ${JSON.stringify(reg.chunkId)} must live in its owner's namespace ("${reg.domainCode}/…") — a domain never registers under another domain's prefix`,
    );
  }
  if (!Number.isInteger(reg.schemaVersion) || reg.schemaVersion < 1 || reg.schemaVersion > 0xffff_ffff) {
    reject(
      "ERR_REGISTRATION_FIELD",
      `registration of ${JSON.stringify(reg.chunkId)}: schemaVersion must be a u32 >= 1, got ${String(reg.schemaVersion)}`,
    );
  }
  if (typeof reg.owner !== "string" || !reg.owner.startsWith(`${reg.domainCode}/`) || reg.owner.length <= reg.domainCode.length + 1) {
    reject(
      "ERR_REGISTRATION_FIELD",
      `registration of ${JSON.stringify(reg.chunkId)}: owner must be "<domainCode>/<module path>", got ${JSON.stringify(reg.owner)}`,
    );
  }
  if (reg.checksumScope !== "uncompressed-payload" && reg.checksumScope !== "compressed-payload") {
    reject(
      "ERR_REGISTRATION_FIELD",
      `registration of ${JSON.stringify(reg.chunkId)}: checksumScope must be "uncompressed-payload" or "compressed-payload", got ${JSON.stringify(reg.checksumScope)}`,
    );
  }
  if (!isFunction(reg.migrate)) {
    reject(
      "ERR_REGISTRATION_FIELD",
      `registration of ${JSON.stringify(reg.chunkId)}: migrate must be a pure function (data, fromVersion) => data`,
    );
  }
  if (!isFunction(reg.serialize) || !isFunction(reg.reconstruct)) {
    reject(
      "ERR_MISSING_FIELD",
      `registration of ${JSON.stringify(reg.chunkId)}: the execution appendix (serialize + reconstruct callbacks) is mandatory`,
    );
  }
  if (reg.soaLayout !== undefined) {
    if (!Array.isArray(reg.soaLayout) || reg.soaLayout.length === 0) {
      reject(
        "ERR_REGISTRATION_FIELD",
        `registration of ${JSON.stringify(reg.chunkId)}: soaLayout, when present, is a non-empty declared column list`,
      );
    }
    for (let i = 0; i < reg.soaLayout.length; i++) {
      const column = reg.soaLayout[i] as SoaColumnDecl | undefined;
      if (column === undefined || typeof column.name !== "string" || typeof column.kind !== "string") {
        reject(
          "ERR_REGISTRATION_FIELD",
          `registration of ${JSON.stringify(reg.chunkId)}: soaLayout[${i}] must be { name, kind }`,
        );
      }
    }
  }
}

/**
 * The fail-fast domain-chunk registry. Point lookups only (Map/Set
 * iteration is forbidden in the sim core — LINT-DET-ORDER); the listing
 * is maintained as a sorted array.
 */
export class SaveRegistry {
  private readonly byChunkId = new Map<string, RegisteredSaveChunk>();
  private readonly byNumeric: RegisteredSaveChunk[] = [];
  private readonly sortedListing: RegisteredSaveChunk[] = [];

  /** Number of registered chunks. */
  get size(): number {
    return this.byNumeric.length;
  }

  /**
   * Register one domain chunk. Returns its allocated numeric id
   * (sequential from 1, never reused). Rejects — at registration time —
   * duplicates (ERR_DUPLICATE_CHUNK_ID, even from another domain),
   * missing fields (ERR_MISSING_FIELD), malformed chunk ids
   * (ERR_CHUNK_ID_PATTERN), unknown domains (ERR_DOMAIN_CODE) and
   * malformed field values (ERR_REGISTRATION_FIELD).
   */
  register(reg: SaveChunkRegistration): { readonly numericId: number } {
    // The duplicate rule is the FIRST gate: re-registering an existing
    // chunk id — even from another domain, even alongside other field
    // problems — rejects with ERR_DUPLICATE_CHUNK_ID and never silently
    // overwrites (SAV#registry uniqueness rule).
    if (typeof reg.chunkId === "string" && this.byChunkId.has(reg.chunkId)) {
      reject(
        "ERR_DUPLICATE_CHUNK_ID",
        `chunk id ${JSON.stringify(reg.chunkId)} is already registered (owner ${JSON.stringify(this.byChunkId.get(reg.chunkId)?.owner)}) — re-registering a chunk, even from another domain, never silently overwrites`,
      );
    }
    validateRegistration(reg);
    const numericId = this.byNumeric.length + 1;
    const entry: RegisteredSaveChunk = { ...reg, numericId };
    this.byChunkId.set(reg.chunkId, entry);
    this.byNumeric.push(entry);
    // keep the listing sorted by chunk id (binary insert — no re-sort churn)
    let lo = 0;
    let hi = this.sortedListing.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (((this.sortedListing[mid] as RegisteredSaveChunk).chunkId as string) < reg.chunkId) lo = mid + 1;
      else hi = mid;
    }
    this.sortedListing.splice(lo, 0, entry);
    return { numericId };
  }

  /** Point lookup by the string chunk id. */
  get(chunkId: string): RegisteredSaveChunk | undefined {
    return this.byChunkId.get(chunkId);
  }

  /** Point lookup by the numeric id the container carries (1-based). */
  byNumericId(numericId: number): RegisteredSaveChunk | undefined {
    return numericId >= 1 && numericId <= this.byNumeric.length
      ? (this.byNumeric[numericId - 1] as RegisteredSaveChunk)
      : undefined;
  }

  /**
   * All registrations ASCENDING BY chunk id (the registry identity —
   * deterministic regardless of registration order). A frozen copy.
   */
  list(): readonly RegisteredSaveChunk[] {
    return Object.freeze(this.sortedListing.slice());
  }

  /**
   * The container reader's chunk resolver: numeric id -> owner domain,
   * checksum scope and derived flag (the load path's authority for
   * routing, verification and repair policy). Undefined for unknown
   * numeric ids.
   */
  resolveChunk(
    numericId: number,
  ): { readonly domainCode: string; readonly checksumScope: SaveChecksumScope; readonly derived?: boolean } | undefined {
    const entry = this.byNumericId(numericId);
    return entry === undefined
      ? undefined
      : { domainCode: entry.domainCode, checksumScope: entry.checksumScope, derived: entry.derived === true };
  }
}
