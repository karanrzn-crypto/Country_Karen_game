/**
 * @tst-id TC-0005
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement |P39.02|
 * @tst-wbs WBS-006025
 * @tst-owner TST
 * @tst-status active
 *
 * Canonical state-hash helper (WBS-006025 acceptance, risk H): the same
 * object under 10000 random key orders hashes identically (0 mismatches);
 * 1000 of 1000 single-field mutations change the hash; the first differing
 * path is reported. Independently reviewed (P03-RV-2, canonicalisation).
 */
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  canonicalize,
  compareStates,
  createSeededPrng,
  runProperty,
  stableStringify,
  stateHash,
} from "../src/index.ts";

interface WorldState {
  day: number;
  countries: Record<string, { name: string; population: number; gdp: number }>;
  provinces: Record<string, { owner: string; terrain: string }>;
}

function makeWorld(): WorldState {
  const prng = createSeededPrng(42);
  const countries: WorldState["countries"] = {};
  for (let i = 0; i < 8; i++) {
    countries[`c${i}`] = { name: `country-${i}`, population: prng.int(1_000_000), gdp: prng.int(500_000) };
  }
  const provinces: WorldState["provinces"] = {};
  for (let i = 0; i < 12; i++) {
    provinces[`p${i}`] = { owner: `c${prng.int(8)}`, terrain: prng.pick(["plain", "hill", "coast"]) };
  }
  return { day: 360, countries, provinces };
}

/** Rebuild a structurally-equal world with a different key insertion order. */
function reshuffled(world: WorldState, prng: { shuffle<T>(items: readonly T[]): T[] }): WorldState {
  const countryKeys = prng.shuffle(Object.keys(world.countries));
  const countries: WorldState["countries"] = {};
  for (const key of countryKeys) {
    const source = world.countries[key];
    if (!source) continue;
    const inner = prng.shuffle(Object.keys(source));
    const rebuilt: Record<string, unknown> = {};
    for (const innerKey of inner) rebuilt[innerKey] = source[innerKey as keyof typeof source];
    countries[key] = rebuilt as WorldState["countries"][string];
  }
  const provinceKeys = prng.shuffle(Object.keys(world.provinces));
  const provinces: WorldState["provinces"] = {};
  for (const key of provinceKeys) {
    const source = world.provinces[key];
    if (!source) continue;
    provinces[key] = { terrain: source.terrain, owner: source.owner }; // inner order flipped
  }
  return { provinces, countries, day: world.day }; // top-level order flipped too
}

describe("TC-0005 canonical state hash (WBS-006025)", () => {
  it("same object under 10000 random key orders hashes identically (0 mismatches)", () => {
    const world = makeWorld();
    const reference = stateHash(world);
    const prng = createSeededPrng(20261226);
    let mismatches = 0;
    for (let i = 0; i < 10000; i++) {
      const hash = stateHash(reshuffled(world, prng));
      if (hash !== reference) mismatches += 1;
    }
    expect(mismatches).toBe(0);
  });

  it("1000 of 1000 single-field mutations change the hash (seeded, via property wrapper for the seed trail)", async () => {
    const prng = createSeededPrng(777);
    let changed = 0;
    const result = await runProperty(
      "state-hash mutation driver",
      fc.integer({ min: 0, max: 999 }),
      (seed) => {
        const world = makeWorld();
        const reference = stateHash(world);
        const countryKey = prng.pick(Object.keys(world.countries));
        const country = world.countries[countryKey];
        if (!country) throw new Error("test bug: missing country");
        country.population += seed + 1; // single-field mutation, value driven by the property input
        if (stateHash(world) !== reference) changed += 1;
        return true;
      },
      { seed: 20261226, cases: 1000 },
    );
    expect(result.passed).toBe(true);
    expect(changed).toBe(1000);
  });

  it("canonicalize sorts keys recursively and stableStringify is deterministic", () => {
    const value = { b: 1, a: { d: 2, c: [3, { z: 4, y: 5 }] } };
    expect(stableStringify(value)).toBe('{"a":{"c":[3,{"y":5,"z":4}],"d":2},"b":1}');
    expect(stableStringify({ a: 1, b: 2 })).toBe(stableStringify({ b: 2, a: 1 }));
    expect(canonicalize({ b: [1, 2], a: 0 })).toEqual({ a: 0, b: [1, 2] }); // arrays keep order
  });

  it("compareStates reports the first differing path", () => {
    const a = { provinces: { Tehran: { owner: "IRN", population: 100 } } };
    const b = { provinces: { Tehran: { owner: "IRN", population: 101 } } };
    const comparison = compareStates(a, b);
    expect(comparison.equal).toBe(false);
    expect(comparison.firstDifferencePath).toContain("provinces.Tehran.population");
    expect(comparison.hashA).not.toBe(comparison.hashB);
    expect(compareStates(a, JSON.parse(JSON.stringify(a))).equal).toBe(true);
  });

  it("non-serialisable values are rejected loudly, not hashed silently", () => {
    expect(() => stateHash({ bad: () => 1 })).toThrow();
    expect(() => stateHash({ bad: undefined })).toThrow();
    expect(() => stateHash({ bad: Number.NaN })).toThrow();
  });
});
