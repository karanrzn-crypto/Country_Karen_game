/**
 * tile-cache.ts — the vector/tile cache with keyed invalidation
 * (WBS-008030, P05 wave 10).
 *
 * WHAT THIS MODULE IS. The generic tile store the map adapter keeps between
 * frames: payloads are addressed by a TileCacheKey (zoom tier 1..4 per the
 * GEO zoom classes + integer tile coordinates) and every put DECLARES the
 * provinces whose geometry the tile content derives from. Invalidation is
 * KEYED: changing one province (colour or ownership — either way the tile's
 * rendered content is stale) evicts exactly the tiles that list that
 * province, and nothing else. The per-province budget of the acceptance
 * ("at most 4 tiles per zoom tier", proposed) is a property of the tiling
 * the adapter chooses — this module enforces the mechanism (only listed
 * tiles go), the test constructs a tiling within the budget and proves the
 * eviction never exceeds it.
 *
 * WHAT THIS MODULE IS NOT. It is not a tile slicer (the adapter decides how
 * geometry is cut into tiles) and not the P28 tuning owner: the entry cap
 * comes from the CALLER (the committed map-config file data/geo/
 * map-config.json is the single source of proposed values, WBS-008034; the
 * adapter passes it; P28 re-tunes the file). It never renders, never
 * projects and never touches the filesystem; payloads are opaque values
 * handed in by the caller.
 *
 * DISCIPLINE (the project determinism rules, applied by convention even
 * though LINT-DET-DATE/RAND/ORDER scope is the simulation core):
 *  - no clock, no entropy — LRU recency is ACCESS ORDER (a put or a hit
 *    moves the entry to most-recent), never wall time;
 *  - every list this module returns (keys, eviction reports, invalidation
 *    reports) is in the CANONICAL KEY ORDER (tier, then x, then y,
 *    ascending) — callers see stable output regardless of internal
 *    structure;
 *  - 0 stale tiles by construction: an invalidated key is removed from BOTH
 *    the entry table and the per-province index, so a later get can only
 *    miss (or return a value the caller explicitly re-put afterwards).
 *
 * A tile put with an EMPTY province set is a typed refusal
 * (RM-CACHE-NO-PROVINCES): this cache exists to be invalidated by province
 * changes, so a tile that declares no province could never be invalidated —
 * a stale-by-construction entry. The floor-guard pattern (an empty
 * declaration can never pass vacuously), not an assumption.
 *
 * Every rejection is TYPED (named codes, CS-09). The module never throws
 * and never mutates its inputs.
 */
// ---- public types -------------------------------------------------------------

/** Zoom tier per the GEO zoom classes: 1 world, 2 regional, 3 province, 4 city. */
export type TileTier = 1 | 2 | 3 | 4;

/** Address of one tile: zoom tier + integer tile coordinates. */
export interface TileCacheKey {
  tier: TileTier;
  x: number;
  y: number;
}

/** Typed refusal codes (CS-09): named, documented, never a bare throw. */
export type TileCacheErrorCode =
  /** tier outside the four GEO zoom classes */
  | "RM-CACHE-BAD-TIER"
  /** non-integer or negative tile coordinate */
  | "RM-CACHE-BAD-COORDS"
  /** entry cap below 1 — a cache that holds nothing is a misconfiguration */
  | "RM-CACHE-BAD-CAP"
  /** a tile with an empty province set can never be invalidated — refused */
  | "RM-CACHE-NO-PROVINCES";

export interface TileCacheError {
  ok: false;
  error: { code: TileCacheErrorCode; message: string };
}

/** Counters for the acceptance evidence (hit rate over a replay). */
export interface TileCacheCounters {
  puts: number;
  hits: number;
  misses: number;
  /** entries removed by the capacity policy (LRU), not by invalidation */
  capacityEvictions: number;
  /** entries removed by keyed invalidation */
  invalidationEvictions: number;
}

export interface TileCacheStats extends TileCacheCounters {
  entries: number;
  /** hits / (hits + misses); 0 when nothing was queried yet */
  hitRate: number;
}

export interface TileCachePutOk {
  ok: true;
  /** keys evicted by the capacity policy to make room (canonical order); empty when none */
  evictedByCapacity: TileCacheKey[];
  /** true when the key replaced an existing entry */
  replaced: boolean;
}

export interface TileCacheInvalidationOk {
  ok: true;
  /** the tile keys removed by this invalidation, canonical order */
  evicted: TileCacheKey[];
}

export type TileCachePutResult = TileCachePutOk | TileCacheError;
export type TileCacheInvalidateResult = TileCacheInvalidationOk | TileCacheError;

