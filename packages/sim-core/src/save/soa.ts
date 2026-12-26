/**
 * packages/sim-core/src/save/soa.ts — the GENERIC struct-of-arrays chunk
 * serializer in stable ID order (WBS-004016, SAV#registry execution
 * appendix: "the serialize/reconstruct callback pair together with the
 * SoA layout declaration (array names, typed-array kind, id order) that
 * the general SAV serializer uses").
 *
 * This is the DOMAIN-facing bulk serializer (the kernel's own sections
 * use the versioned hooks of kernel/serde.ts; domain systems of P06+
 * register their columns here). Each entity family serialises its typed
 * arrays COLUMN-MAJOR: the ids first (ascending — stable ID order,
 * AUTO-050), then every column's values in that same id order, at the
 * column's declared width, little-endian. The dense-index gather is the
 * DOMAIN's single job (soaChunkFromEntityStore does it for EntityStore);
 * the serializer itself never copies a column twice.
 *
 * Chunk payload layout (canonical, byte-stable):
 *   u32  stamp = SAVE_SOA_SCHEMA_VERSION
 *   u32  columnCount
 *   per column: u32 nameLen + UTF-8 name, u8 kind code
 *   u32  entityCount
 *   u32  ids[entityCount]            (strictly ascending — validated)
 *   per column, declared order: width × entityCount little-endian values
 *
 * float64 uses the SAME canonical encoding as the state hash and the
 * kernel serde (−0 → +0, NaN → the canonical quiet NaN), so save→load→
 * save is byte-identical and "two saves of the same state" are bit-equal.
 */
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import { canonicalFloat64Bytes } from "../kernel/hash/stateHash.ts";
import type { TypedArrayKind } from "../kernel/schema.ts";
import { TYPED_ARRAY_KINDS } from "../kernel/schema.ts";
import type { EntityStore } from "../kernel/registry.ts";

/** The schema version of the SoA chunk payload format itself. */
export const SAVE_SOA_SCHEMA_VERSION = 1;

/** One declared column of a domain's SoA layout (name + typed-array kind). */
export interface SoaColumnDecl {
  readonly name: string;
  readonly kind: TypedArrayKind;
}

/** Width in bytes of each column kind (the canonical table). */
const KIND_WIDTH: Record<TypedArrayKind, number> = {
  float64: 8,
  uint32: 4,
  int32: 4,
  uint16: 2,
  int16: 2,
  uint8: 1,
  int8: 1,
};

function kindCode(kind: TypedArrayKind): number {
  return TYPED_ARRAY_KINDS.indexOf(kind);
}

function kindFromCode(code: number, where: string): TypedArrayKind {
  const kind = TYPED_ARRAY_KINDS[code];
  if (kind === undefined) {
    throw new CorruptInputError("ERR_SOA_SCHEMA", `${where}: unknown column kind code ${code}`);
  }
  return kind;
}

function reject(code: string, detail: string): never {
  throw new CorruptInputError(code, detail);
}

/** The serialisable image of one entity family (ids + parallel columns). */
export interface SoaChunkInput {
  /** The domain's declared layout — the field list belongs to the domain. */
  readonly columns: readonly SoaColumnDecl[];
  /** Stable ids in STRICTLY ascending order (liveIds() order). */
  readonly ids: readonly number[] | Uint32Array;
  /**
   * One ArrayLike<number> per column, parallel to `ids`: values[j] is the
   * column value of ids[j] (the domain gathers from its dense arrays).
   */
  readonly values: readonly ArrayLike<number>[];
}

