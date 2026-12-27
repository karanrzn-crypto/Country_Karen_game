/**
 * packages/sim-core/src/save/domains/knw.ts — the SAV-side wiring of the
 * knowledge domain's save chunk (WBS-035017, SAV#registry execution
 * appendix, AUTO-056; owner SAV/architect + KNW/records).
 *
 * The knowledge package itself imports ONLY from the kernel (the frozen
 * P04 import direction, KNW spec Dependencies) — so the chunk wiring
 * lives HERE, in the SAV composition layer, exactly like the host wiring
 * of save/index.ts. This file is the template for every later domain
 * chunk (AIC, EVT, …): the domain exposes its store's gather surface
 * (liveIds + rowAt) and its restore entry (clearAll + insertRestored),
 * and SAV does the registering.
 *
 * The chunk contract (SAV#registry, all 6 mandatory fields + the
 * execution appendix):
 *
 *   domainCode      "KNW" (one of the 40 system codes)
 *   chunkId         "KNW/records" (^[A-Z]{3}/[a-z0-9-]+$, own namespace)
 *   schemaVersion   KNW_RECORDS_SCHEMA_VERSION (1) — the DOMAIN layout
 *                   version, carried as a u32 prefix BEFORE the generic
 *                   SoA body so the domain can migrate its layout
 *                   independently of the SoA FORMAT version (the
 *                   container's stamp check reads this prefix)
 *   owner           "KNW/knowledge/records" (who answers for drift)
 *   migrate         identity for v1 (the chain runner owns future steps)
 *   checksumScope   "uncompressed-payload"
 *   serialize       gather the store (ascending ids) -> KNW/records bytes
 *   reconstruct     clearAll + replay the verified image via
 *                   insertRestored (ids are part of the state)
 *   soaLayout       the 10 declared columns (layout drift rejects on load)
 *
 * Payload layout (byte-stable, WBS-004016 canonical):
 *   u32  domain schema version stamp (KNW_RECORDS_SCHEMA_VERSION)
 *   …   the generic SoA chunk body (serializeSoaChunk output: its own
 *       u32 SoA-format stamp + column declaration + ascending ids +
 *       column-major values) — "two saves of the same state are
 *       byte-identical" holds because the gather order is the store's
 *       ascending id order (AUTO-050).
 *
 * Determinism: no clocks, no randomness; the gather is a pure function of
 * the store; reconstruction revalidates every row at the save's day
 * (a corrupted row rejects at the boundary — E-CORRUPT, never a partial
 * application).
 */

import { serializeSoaChunk, deserializeSoaChunk } from "../soa.ts";
import type { SoaColumnDecl } from "../soa.ts";
import type { SaveRegistry } from "../registry.ts";
import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { sourceClassCode, sourceClassFromCode } from "../../knowledge/records.ts";
import { KnowledgeStore, KNOWLEDGE_STORE_COLUMNS } from "../../knowledge/store.ts";

/** The knowledge records chunk id (the registry's unique key). */
export const KNW_RECORDS_CHUNK_ID = "KNW/records";

/** The DOMAIN layout version of the KNW/records payload (u32 prefix). */
export const KNW_RECORDS_SCHEMA_VERSION = 1;

/** The declared SoA column layout (drift between writer and reader rejects). */
const KNW_COLUMNS: readonly SoaColumnDecl[] = KNOWLEDGE_STORE_COLUMNS.map(
  (c: { readonly name: string; readonly kind: string }): SoaColumnDecl => ({
    name: c.name,
    kind: c.kind as SoaColumnDecl["kind"],
  }),
);

/**
 * Gather the store into the chunk payload: the domain version prefix +
 * the generic SoA body (columns in declared order, ids ascending). The
 * gather reads only the public point-read surface (rowAt), so the store
 * keeps its column privacy.
 */
export function knowledgeChunkPayload(store: KnowledgeStore): Uint8Array {
  const ids = store.liveIds();
  const values: ArrayLike<number>[] = KNW_COLUMNS.map(() => new Float64Array(ids.length));
  for (let j = 0; j < ids.length; j++) {
    const row = store.rowAt(ids[j] as number);
    if (row === undefined) {
      throw new CorruptInputError(
        "ERR_SOA_IDS",
        `record ${String(ids[j])} is live but has no row — inconsistent knowledge store`,
      );
    }
    (values[0] as Float64Array)[j] = row.observerId;
    (values[1] as Float64Array)[j] = row.subjectId;
    (values[2] as Float64Array)[j] = row.topicCode;
    (values[3] as Float64Array)[j] = row.record.estimate;
    (values[4] as Float64Array)[j] = row.record.confidence[0];
    (values[5] as Float64Array)[j] = row.record.confidence[1];
    (values[6] as Float64Array)[j] = row.record.timestamp;
    (values[7] as Float64Array)[j] = sourceClassCode(row.record.source.kind);
    (values[8] as Float64Array)[j] = row.record.source.ref;
    (values[9] as Float64Array)[j] = row.record.delay;
  }
  const body = serializeSoaChunk({ columns: KNW_COLUMNS, ids, values });
  const payload = new Uint8Array(4 + body.length);
  new DataView(payload.buffer, payload.byteOffset, payload.byteLength).setUint32(
    0,
    KNW_RECORDS_SCHEMA_VERSION,
    true,
  );
  payload.set(body, 4);
  return payload;
}

