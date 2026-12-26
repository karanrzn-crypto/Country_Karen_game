/**
 * @tst-id TC-0053
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-004022
 * @tst-wbs WBS-004022
 * @tst-owner SAV
 * @tst-status active
 *
 * The fail-fast domain-chunk registry (WBS-004022 acceptance):
 *  - 200 registrations with unique ids succeed in 200 of 200 cases;
 *  - 10 duplicate-id and 10 missing-field registrations are rejected in
 *    20 of 20 cases (ERR_DUPLICATE_CHUNK_ID / ERR_MISSING_FIELD);
 *  - the listing is ascending by chunk id;
 *  - malformed chunk ids (pattern violations, another domain's
 *    namespace), unknown domains, bad owners, bad checksum scopes and
 *    non-callable hooks refuse at REGISTRATION time — fail-fast before
 *    any save or load ever runs;
 *  - the numeric-id allocation is sequential, stable and never reused;
 *    the resolver feeds the container reader's ownership check.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import { SaveRegistry } from "../src/save/registry.ts";
import type { SaveChunkRegistration } from "../src/save/registry.ts";
import type { SoaColumnDecl } from "../src/save/soa.ts";

const SEED = deriveSeed(20261226, "TC-0053-save-registry");

/** A well-formed registration (mutate per case). */
function validReg(overrides: Partial<SaveChunkRegistration> = {}): SaveChunkRegistration {
  const base: SaveChunkRegistration = {
    domainCode: "POP",
    chunkId: "POP/cohorts",
    schemaVersion: 1,
    owner: "POP/packages/sim-core/src/pop/cohorts.ts",
    migrate: (data) => data,
    checksumScope: "uncompressed-payload",
    serialize: () => new Uint8Array([1, 0, 0, 0]),
    reconstruct: () => undefined,
    soaLayout: [{ name: "population", kind: "float64" }] as SoaColumnDecl[],
  };
  return { ...base, ...overrides };
}

/** 200 DISTINCT well-formed registrations across many domains. */
function twoHundredRegistrations(): SaveChunkRegistration[] {
  const domains = ["KRN", "POP", "MKT", "EVT", "TER", "FIN", "MIL", "UIX", "GEO", "AGR"];
  const regs: SaveChunkRegistration[] = [];
  for (let i = 0; i < 200; i++) {
    const domainCode = domains[i % domains.length] as string;
    regs.push(
      validReg({
        domainCode,
        chunkId: `${domainCode}/chunk-${i}`,
        schemaVersion: 1 + (i % 4),
        owner: `${domainCode}/packages/sim-core/src/${domainCode.toLowerCase()}/chunk-${i}.ts`,
      }),
    );
  }
  return regs;
}

