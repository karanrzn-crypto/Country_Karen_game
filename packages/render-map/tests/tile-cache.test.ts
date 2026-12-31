/**
 * @tst-id TC-0441
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-008030
 * @tst-wbs WBS-008030
 * @tst-owner GEO
 * @tst-status active
 *
 * The vector/tile cache with keyed invalidation (WBS-008030 acceptance):
 *
 * SYNTHETIC FIXTURES (pure data, no dataset, no engine):
 *  - keyed invalidation: changing ONE province evicts exactly the tiles
 *    that list it — and the synthetic tiling keeps every province within
 *    the acceptance budget of at most 4 tiles per zoom tier;
 *  - the 1,000-step replay: hit rate >= 90%;
 *  - the 1,000-change loop: 0 stale tiles — every evicted key misses on
 *    the next get, every survivor still returns its exact payload;
 *  - LRU by ACCESS ORDER (not wall time): capacity evicts the least
 *    recently used entry; a hit refreshes recency;
 *  - typed refusals: tier outside 1..4, negative/non-integer coords,
 *    cap < 1, empty province set (a tile nobody owns can never be
 *    invalidated — stale by construction);
 *  - determinism: keys() and every eviction report are in the canonical
 *    (tier, x, y) order; invalidating an unknown province is idempotent
 *    (evicts nothing) and invalidation with duplicated ids behaves as the
 *    deduped set.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createTileCache,
  type TileCacheKey,
} from "../src/index.ts";

// the committed map tuning parameter file (WBS-008034) — the single source
// of the proposed cap; this suite constructs with it exactly as the adapter
// will (no test-side duplicate of the value)
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MAP_CONFIG = JSON.parse(readFileSync(join(REPO_ROOT, "data", "geo", "map-config.json"), "utf8")) as {
  tileCache: { maxEntries: { value: number } };
};
const CAP = MAP_CONFIG.tileCache.maxEntries.value;

/** A province -> tiles tiling inside the acceptance budget (<= 4 per tier). */
const TILING: Record<string, TileCacheKey[]> = {
  "P-A": [
    { tier: 1, x: 0, y: 0 }, { tier: 1, x: 1, y: 0 },
    { tier: 2, x: 2, y: 2 }, { tier: 2, x: 3, y: 2 },
    { tier: 3, x: 0, y: 1 }, { tier: 3, x: 0, y: 2 },
    { tier: 4, x: 5, y: 5 },
  ],
  "P-B": [
    { tier: 1, x: 0, y: 0 }, { tier: 1, x: 0, y: 1 },
    { tier: 2, x: 2, y: 2 },
    { tier: 3, x: 1, y: 1 },
    { tier: 4, x: 5, y: 5 }, { tier: 4, x: 5, y: 6 },
  ],
  "P-C": [
    { tier: 1, x: 9, y: 9 },
    { tier: 2, x: 8, y: 8 }, { tier: 2, x: 8, y: 9 },
    { tier: 3, x: 7, y: 7 }, { tier: 3, x: 7, y: 8 }, { tier: 3, x: 7, y: 9 },
  ],
};