/**
 * The tile cache. `TPayload` is opaque to the cache — the adapter decides
 * what a tile holds (serialised geometry batches, layer draws, …).
 */
export interface TileCache<TPayload> {
  /** Store/replace one tile. Moves the key to most-recently-used. */
  put(key: TileCacheKey, payload: TPayload, provinceIds: ReadonlyArray<string>): TileCachePutResult;
  /** Read one tile. Counts hit or miss on VALID keys (a structurally invalid key answers the miss shape WITHOUT counting — a caller bug is not a cache event). A miss NEVER returns a stale payload. */
  get(key: TileCacheKey): { ok: true; hit: boolean; payload?: TPayload };
  /**
   * Keyed invalidation: remove exactly the tiles that list ANY of the given
   * provinces. Unknown province ids evict nothing (idempotent, not an error
   * — the province may simply have no cached tiles).
   */
  invalidateProvinces(provinceIds: ReadonlyArray<string>): TileCacheInvalidateResult;
  /** Convenience single-province form of invalidateProvinces. */
  invalidateProvince(provinceId: string): TileCacheInvalidateResult;
  /** All live keys, canonical order (tier, x, y ascending). Pure read. */
  keys(): TileCacheKey[];
  /** Counters + derived hit rate. Pure read. */
  stats(): TileCacheStats;
  /** The province set a live tile declared, canonical (sorted, deduped). Pure read. */
  provinceSetOf(key: TileCacheKey): { ok: true; provinces: string[] } | { ok: false };
}

// ---- implementation -----------------------------------------------------------

interface Entry<TPayload> {
  payload: TPayload;
  /** sorted, deduped province ids this tile derives from */
  provinces: string[];
}

const TIER_MIN = 1;
const TIER_MAX = 4;

function isTileTier(tier: number): tier is TileTier {
  return Number.isInteger(tier) && tier >= TIER_MIN && tier <= TIER_MAX;
}

/** Canonical comparison: tier, then x, then y, ascending. */
function compareKeys(a: TileCacheKey, b: TileCacheKey): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  if (a.x !== b.x) return a.x - b.x;
  return a.y - b.y;
}

/** Canonical string form — unambiguous separators, stable across puts. */
function keyString(key: TileCacheKey): string {
  return `t${key.tier}:x${key.x}:y${key.y}`;
}

function parseKeyString(s: string): TileCacheKey {
  // inverse of keyString; used only on keys this module minted
  const m = /^t(\d+):x(\d+):y(\d+)$/.exec(s);
  if (!m) throw new Error(`tile-cache: unparseable internal key "${s}"`);
  return { tier: Number(m[1]) as TileTier, x: Number(m[2]), y: Number(m[3]) };
}

function sortedUnique(ids: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  for (const id of ids) seen.add(id);
  return [...seen].sort();
}

/**
 * Build a tile cache. The entry cap (LRU by access order) is a REQUIRED
 * option — the committed map tuning parameter file (data/geo/map-config.json,
 * WBS-008034) is the single source of the proposed value and the adapter
 * injects it; this module never defaults it (no value can drift from the
 * file). A cap that is not an integer >= 1 yields the refused cache below.
 */
export interface TileCacheOptions {
  /** the maximum number of live tile entries (the map-config tileCache.maxEntries value) */
  maxEntries: number;
}