/** Validate the input shape (writer-side boundary — never emit a bad chunk). */
function validateInput(input: SoaChunkInput): void {
  if (input.columns.length !== input.values.length) {
    reject(
      "ERR_SOA_SCHEMA",
      `${input.columns.length} declared columns but ${input.values.length} value arrays — the layout and the data must be parallel`,
    );
  }
  if (input.ids.length > 0xffff_ffff) {
    reject("ERR_SOA_SCHEMA", `entityCount ${input.ids.length} exceeds u32`);
  }
  for (let j = 0; j < input.ids.length; j++) {
    const id = input.ids[j] as number;
    if (!Number.isInteger(id) || id < 0 || id > 0xffff_ffff) {
      reject("ERR_SOA_IDS", `ids[${j}] = ${String(id)} is not a u32`);
    }
    if (j > 0 && id <= (input.ids[j - 1] as number)) {
      reject(
        "ERR_SOA_IDS",
        `ids[${j}] = ${id} does not sort strictly after ids[${j - 1}] = ${input.ids[j - 1]} — entities serialise in ascending stable-ID order`,
      );
    }
  }
  for (let c = 0; c < input.columns.length; c++) {
    const column = input.columns[c] as SoaColumnDecl;
    if (kindCode(column.kind) < 0) {
      reject("ERR_SOA_SCHEMA", `column ${c} (${JSON.stringify(column.name)}): unknown kind ${JSON.stringify(column.kind)}`);
    }
    const vals = input.values[c] as ArrayLike<number>;
    if (vals.length !== input.ids.length) {
      reject(
        "ERR_SOA_SCHEMA",
        `column ${c} (${JSON.stringify(column.name)}) has ${vals.length} values for ${input.ids.length} ids — parallel arrays only`,
      );
    }
  }
}

/** Minimal UTF-8 encode (same contract as the kernel serde). */
function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const lo = text.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (lo - 0xdc00);
        i += 1;
      }
    }
    if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd; // lone surrogate
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return out;
}

/** Minimal UTF-8 decode (mirror of utf8Bytes). */
function utf8Decode(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i] as number;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if (b0 < 0xe0) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | ((bytes[i + 1] ?? 0) & 0x3f));
      i += 2;
    } else if (b0 < 0xf0) {
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i + 1] ?? 0) & 0x3f) | (((bytes[i + 2] ?? 0) & 0x3f) << 6));
      i += 3;
    } else {
      out += String.fromCharCode(0x10000 + (((b0 & 0x07) << 18) | (((bytes[i + 1] ?? 0) & 0x3f) << 12) | (((bytes[i + 2] ?? 0) & 0x3f) << 6) | ((bytes[i + 3] ?? 0) & 0x3f)));
      i += 4;
    }
  }
  return out;
}

/** Append a u32 length-prefixed UTF-8 string. */
function pushString(out: number[], text: string): void {
  const bytes = utf8Bytes(text);
  out.push(bytes.length & 0xff, (bytes.length >>> 8) & 0xff, (bytes.length >>> 16) & 0xff, (bytes.length >>> 24) & 0xff);
  for (let i = 0; i < bytes.length; i++) out.push(bytes[i] as number);
}

/** Append one value at its declared width (canonical encoding). */
function pushValue(out: number[], kind: TypedArrayKind, v: number): void {
  switch (kind) {
    case "float64": {
      canonicalFloat64Bytes(v, out);
      return;
    }
    case "uint32":
    case "int32":
      out.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
      return;
    case "uint16":
    case "int16":
      out.push(v & 0xff, (v >>> 8) & 0xff);
      return;
    case "uint8":
    case "int8":
      out.push(v & 0xff);
      return;
  }
}

/** Read one value at its declared width from a DataView at `pos`. */
function readValue(view: DataView, kind: TypedArrayKind, pos: number): number {
  switch (kind) {
    case "float64":
      return view.getFloat64(pos, true);
    case "uint32":
      return view.getUint32(pos, true);
    case "int32":
      return view.getInt32(pos, true);
    case "uint16":
      return view.getUint16(pos, true);
    case "int16":
      return view.getInt16(pos, true);
    case "uint8":
      return view.getUint8(pos);
    case "int8":
      return view.getInt8(pos);
  }
}

/**
 * Serialise one entity family to a canonical, byte-stable chunk payload
 * (the format documented at the top of this file). The payload starts
 * with the u32 schema stamp — the container cross-checks it against the
 * chunk-table row's schemaVersion (WBS-004018 detection net).
 */