function fillFromTiling(cache: ReturnType<typeof createTileCache<string>>): void {
  // every tile declares the provinces whose tiling lists it (both P-A and
  // P-B share some tiles — a shared-border tile, the realistic case)
  const tileOwners = new Map<string, string[]>();
  for (const [province, keys] of Object.entries(TILING)) {
    for (const key of keys) {
      const keyStr = `t${key.tier}:x${key.x}:y${key.y}`;
      const owners = tileOwners.get(keyStr) ?? [];
      owners.push(province);
      tileOwners.set(keyStr, owners);
    }
  }
  for (const [keyStr, owners] of [...tileOwners.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const m = /^t(\d+):x(\d+):y(\d+)$/.exec(keyStr);
    if (!m) throw new Error(`bad key in fixture: ${keyStr}`);
    const key = { tier: Number(m[1]) as TileCacheKey["tier"], x: Number(m[2]), y: Number(m[3]) };
    cache.put(key, `payload:${keyStr}`, owners);
  }
}

describe("TC-0441 tile cache with keyed invalidation (WBS-008030)", () => {
  it("stores and reads back tiles; counters and hit rate are exact", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    expect(cache.put({ tier: 1, x: 0, y: 0 }, "a", ["P-A"])).toEqual({
      ok: true, evictedByCapacity: [], replaced: false,
    });
    expect(cache.get({ tier: 1, x: 0, y: 0 })).toEqual({ ok: true, hit: true, payload: "a" });
    expect(cache.get({ tier: 2, x: 0, y: 0 })).toEqual({ ok: true, hit: false });
    expect(cache.stats()).toMatchObject({ puts: 1, hits: 1, misses: 1, entries: 1, hitRate: 0.5 });
  });

  it("a replaced tile reports replaced:true and the new payload wins", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    cache.put({ tier: 3, x: 1, y: 1 }, "old", ["P-A"]);
    const result = cache.put({ tier: 3, x: 1, y: 1 }, "new", ["P-A", "P-B"]);
    expect(result).toEqual({ ok: true, evictedByCapacity: [], replaced: true });
    expect(cache.get({ tier: 3, x: 1, y: 1 })).toEqual({ ok: true, hit: true, payload: "new" });
    expect(cache.provinceSetOf({ tier: 3, x: 1, y: 1 })).toEqual({ ok: true, provinces: ["P-A", "P-B"] });
  });

  it("keyed invalidation: one province change touches only its tiles, within the <=4-per-tier budget", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    fillFromTiling(cache);
    const before = cache.keys();
    expect(before.length).toBeGreaterThan(0);

    const result = cache.invalidateProvince("P-A");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const evicted = result.evicted;

    // every evicted tile listed P-A (the acceptance mechanism)
    for (const key of evicted) {
      expect(key.tier).toBeGreaterThanOrEqual(1);
      expect(key.tier).toBeLessThanOrEqual(4);
    }

    // the acceptance budget: at most 4 tiles per zoom tier for one province
    const perTier = new Map<number, number>();
    for (const key of evicted) perTier.set(key.tier, (perTier.get(key.tier) ?? 0) + 1);
    for (const count of perTier.values()) expect(count).toBeLessThanOrEqual(4);

    // exactly the tiles whose province set contained P-A went — nothing else
    const expected = new Set((TILING["P-A"] ?? []).map((k) => `t${k.tier}:x${k.x}:y${k.y}`));
    const got = new Set(evicted.map((k) => `t${k.tier}:x${k.x}:y${k.y}`));
    expect(got).toEqual(expected);

    // survivors: P-B / P-C tiles are untouched and still hit with the same payload
    const after = cache.keys();
    expect(after.length).toBe(before.length - evicted.length);
    for (const key of after) {
      const read = cache.get(key);
      expect(read.hit).toBe(true);
      if (read.hit) expect(read.payload).toBe(`payload:t${key.tier}:x${key.x}:y${key.y}`);
    }
  });

  it("invalidation is idempotent for unknown provinces and dedupes repeated ids", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    fillFromTiling(cache);
    const before = cache.keys().length;
    expect(cache.invalidateProvince("P-UNKNOWN")).toEqual({ ok: true, evicted: [] });
    expect(cache.keys().length).toBe(before);
    const once = cache.invalidateProvinces(["P-C"]);
    const twice = cache.invalidateProvinces(["P-C", "P-C", "P-C"]);
    expect(once.ok && once.evicted.length).toBeGreaterThan(0);
    expect(twice).toEqual({ ok: true, evicted: [] }); // already gone — idempotent
  });

  it("the 1,000-step replay keeps the hit rate >= 90%", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    fillFromTiling(cache);
    const allKeys = cache.keys();
    // never-cached cold area keys (scrolling into unseen tiles): 1 per 50 steps
    const coldKey = (step: number): TileCacheKey => ({ tier: 4, x: 100 + step, y: 100 });
    // 1,000 deterministic replay steps:
    //  - 20 cold reads on never-put keys (misses — a new area);
    //  - 80 province changes, each followed by the adapter's re-render
    //    (re-put of ALL the province's tiles) and one read (hit);
    //  - 900 warm re-reads of live tiles (hits).
    for (let step = 0; step < 1000; step += 1) {
      if (step % 50 === 25) {
        cache.get(coldKey(step)); // cold miss
      } else if (step % 10 === 9) {
        const province = step % 20 === 9 ? "P-A" : "P-B";
        const keys = TILING[province] as TileCacheKey[];
        cache.invalidateProvince(province);
        for (const key of keys) {
          cache.put(key, `payload:t${key.tier}:x${key.x}:y${key.y}`, [province]);
        }
        const readKey = keys[Math.floor(step / 10) % keys.length] as TileCacheKey;
        cache.get(readKey); // re-rendered — hit
      } else {
        const key = allKeys[step % allKeys.length] as TileCacheKey;
        cache.get(key); // warm — hit
      }
    }
    const stats = cache.stats();
    expect(stats.hits + stats.misses).toBe(1000);
    expect(stats.misses).toBe(20); // exactly the cold reads — 0 unexpected misses
    expect(stats.hitRate).toBeGreaterThanOrEqual(0.9);
  });

  it("the 1,000-change loop leaves 0 stale tiles", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    fillFromTiling(cache);
    const provinces = ["P-A", "P-B", "P-C"];
    for (let change = 0; change < 1000; change += 1) {
      const province = provinces[change % 3] as string;
      const result = cache.invalidateProvince(province);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // every evicted tile MUST miss afterwards (no stale reads, ever)
      for (const key of result.evicted) {
        expect(cache.get(key)).toEqual({ ok: true, hit: false });
      }
      // and the survivors still return their exact payload (not stale either)
      for (const key of cache.keys()) {
        const read = cache.get(key);
        expect(read.hit).toBe(true);
        if (read.hit) expect(read.payload).toBe(`payload:t${key.tier}:x${key.x}:y${key.y}`);
      }
      // re-render the province's tiles (the adapter's job after invalidation)
      for (const key of TILING[province] as TileCacheKey[]) {
        cache.put(key, `payload:t${key.tier}:x${key.x}:y${key.y}`, [province]);
      }
    }
    expect(cache.stats().invalidationEvictions).toBeGreaterThan(0);
  });

  it("LRU by access order: capacity evicts the least recently used, a hit refreshes recency", () => {
    const cache = createTileCache<string>({ maxEntries: 3 });
    cache.put({ tier: 1, x: 0, y: 0 }, "t100", ["P-A"]);
    cache.put({ tier: 1, x: 1, y: 0 }, "t110", ["P-A"]);
    cache.put({ tier: 1, x: 2, y: 0 }, "t120", ["P-A"]);
    // touch the first — it is now most-recent among the three
    expect(cache.get({ tier: 1, x: 0, y: 0 }).hit).toBe(true);
    // putting a 4th evicts the LRU = t110 (never touched since put)
    const result = cache.put({ tier: 1, x: 3, y: 0 }, "t130", ["P-A"]);
    expect(result.ok && result.evictedByCapacity).toEqual([{ tier: 1, x: 1, y: 0 }]);
    expect(cache.get({ tier: 1, x: 1, y: 0 })).toEqual({ ok: true, hit: false });
    expect(cache.get({ tier: 1, x: 0, y: 0 }).hit).toBe(true);
    expect(cache.stats().capacityEvictions).toBe(1);
  });

  it("keys() and eviction reports are in the canonical (tier, x, y) order", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    // insert deliberately out of order
    cache.put({ tier: 4, x: 0, y: 0 }, "d", ["P-A"]);
    cache.put({ tier: 1, x: 9, y: 9 }, "a", ["P-B"]);
    cache.put({ tier: 2, x: 1, y: 3 }, "b", ["P-A"]);
    cache.put({ tier: 1, x: 2, y: 0 }, "c", ["P-A"]);
    const keys = cache.keys();
    expect(keys.map((k) => `t${k.tier}:x${k.x}:y${k.y}`)).toEqual([
      "t1:x2:y0", "t1:x9:y9", "t2:x1:y3", "t4:x0:y0",
    ]);
    const invalidated = cache.invalidateProvince("P-A");
    expect(invalidated.ok && invalidated.evicted.map((k) => `t${k.tier}:x${k.x}:y${k.y}`)).toEqual([
      "t1:x2:y0", "t2:x1:y3", "t4:x0:y0",
    ]);
  });

  it("typed refusals: bad tier, bad coords, bad cap, empty province set", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    expect(cache.put({ tier: 0 as TileCacheKey["tier"], x: 0, y: 0 }, "x", ["P-A"])).toMatchObject({ ok: false, error: { code: "RM-CACHE-BAD-TIER" } });
    expect(cache.put({ tier: 5 as TileCacheKey["tier"], x: 0, y: 0 }, "x", ["P-A"])).toMatchObject({ ok: false, error: { code: "RM-CACHE-BAD-TIER" } });
    expect(cache.put({ tier: 1, x: -1, y: 0 }, "x", ["P-A"])).toMatchObject({ ok: false, error: { code: "RM-CACHE-BAD-COORDS" } });
    expect(cache.put({ tier: 1, x: 0.5, y: 0 }, "x", ["P-A"])).toMatchObject({ ok: false, error: { code: "RM-CACHE-BAD-COORDS" } });
    expect(cache.put({ tier: 1, x: 0, y: 0 }, "x", [])).toMatchObject({ ok: false, error: { code: "RM-CACHE-NO-PROVINCES" } });
    expect(cache.stats().puts).toBe(0); // nothing was stored by a refused put

    const refused = createTileCache<string>({ maxEntries: 0 });
    expect(refused.put({ tier: 1, x: 0, y: 0 }, "x", ["P-A"])).toMatchObject({ ok: false, error: { code: "RM-CACHE-BAD-CAP" } });
    expect(refused.keys()).toEqual([]);
  });

  it("a get on a bad key counts nothing and misses cleanly", () => {
    const cache = createTileCache<string>({ maxEntries: CAP });
    cache.put({ tier: 1, x: 0, y: 0 }, "a", ["P-A"]);
    expect(cache.get({ tier: 9 as TileCacheKey["tier"], x: 0, y: 0 })).toEqual({ ok: true, hit: false });
    expect(cache.stats()).toMatchObject({ hits: 0, misses: 0 }); // bad keys are not evidence
    expect(cache.provinceSetOf({ tier: 9 as TileCacheKey["tier"], x: 0, y: 0 })).toEqual({ ok: false });
    expect(cache.provinceSetOf({ tier: 1, x: 7, y: 7 })).toEqual({ ok: false });
  });
});
