/**
 * serialize.ts — the byte-stable GEO payload serializer (WBS-008039).
 *
 * Serialises and deserialises the MUTABLE geo state — the per-province
 * territory layer records and the append-only id-mapping ledger — into
 * the SAV chunk payload shape:
 *
 *   u32 LE   payload version (the frozen version field of this record
 *            family — every serialized payload carries it, 100%)
 *   bytes    UTF-8 JSON body (canonical, fixed key order)
 *
 * This mirrors the SAV chunk contract (the registry's schemaVersion stamp
 * + payload layout, ADR-0006 / knw.ts pattern) WITHOUT importing SAV:
 * the geo package is a leaf (ADR-0002 matrix, geo -> none), so this
 * module exposes
 *
 *   - serializeTerritoryLayers / deserializeTerritoryLayers — the
 *     per-province legal/controller/claimant layers (WBS-008026 records);
 *   - serializeMappingLedger / deserializeMappingLedger — the split /
 *     merge / transfer lifecycle ledger (WBS-008017 records);
 *   - buildTerritoryChunkRegistration / buildMappingChunkRegistration —
 *     STRUCTURALLY SAV-COMPATIBLE chunk registrations (the six mandatory
 *     registry fields + the serialize/reconstruct appendix) that the SAV
 *     composition layer or a host can hand to a real SaveRegistry as-is.
 *     Storage encoding, the container and migrations belong to SAV.
 *
 * Round-trip contract (the acceptance):
 *   deserialize(serialize(state)) re-validates every record through the
 *   existing gates (validateTerritoryBatch / checkMappingConsistency)
 *   and returns the identical state with 0 field differences. The
 *   territory payload's canonical form is ASCENDING provinceId, so two
 *   serialisations of the same state are byte-identical regardless of
 *   the caller's in-memory order.
 *
 * Decoding an UNKNOWN version is the typed GEO-SER-VERSION-UNKNOWN
 * refusal — a foreign-version payload is never silently reinterpreted
 * (the schema gate's contract, schema.ts).
 *
 * Determinism: pure functions of the input — no clock, no entropy, no
 * Map/Set iteration; JSON.stringify over fixed-order object literals is
 * byte-stable for the same state (LINT-DET-DATE/RAND/ORDER).
 */
import {
  validateTerritoryBatch,
  type TerritoryLayerRecord,
  type TerritoryValidationOptions,
} from "./territory-layers.ts";
import { checkMappingConsistency, type MappingRecord } from "./ids.ts";

// ---------------------------------------------------------------------------
// The version fields (the acceptance's "version field present in 100%")
// ---------------------------------------------------------------------------

/** The territory-layers payload version (u32 LE prefix of every payload). */
export const TERRITORY_LAYERS_PAYLOAD_VERSION = 1;

/** The id-mapping ledger payload version (u32 LE prefix of every payload). */
export const MAPPING_LEDGER_PAYLOAD_VERSION = 1;

/** The registry chunk ids (the SAV ^[A-Z]{3}/[a-z0-9-]+$ namespace). */
export const GEO_TERRITORY_CHUNK_ID = "GEO/territory-layers";
export const GEO_MAPPING_CHUNK_ID = "GEO/id-mapping";

// ---------------------------------------------------------------------------
// Typed errors
// ---------------------------------------------------------------------------

export type SerializeErrorCode =
  | "GEO-SER-TRUNCATED"
  | "GEO-SER-VERSION-UNKNOWN"
  | "GEO-SER-BODY-INVALID"
  | "GEO-SER-RECORD-INVALID"
  | "GEO-SER-LEDGER-INVALID";

export interface SerializeError {
  code: SerializeErrorCode;
  detail: string;
}

export type SerializeResult<T> = { ok: true; value: T } | { ok: false; error: SerializeError };

function serError(code: SerializeErrorCode, detail: string): SerializeError {
  return { code, detail };
}

// ---------------------------------------------------------------------------
// The payload envelope (u32 LE version + UTF-8 JSON body)
// ---------------------------------------------------------------------------

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: true });

function stampVersion(version: number, bodyText: string): Uint8Array {
  const body = ENCODER.encode(bodyText);
  const out = new Uint8Array(4 + body.length);
  new DataView(out.buffer).setUint32(0, version, true);
  out.set(body, 4);
  return out;
}