export function serializeSoaChunk(input: SoaChunkInput): Uint8Array {
  validateInput(input);
  const out: number[] = [];
  // stamp
  out.push(
    SAVE_SOA_SCHEMA_VERSION & 0xff,
    (SAVE_SOA_SCHEMA_VERSION >>> 8) & 0xff,
    (SAVE_SOA_SCHEMA_VERSION >>> 16) & 0xff,
    (SAVE_SOA_SCHEMA_VERSION >>> 24) & 0xff,
  );
  // layout declaration
  out.push(
    input.columns.length & 0xff,
    (input.columns.length >>> 8) & 0xff,
    (input.columns.length >>> 16) & 0xff,
    (input.columns.length >>> 24) & 0xff,
  );
  for (let c = 0; c < input.columns.length; c++) {
    const column = input.columns[c] as SoaColumnDecl;
    pushString(out, column.name);
    out.push(kindCode(column.kind));
  }
  // ids (ascending — the stable-ID order of the family)
  out.push(
    input.ids.length & 0xff,
    (input.ids.length >>> 8) & 0xff,
    (input.ids.length >>> 16) & 0xff,
    (input.ids.length >>> 24) & 0xff,
  );
  for (let j = 0; j < input.ids.length; j++) {
    const id = input.ids[j] as number;
    out.push(id & 0xff, (id >>> 8) & 0xff, (id >>> 16) & 0xff, (id >>> 24) & 0xff);
  }
  // columns, declared order, values in the same id order
  for (let c = 0; c < input.columns.length; c++) {
    const column = input.columns[c] as SoaColumnDecl;
    const vals = input.values[c] as ArrayLike<number>;
    for (let j = 0; j < input.ids.length; j++) {
      pushValue(out, column.kind, vals[j] as number);
    }
  }
  return Uint8Array.from(out);
}

/** The deserialised image of one SoA chunk. */
export interface SoaChunkImage {
  readonly columns: readonly SoaColumnDecl[];
  readonly ids: number[];
  /** values[c][j] = column c's value of ids[j]. */
  readonly values: readonly number[][];
}

/**
 * Parse a SoA chunk payload. When `expected` is given (the domain's
 * registered layout), the parsed layout MUST match it exactly — names,
 * kinds and order (drift is corruption, not a variant). Validates the
 * stamp, strictly ascending ids and the exact payload length.
 */