describe("TC-0053 save registry with duplicate-id rejection (WBS-004022)", () => {
  it("accepts 200 registrations with unique ids (200/200)", () => {
    const registry = new SaveRegistry();
    const regs = twoHundredRegistrations();
    for (let i = 0; i < regs.length; i++) {
      const { numericId } = registry.register(regs[i] as SaveChunkRegistration);
      expect(numericId).toBe(i + 1); // sequential, stable allocation
    }
    expect(registry.size).toBe(200);
  });

  it("rejects 10 duplicate-id registrations (ERR_DUPLICATE_CHUNK_ID, 10/10)", () => {
    const rnd = createSeededPrng(SEED);
    const registry = new SaveRegistry();
    const regs = twoHundredRegistrations();
    for (const reg of regs) registry.register(reg);
    for (let attempt = 0; attempt < 10; attempt++) {
      // a duplicate — sometimes from ANOTHER domain (never silently overwrites)
      const victim = rnd.pick(regs);
      const duplicate = validReg({
        domainCode: "SAV",
        chunkId: victim.chunkId, // same id, different domain — still a duplicate
        owner: "SAV/packages/sim-core/src/save/whatever.ts",
      });
      // fix the namespace: the id belongs to the victim's domain, so keep it
      // (the duplicate rule fires before any namespace reasoning)
      expect(() => registry.register(duplicate)).toThrowError(/ERR_DUPLICATE_CHUNK_ID/);
    }
    expect(registry.size).toBe(200); // unchanged — rejections never mutate
  });

  it("rejects 10 missing-field registrations (ERR_MISSING_FIELD, 10/10)", () => {
    const registry = new SaveRegistry();
    let cases = 0;
    const mandatory: (keyof SaveChunkRegistration)[] = [
      "domainCode",
      "chunkId",
      "schemaVersion",
      "owner",
      "migrate",
      "checksumScope",
      "serialize",
      "reconstruct",
    ];
    for (const field of mandatory) {
      const broken = { ...validReg() } as Record<string, unknown>;
      delete broken[field as string];
      expect(() => registry.register(broken as unknown as SaveChunkRegistration)).toThrowError(
        new RegExp(`ERR_MISSING_FIELD.*"${field}"`),
      );
      cases += 1;
    }
    // two more missing-field shapes: both callbacks gone, and domain+scope gone
    const noCallbacks = { ...validReg() } as Record<string, unknown>;
    delete noCallbacks.serialize;
    delete noCallbacks.reconstruct;
    expect(() => registry.register(noCallbacks as unknown as SaveChunkRegistration)).toThrowError(/ERR_MISSING_FIELD.*serialize/);
    cases += 1;
    const noScope = { ...validReg() } as Record<string, unknown>;
    delete noScope.checksumScope;
    delete noScope.domainCode;
    expect(() => registry.register(noScope as unknown as SaveChunkRegistration)).toThrowError(/ERR_MISSING_FIELD.*domainCode/);
    cases += 1;
    expect(cases).toBe(10);
    expect(registry.size).toBe(0);
  });

  it("lists registrations ascending by chunk id, regardless of registration order", () => {
    const registry = new SaveRegistry();
    const regs = twoHundredRegistrations();
    // register in REVERSE so registration order != sorted order
    for (let i = regs.length - 1; i >= 0; i--) registry.register(regs[i] as SaveChunkRegistration);
    const listing = registry.list();
    expect(listing.length).toBe(200);
    for (let i = 1; i < listing.length; i++) {
      const prev = (listing[i - 1] as { chunkId: string }).chunkId;
      const cur = (listing[i] as { chunkId: string }).chunkId;
      expect(prev < cur).toBe(true); // ascending by the registry identity
    }
  });

  it("rejects malformed registrations at registration time (fail-fast)", () => {
    const registry = new SaveRegistry();
    // bad chunk-id pattern
    expect(() =>
      registry.register(validReg({ chunkId: "pop/cohorts" })),
    ).toThrowError(/ERR_CHUNK_ID_PATTERN/);
    expect(() =>
      registry.register(validReg({ chunkId: "POP/Cohorts!" })),
    ).toThrowError(/ERR_CHUNK_ID_PATTERN/);
    // another domain's namespace
    expect(() =>
      registry.register(validReg({ chunkId: "MIL/cohorts" })),
    ).toThrowError(/ERR_CHUNK_ID_PATTERN.*namespace/);
    // unknown domain
    expect(() =>
      registry.register(validReg({ domainCode: "XXX", chunkId: "XXX/thing" })),
    ).toThrowError(/ERR_DOMAIN_CODE/);
    // owner not in the domain's namespace
    expect(() =>
      registry.register(validReg({ owner: "MIL/src/pop/cohorts.ts" })),
    ).toThrowError(/ERR_REGISTRATION_FIELD.*owner/);
    // bad schemaVersion
    expect(() =>
      registry.register(validReg({ schemaVersion: 0 })),
    ).toThrowError(/ERR_REGISTRATION_FIELD.*schemaVersion/);
    // bad checksum scope
    expect(() =>
      registry.register(validReg({ checksumScope: "sometimes" as "uncompressed-payload" })),
    ).toThrowError(/ERR_REGISTRATION_FIELD.*checksumScope/);
    // non-callable hooks
    expect(() =>
      registry.register(validReg({ migrate: 42 as unknown as SaveChunkRegistration["migrate"] })),
    ).toThrowError(/ERR_REGISTRATION_FIELD.*migrate/);
    expect(() =>
      registry.register(validReg({ serialize: "nope" as unknown as SaveChunkRegistration["serialize"] })),
    ).toThrowError(/ERR_MISSING_FIELD|ERR_REGISTRATION_FIELD/);
    expect(registry.size).toBe(0); // every rejection left the registry untouched
  });

  it("allocates sequential numeric ids that the resolver exposes to the container", () => {
    const registry = new SaveRegistry();
    const first = registry.register(validReg({ chunkId: "POP/cohorts" }));
    const second = registry.register(validReg({ domainCode: "MIL", chunkId: "MIL/formations", owner: "MIL/src/mil/formations.ts" }));
    expect(first.numericId).toBe(1);
    expect(second.numericId).toBe(2);
    // point lookups both ways
    expect(registry.get("POP/cohorts")?.numericId).toBe(1);
    expect(registry.byNumericId(2)?.chunkId).toBe("MIL/formations");
    expect(registry.byNumericId(99)).toBeUndefined();
    // the container-reader resolver adapter (domain, scope and derived flag)
    expect(registry.resolveChunk(1)).toEqual({ domainCode: "POP", checksumScope: "uncompressed-payload", derived: false });
    expect(registry.resolveChunk(2)).toEqual({ domainCode: "MIL", checksumScope: "uncompressed-payload", derived: false });
    expect(registry.resolveChunk(3)).toBeUndefined();
    // a compressed-payload-scope chunk resolves with its declared scope
    registry.register(validReg({ domainCode: "EVT", chunkId: "EVT/archive", owner: "EVT/src/evt/archive.ts", checksumScope: "compressed-payload", derived: true }));
    expect(registry.resolveChunk(3)).toEqual({ domainCode: "EVT", checksumScope: "compressed-payload", derived: true });
  });
});