function readEnvelope(payload: Uint8Array, expectedVersion: number): SerializeResult<string> {
  if (payload.length < 4) {
    return { ok: false, error: serError("GEO-SER-TRUNCATED", `payload is ${payload.length} bytes — the 4-byte version prefix alone needs 4`) };
  }
  const version = new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, true);
  if (version !== expectedVersion) {
    return {
      ok: false,
      error: serError(
        "GEO-SER-VERSION-UNKNOWN",
        `payload version ${version} is not the frozen version ${expectedVersion} — refusing to decode a foreign-version payload`,
      ),
    };
  }
  try {
    return { ok: true, value: DECODER.decode(payload.subarray(4)) };
  } catch (error) {
    return { ok: false, error: serError("GEO-SER-BODY-INVALID", `payload body is not valid UTF-8: ${error instanceof Error ? error.message : String(error)}`) };
  }
}

function parseJsonObject(bodyText: string): SerializeResult<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch (error) {
    return { ok: false, error: serError("GEO-SER-BODY-INVALID", `payload body is not valid JSON: ${error instanceof Error ? error.message : String(error)}`) };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: serError("GEO-SER-BODY-INVALID", "payload body is not a JSON object") };
  }
  return { ok: true, value: parsed as Record<string, unknown> };
}

// ---------------------------------------------------------------------------
// Territory layers payload
// ---------------------------------------------------------------------------

/** The serialised form of one territory layer record (fixed key order). */
interface TerritoryRow {
  provinceId: number;
  legalSovereignId: number | null;
  controllerId: number | null;
  claimantIds: number[];
}

/**
 * Serialise the per-province territory layers into the versioned payload.
 * The canonical form is ASCENDING provinceId (sort here), so the same
 * state always serialises to the identical bytes.
 */
export function serializeTerritoryLayers(records: readonly TerritoryLayerRecord[]): Uint8Array {
  const rows: TerritoryRow[] = records
    .slice()
    .sort((a, b) => a.provinceId - b.provinceId)
    .map((r) => ({
      provinceId: r.provinceId,
      legalSovereignId: r.legalSovereignId,
      controllerId: r.controllerId,
      claimantIds: r.claimantIds.slice(),
    }));
  return stampVersion(
    TERRITORY_LAYERS_PAYLOAD_VERSION,
    JSON.stringify({ records: rows }),
  );
}

/**
 * Deserialize a territory-layers payload. Every row is re-validated
 * through the WBS-008026 gate (validateTerritoryBatch — all-or-nothing,
 * duplicate provinceIds refused); the returned records are the payload's
 * ascending canonical order.
 */
export function deserializeTerritoryLayers(
  payload: Uint8Array,
  options: TerritoryValidationOptions = {},
): SerializeResult<TerritoryLayerRecord[]> {
  const body = readEnvelope(payload, TERRITORY_LAYERS_PAYLOAD_VERSION);
  if (!body.ok) return body;
  const doc = parseJsonObject(body.value);
  if (!doc.ok) return doc;
  const rows = doc.value.records;
  if (!Array.isArray(rows)) {
    return { ok: false, error: serError("GEO-SER-BODY-INVALID", "territory payload body has no records array") };
  }
  const batch = validateTerritoryBatch(rows, options);
  if (!batch.ok) {
    return {
      ok: false,
      error: serError(
        "GEO-SER-RECORD-INVALID",
        `row ${batch.index} failed the territory gate: ${batch.error.code} (${batch.error.rule}) — ${batch.error.detail}`,
      ),
    };
  }
  return { ok: true, value: batch.records };
}

// ---------------------------------------------------------------------------
// The id-mapping ledger payload
// ---------------------------------------------------------------------------

/** The serialised ledger state (the MappingRecordWriter's own JSON shape). */
export interface MappingLedgerState {
  nextMappingId: number;
  records: MappingRecord[];
}

/** The serialised form of one mapping record (fixed key order). */
interface MappingRow {
  mappingId: number;
  gameDay: number;
  eventRef: number;
  eventType: MappingRecord["eventType"];
  predecessorIds: number[];
  successorIds: number[];
  shareWeights: number[];
  note: string;
}

/**
 * Serialise the id-mapping ledger into the versioned payload. Records
 * are emitted in mappingId order (the append order — the writer's own
 * contract), so the same ledger always serialises to the identical bytes.
 */