/**
 * Rebuild a knowledge store from a verified KNW/records payload: strip
 * and check the domain version prefix, parse the SoA body against the
 * DECLARED layout (drift rejects), then replay every row through the
 * store's restore entry — revalidated at the save's day, original ids
 * preserved. Returns a FRESH store (the host swaps it in).
 */
export function rebuildKnowledgeStore(payload: Uint8Array, asOfDay: number): KnowledgeStore {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  if (payload.length < 4) {
    throw new CorruptInputError("ERR_TRUNCATED", "KNW/records payload ends inside its version stamp");
  }
  const stamp = view.getUint32(0, true);
  if (stamp !== KNW_RECORDS_SCHEMA_VERSION) {
    throw new CorruptInputError(
      "ERR_CHUNK_STAMP",
      `KNW/records payload stamps schemaVersion ${stamp} but this build reads version ${KNW_RECORDS_SCHEMA_VERSION} — migrate first (SAV owns the chain)`,
    );
  }
  const image = deserializeSoaChunk(payload.subarray(4), { columns: KNW_COLUMNS });
  const store = new KnowledgeStore(Math.max(8, image.ids.length));
  for (let j = 0; j < image.ids.length; j++) {
    const sourceCode = (image.values[7] as number[])[j] as number;
    store.insertRestored(
      image.ids[j] as number,
      (image.values[0] as number[])[j] as number,
      (image.values[1] as number[])[j] as number,
      (image.values[2] as number[])[j] as number,
      {
        estimate: (image.values[3] as number[])[j] as number,
        confidence: [
          (image.values[4] as number[])[j] as number,
          (image.values[5] as number[])[j] as number,
        ] as [number, number],
        timestamp: (image.values[6] as number[])[j] as number,
        source: { kind: sourceClassFromCode(sourceCode), ref: (image.values[8] as number[])[j] as number },
        delay: (image.values[9] as number[])[j] as number,
      },
      asOfDay,
    );
  }
  return store;
}

/** The wiring the registration needs: which store, and which save day. */
export interface KnwChunkWiring {
  /** The live knowledge store (serialize reads it; reconstruct replaces it). */
  readonly store: KnowledgeStore;
  /** The current game day (the reconstruct revalidation basis). */
  readonly currentDay: () => number;
}

/**
 * Register the KNW/records chunk on a save registry — the domain-chunk
 * template (WBS-004022's execution appendix). `reconstruct` clears the
 * live store and replays the verified image in place (the sink contract
 * of WBS-004025: the state swap happens only after full verification).
 */
export function registerKnowledgeChunk(
  registry: SaveRegistry,
  wiring: KnwChunkWiring,
): { readonly numericId: number } {
  return registry.register({
    domainCode: "KNW",
    chunkId: KNW_RECORDS_CHUNK_ID,
    schemaVersion: KNW_RECORDS_SCHEMA_VERSION,
    owner: "KNW/knowledge/records",
    migrate: (data: Uint8Array, fromVersion: number): Uint8Array => {
      // v1 is the first layout — no steps exist yet; a future v2 lands
      // here as one pure step per slot (the chain runner owns execution)
      void data;
      throw new CorruptInputError(
        "ERR_SAVE_TOO_OLD",
        `no KNW/records migrator is registered for version ${fromVersion} (v1 is the first layout)`,
      );
    },
    checksumScope: "uncompressed-payload",
    serialize: () => knowledgeChunkPayload(wiring.store),
    reconstruct: (payload: Uint8Array): void => {
      const rebuilt = rebuildKnowledgeStore(payload, wiring.currentDay());
      wiring.store.clearAll();
      const ids = rebuilt.liveIds();
      for (let i = 0; i < ids.length; i++) {
        const row = rebuilt.rowAt(ids[i] as number);
        if (row === undefined) continue;
        wiring.store.insertRestored(
          ids[i] as number,
          row.observerId,
          row.subjectId,
          row.topicCode,
          row.record,
          wiring.currentDay(),
        );
      }
    },
    soaLayout: KNW_COLUMNS,
  });
}