export function deserializeSoaChunk(
  payload: Uint8Array,
  expected?: { readonly columns: readonly SoaColumnDecl[] },
): SoaChunkImage {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  let pos = 0;
  const takeU32 = (): number => {
    if (pos + 4 > payload.length) reject("ERR_SOA_TRUNCATED", `payload ends inside a u32 at byte ${pos}`);
    const v = view.getUint32(pos, true);
    pos += 4;
    return v;
  };
  const stamp = takeU32();
  if (stamp !== SAVE_SOA_SCHEMA_VERSION) {
    reject(
      "ERR_SOA_VERSION",
      `payload stamps schemaVersion ${stamp} but the SoA chunk format is ${SAVE_SOA_SCHEMA_VERSION} — migrate first (SAV owns the chain)`,
    );
  }
  const columnCount = takeU32();
  if (columnCount > 4096) reject("ERR_SOA_SCHEMA", `columnCount ${columnCount} exceeds the 4096 sanity bound`);
  const columns: SoaColumnDecl[] = [];
  for (let c = 0; c < columnCount; c++) {
    if (pos >= payload.length) reject("ERR_SOA_TRUNCATED", `payload ends inside column ${c}'s declaration`);
    const nameLen = takeU32();
    if (pos + nameLen > payload.length) reject("ERR_SOA_TRUNCATED", `column ${c}: name of ${nameLen} bytes overruns the payload`);
    const name = utf8Decode(payload.subarray(pos, pos + nameLen));
    pos += nameLen;
    if (pos >= payload.length) reject("ERR_SOA_TRUNCATED", `payload ends before column ${c}'s kind code`);
    const kind = kindFromCode(payload[pos] as number, `column ${c} (${JSON.stringify(name)})`);
    pos += 1;
    columns.push({ name, kind });
  }
  if (expected !== undefined) {
    if (expected.columns.length !== columns.length) {
      reject(
        "ERR_SOA_SCHEMA",
        `layout drift: ${columns.length} columns in the chunk but the domain registered ${expected.columns.length}`,
      );
    }
    for (let c = 0; c < columns.length; c++) {
      const got = columns[c] as SoaColumnDecl;
      const want = expected.columns[c] as SoaColumnDecl;
      if (got.name !== want.name || got.kind !== want.kind) {
        reject(
          "ERR_SOA_SCHEMA",
          `layout drift at column ${c}: chunk declares (${got.name}, ${got.kind}) but the domain registered (${want.name}, ${want.kind})`,
        );
      }
    }
  }
  const entityCount = takeU32();
  if (entityCount > 100_000_000) reject("ERR_SOA_SCHEMA", `entityCount ${entityCount} exceeds the sanity bound`);
  const ids: number[] = [];
  for (let j = 0; j < entityCount; j++) {
    const id = takeU32();
    if (j > 0 && id <= (ids[j - 1] as number)) {
      reject(
        "ERR_SOA_IDS",
        `ids[${j}] = ${id} does not sort strictly after ids[${j - 1}] = ${ids[j - 1]} — corrupted or tampered id list`,
      );
    }
    ids.push(id);
  }
  const values: number[][] = [];
  for (let c = 0; c < columns.length; c++) {
    const column = columns[c] as SoaColumnDecl;
    const width = KIND_WIDTH[column.kind];
    const columnValues: number[] = [];
    for (let j = 0; j < entityCount; j++) {
      if (pos + width > payload.length) {
        reject("ERR_SOA_TRUNCATED", `column ${JSON.stringify(column.name)} value ${j} overruns the payload`);
      }
      columnValues.push(readValue(view, column.kind, pos));
      pos += width;
    }
    values.push(columnValues);
  }
  if (pos !== payload.length) {
    reject("ERR_SOA_TRAILING", `${payload.length - pos} trailing byte(s) after the declared columns — strict framing`);
  }
  return { columns, ids, values };
}

/**
 * Gather one EntityStore family into a SoaChunkInput (the dense-index
 * gather the kernel-side domains need): ascending live ids + every
 * declared column read at the id's dense slot. Pass `columnNames` to save
 * a subset (declared order); default = all schema fields.
 */
export function soaChunkFromEntityStore(
  store: EntityStore,
  columnNames?: readonly string[],
): SoaChunkInput {
  const names = columnNames ?? store.store.columnNames.slice(1);
  const ids = store.liveIds();
  // dense gather map, computed ONCE: dense[j] = dense slot of ids[j]
  const dense = new Uint32Array(ids.length);
  for (let j = 0; j < ids.length; j++) {
    const slot = store.lookup(ids[j] as number);
    if (slot === undefined) {
      reject("ERR_SOA_IDS", `id ${ids[j]} is live but has no dense slot — inconsistent store`);
    }
    dense[j] = slot;
  }
  const columns: SoaColumnDecl[] = [];
  const values: ArrayLike<number>[] = [];
  for (let c = 0; c < names.length; c++) {
    const name = names[c] as string;
    const column = store.store.column(name);
    columns.push({ name, kind: kindOfColumn(column) });
    // gather: values[j] is the value of ids[j] at its dense slot — one pass
    // per column, no intermediate copies (widened to f64; integer kinds
    // round-trip exactly through the canonical writer).
    const gathered = new Float64Array(ids.length);
    for (let j = 0; j < ids.length; j++) {
      gathered[j] = (column as ArrayLike<number>)[dense[j] as number] as number;
    }
    values.push(gathered);
  }
  return { columns, ids, values };
}

/** The TypedArrayKind of a store column (the serde.ts mapping). */
function kindOfColumn(column: unknown): TypedArrayKind {
  if (column instanceof Float64Array) return "float64";
  if (column instanceof Int32Array) return "int32";
  if (column instanceof Uint32Array) return "uint32";
  if (column instanceof Int16Array) return "int16";
  if (column instanceof Uint16Array) return "uint16";
  if (column instanceof Int8Array) return "int8";
  return "uint8";
}