export function serializeMappingLedger(state: MappingLedgerState): Uint8Array {
  const rows: MappingRow[] = state.records.map((r) => ({
    mappingId: r.mappingId,
    gameDay: r.gameDay,
    eventRef: r.eventRef,
    eventType: r.eventType,
    predecessorIds: r.predecessorIds.slice(),
    successorIds: r.successorIds.slice(),
    // shareWeights is optional on the input shape (split-only); the
    // canonical payload always carries the array ([] for merge/transfer)
    shareWeights: (r.shareWeights ?? []).slice(),
    note: r.note,
  }));
  return stampVersion(
    MAPPING_LEDGER_PAYLOAD_VERSION,
    JSON.stringify({ nextMappingId: state.nextMappingId, records: rows }),
  );
}

function isUint32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 4_294_967_295;
}

function isIdArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(isUint32);
}

/**
 * Deserialize an id-mapping ledger payload. Structural gates: nextMappingId
 * is a uint32 above every mappingId; every record carries the 8 spec
 * fields with the right types; mappingIds are strictly ascending; and the
 * WHOLE ledger must pass checkMappingConsistency (the GEO.007
 * never-recycle cross-history check) — a recycled id refuses to load.
 */
export function deserializeMappingLedger(payload: Uint8Array): SerializeResult<MappingLedgerState> {
  const body = readEnvelope(payload, MAPPING_LEDGER_PAYLOAD_VERSION);
  if (!body.ok) return body;
  const doc = parseJsonObject(body.value);
  if (!doc.ok) return doc;
  const nextMappingId = doc.value.nextMappingId;
  if (!isUint32(nextMappingId)) {
    return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", `nextMappingId ${String(nextMappingId)} is not a uint32 >= 1`) };
  }
  const rows = doc.value.records;
  if (!Array.isArray(rows)) {
    return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", "ledger payload body has no records array") };
  }
  const records: MappingRecord[] = [];
  let prevMappingId = 0;
  for (const row of rows) {
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", "ledger record is not a JSON object") };
    }
    const r = row as Record<string, unknown>;
    if (!isUint32(r.mappingId) || r.mappingId <= prevMappingId) {
      return {
        ok: false,
        error: serError("GEO-SER-LEDGER-INVALID", `mappingId ${String(r.mappingId)} is not a uint32 ascending after ${prevMappingId}`),
      };
    }
    const gameDay = r.gameDay;
    if (typeof gameDay !== "number" || !Number.isInteger(gameDay) || gameDay < 0 || gameDay > 2_147_483_647) {
      return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", `record ${r.mappingId}: gameDay ${String(gameDay)} is not an int32 >= 0`) };
    }
    const eventRef = r.eventRef;
    if (typeof eventRef !== "number" || !Number.isInteger(eventRef) || Math.abs(eventRef) > Number.MAX_SAFE_INTEGER) {
      return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", `record ${r.mappingId}: eventRef ${String(eventRef)} is not a JS-safe int64`) };
    }
    if (r.eventType !== "split" && r.eventType !== "merge" && r.eventType !== "transfer") {
      return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", `record ${r.mappingId}: eventType ${JSON.stringify(r.eventType)} is not split|merge|transfer`) };
    }
    if (!isIdArray(r.predecessorIds) || !isIdArray(r.successorIds)) {
      return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", `record ${r.mappingId}: predecessorIds/successorIds must be uint32 arrays`) };
    }
    if (!Array.isArray(r.shareWeights) || !(r.shareWeights as unknown[]).every((w) => typeof w === "number" && Number.isFinite(w))) {
      return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", `record ${r.mappingId}: shareWeights must be a finite-number array`) };
    }
    if (typeof r.note !== "string") {
      return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", `record ${r.mappingId}: note must be a string`) };
    }
    if (r.mappingId >= nextMappingId) {
      return { ok: false, error: serError("GEO-SER-LEDGER-INVALID", `mappingId ${r.mappingId} is not below nextMappingId ${nextMappingId}`) };
    }
    prevMappingId = r.mappingId;
    records.push({
      mappingId: r.mappingId,
      gameDay,
      eventRef,
      eventType: r.eventType,
      predecessorIds: r.predecessorIds,
      successorIds: r.successorIds,
      shareWeights: r.shareWeights,
      note: r.note,
    });
  }
  const violations = checkMappingConsistency(records);
  if (violations.length > 0) {
    return {
      ok: false,
      error: serError(
        "GEO-SER-LEDGER-INVALID",
        `ledger fails the never-recycle consistency check: ${violations[0]!.code} on mappingId ${violations[0]!.mappingId} — ${violations[0]!.detail}`,
      ),
    };
  }
  return { ok: true, value: { nextMappingId, records } };
}