export function createTileCache<TPayload>(options: TileCacheOptions): TileCache<TPayload> {
  const maxEntries = options.maxEntries;
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    // refuse construction with a misconfigured cap by returning a cache whose
    // every operation is the typed refusal — construction itself never throws
    const error: TileCacheError = {
      ok: false,
      error: { code: "RM-CACHE-BAD-CAP", message: `maxEntries must be an integer >= 1, got ${maxEntries}` },
    };
    return refusedCache<TPayload>(error);
  }

  /** entry table; Map iteration order = access recency (least recent first). */
  const entries = new Map<string, Entry<TPayload>>();
  /** province id -> set of live entry key strings listing that province. */
  const byProvince = new Map<string, Set<string>>();
  const counters: TileCacheCounters = {
    puts: 0, hits: 0, misses: 0, capacityEvictions: 0, invalidationEvictions: 0,
  };

  function validateKey(key: TileCacheKey): TileCacheError | null {
    if (!isTileTier(key.tier)) {
      return { ok: false, error: { code: "RM-CACHE-BAD-TIER", message: `tier must be 1..4 (GEO zoom classes), got ${key.tier}` } };
    }
    if (!Number.isInteger(key.x) || key.x < 0 || !Number.isInteger(key.y) || key.y < 0) {
      return { ok: false, error: { code: "RM-CACHE-BAD-COORDS", message: `tile coordinates must be non-negative integers, got x=${key.x} y=${key.y}` } };
    }
    return null;
  }

  function removeEntry(keyStr: string): void {
    const entry = entries.get(keyStr);
    if (!entry) return;
    for (const province of entry.provinces) {
      const set = byProvince.get(province);
      if (!set) continue;
      set.delete(keyStr);
      if (set.size === 0) byProvince.delete(province);
    }
    entries.delete(keyStr);
  }

  function touch(keyStr: string): void {
    const entry = entries.get(keyStr);
    if (!entry) return;
    entries.delete(keyStr);
    entries.set(keyStr, entry);
  }

  function evictToCapacity(): TileCacheKey[] {
    const evicted: TileCacheKey[] = [];
    while (entries.size > maxEntries) {
      // Map iteration yields the least-recently-used entry first
      let lru: string | null = null;
      for (const k of entries.keys()) { lru = k; break; }
      if (lru === null) break;
      removeEntry(lru);
      counters.capacityEvictions += 1;
      evicted.push(parseKeyString(lru));
    }
    return evicted.sort(compareKeys);
  }

  const cache: TileCache<TPayload> = {
    put(key, payload, provinceIds) {
      const keyErr = validateKey(key);
      if (keyErr) return keyErr;
      const provinces = sortedUnique(provinceIds);
      if (provinces.length === 0) {
        return {
          ok: false,
          error: {
            code: "RM-CACHE-NO-PROVINCES",
            message: "a tile must declare at least one province id — an undeclared tile could never be invalidated by a province change (stale by construction)",
          },
        };
      }
      const keyStr = keyString(key);
      const replaced = entries.has(keyStr);
      removeEntry(keyStr); // cleans the old province index too
      entries.set(keyStr, { payload, provinces });
      for (const province of provinces) {
        let set = byProvince.get(province);
        if (!set) { set = new Set<string>(); byProvince.set(province, set); }
        set.add(keyStr);
      }
      counters.puts += 1;
      const evictedByCapacity = evictToCapacity();
      return { ok: true, evictedByCapacity, replaced };
    },

    get(key) {
      const keyErr = validateKey(key);
      if (keyErr) return { ok: true, hit: false };
      const keyStr = keyString(key);
      const entry = entries.get(keyStr);
      if (!entry) {
        counters.misses += 1;
        return { ok: true, hit: false };
      }
      touch(keyStr);
      counters.hits += 1;
      return { ok: true, hit: true, payload: entry.payload };
    },

    invalidateProvinces(provinceIds) {
      const provinces = sortedUnique(provinceIds);
      const doomed = new Set<string>();
      for (const province of provinces) {
        const set = byProvince.get(province);
        if (!set) continue;
        for (const keyStr of set) doomed.add(keyStr);
      }
      const evicted: TileCacheKey[] = [];
      for (const keyStr of doomed) {
        removeEntry(keyStr);
        counters.invalidationEvictions += 1;
        evicted.push(parseKeyString(keyStr));
      }
      return { ok: true, evicted: evicted.sort(compareKeys) };
    },

    invalidateProvince(provinceId) {
      return cache.invalidateProvinces([provinceId]);
    },

    keys() {
      return [...entries.keys()].map(parseKeyString).sort(compareKeys);
    },

    stats() {
      const total = counters.hits + counters.misses;
      return {
        ...counters,
        entries: entries.size,
        hitRate: total === 0 ? 0 : counters.hits / total,
      };
    },

    provinceSetOf(key) {
      const keyErr = validateKey(key);
      if (keyErr) return { ok: false };
      const entry = entries.get(keyString(key));
      if (!entry) return { ok: false };
      return { ok: true, provinces: [...entry.provinces] };
    },
  };
  return cache;
}

/**
 * A cache whose construction was refused: every operation that CAN carry
 * an error is the typed refusal; the error-free result shapes (get, keys,
 * stats, provinceSetOf — their types have no error variant) answer their
 * empty/miss forms, so a refused cache can never serve an entry.
 */
function refusedCache<TPayload>(error: TileCacheError): TileCache<TPayload> {
  const refusal = (): TileCacheError => error;
  return {
    put: refusal,
    get: () => ({ ok: true, hit: false }),
    invalidateProvinces: refusal,
    invalidateProvince: refusal,
    keys: () => [],
    stats: () => ({ puts: 0, hits: 0, misses: 0, capacityEvictions: 0, invalidationEvictions: 0, entries: 0, hitRate: 0 }),
    provinceSetOf: () => ({ ok: false }),
  };
}