// ---------------------------------------------------------------------------
// Structurally SAV-compatible chunk registrations (the composition hooks)
// ---------------------------------------------------------------------------

/**
 * A SAV chunk registration for a GEO payload — structurally identical to
 * the save registry's six mandatory fields + the execution appendix
 * (SAV#registry), defined HERE so the leaf geo package never imports SAV.
 * The SAV composition layer (or a host, or an integration test) hands
 * these objects to a real SaveRegistry as-is.
 */
export interface GeoChunkRegistration {
  readonly domainCode: "GEO";
  readonly chunkId: string;
  readonly schemaVersion: number;
  readonly owner: string;
  readonly checksumScope: "uncompressed-payload";
  readonly migrate: (data: Uint8Array, fromVersion: number) => Uint8Array;
  readonly serialize: () => Uint8Array;
  readonly reconstruct: (payload: Uint8Array) => void;
}

/** The host-supplied source of the live territory state. */
export interface TerritoryChunkSource {
  territoryLayers(): readonly TerritoryLayerRecord[];
}

/** The host-supplied sink receiving a verified, re-validated image. */
export interface TerritoryChunkSink {
  applyTerritoryLayers(records: readonly TerritoryLayerRecord[]): void;
}

/**
 * Build the GEO/territory-layers chunk registration: serialize gathers
 * the live layers into the versioned payload; reconstruct re-validates
 * every row through the WBS-008026 gate BEFORE the sink runs (a corrupt
 * row rejects at the boundary — never a partial application). The
 * v1 migrator is the identity (the chain runner owns future steps).
 */
export function buildTerritoryChunkRegistration(
  source: TerritoryChunkSource,
  sink: TerritoryChunkSink,
  options: TerritoryValidationOptions = {},
): GeoChunkRegistration {
  return {
    domainCode: "GEO",
    chunkId: GEO_TERRITORY_CHUNK_ID,
    schemaVersion: TERRITORY_LAYERS_PAYLOAD_VERSION,
    owner: "GEO/territory-layers",
    checksumScope: "uncompressed-payload",
    migrate: (data) => data,
    serialize: () => serializeTerritoryLayers(source.territoryLayers()),
    reconstruct: (payload) => {
      const r = deserializeTerritoryLayers(payload, options);
      if (!r.ok) throw new Error(`${GEO_TERRITORY_CHUNK_ID}: ${r.error.code} — ${r.error.detail}`);
      sink.applyTerritoryLayers(r.value);
    },
  };
}

/** The host-supplied source of the live id-mapping ledger. */
export interface MappingChunkSource {
  mappingLedger(): MappingLedgerState;
}

/** The host-supplied sink receiving a verified, re-validated ledger. */
export interface MappingChunkSink {
  applyMappingLedger(state: MappingLedgerState): void;
}

/**
 * Build the GEO/id-mapping chunk registration: serialize gathers the
 * append-only ledger; reconstruct re-validates the structure AND the
 * never-recycle consistency before the sink runs. The v1 migrator is
 * the identity.
 */
export function buildMappingChunkRegistration(
  source: MappingChunkSource,
  sink: MappingChunkSink,
): GeoChunkRegistration {
  return {
    domainCode: "GEO",
    chunkId: GEO_MAPPING_CHUNK_ID,
    schemaVersion: MAPPING_LEDGER_PAYLOAD_VERSION,
    owner: "GEO/id-mapping",
    checksumScope: "uncompressed-payload",
    migrate: (data) => data,
    serialize: () => serializeMappingLedger(source.mappingLedger()),
    reconstruct: (payload) => {
      const r = deserializeMappingLedger(payload);
      if (!r.ok) throw new Error(`${GEO_MAPPING_CHUNK_ID}: ${r.error.code} — ${r.error.detail}`);
      sink.applyMappingLedger(r.value);
    },
  };
}
