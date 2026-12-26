/**
 * @tst-id TC-0047
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-002044
 * @tst-wbs WBS-002044
 * @tst-owner KRN
 * @tst-status active
 *
 * The kernel PUBLIC API contract anchor (P04 wave 5, WBS-002044,
 * KRN#modules L4 "kernel/core", AUTO-048/AUTO-013):
 *  - the facade exposes EXACTLY the 4 frozen groups (commands, queries,
 *    snapshots, diagnostics) and nothing else; groups are frozen objects;
 *  - EVERY exported facade function is exercised by this suite (the
 *    self-audit at the end fails when a function has no contract test —
 *    the "100 percent of exported functions have contract tests"
 *    acceptance, checked mechanically instead of by promise);
 *  - commands: register + submit (queued) + runImmediate run the SAME
 *    five-stage pipeline; boundary rejections carry commandId 0;
 *  - queries: frozen rows, null for dead ids/accounts, named rejection
 *    for unknown typeCodes, register order preserved;
 *  - snapshots: build is immutable; publish delivers {snapshot, delta}
 *    to subscribers in REGISTRATION order (determinism), first publish
 *    carries delta null, unsubscribe is idempotent, lastPublished tracks;
 *  - diagnostics: records/domains/counts route to the log; explanation
 *    records enforce the 5-factor cap through the API;
 *  - the versioned Worker message contract: every request kind decodes
 *    and dispatches to its response kind with the version stamped;
 *    version mismatch / unknown kind / unknown field / bad values reject
 *    with named codes at the boundary (E-CORRUPT, no partial apply);
 *    responses are JSON-round-trip safe (the Worker channel shape);
 *  - 0 breaking changes: the group names match the frozen spec table.
 */
import { describe, expect, it } from "vitest";
import { KERNEL_API_VERSION, createKernelApi, decodeKernelApiRequest, dispatchKernelApiRequest, encodeKernelApiResponse } from "../src/kernel/api/index.ts";
import type { KernelApi, KernelApiResponse } from "../src/kernel/api/index.ts";
import { CommandBus } from "../src/kernel/commands/bus.ts";
import type { CommandHooks, CommandTypeDescriptor } from "../src/kernel/commands/bus.ts";
import { DiagnosticsLog } from "../src/kernel/diagnostics/log.ts";
import { AccountStore } from "../src/kernel/ledger/accounts.ts";
import { EntityStore } from "../src/kernel/registry.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";
import { CorruptInputError } from "../src/kernel/errors/taxonomy.ts";

// ------------------------------------------------------------- the fixture

const PROVINCE_SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "POP",
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "unrest", kind: "float64", unit: "ratio", nullable: false },
  ],
  initialCapacity: 8,
};

const CITY_SCHEMA: EntitySchema = {
  typeCode: "city",
  ownerSystem: "URB",
  fields: [{ name: "level", kind: "int32", nullable: false }],
  initialCapacity: 4,
};

interface World {
  api: KernelApi;
  bus: CommandBus;
  provinces: EntityStore;
  cities: EntityStore;
  accounts: AccountStore;
  log: DiagnosticsLog;
}

function buildWorld(): World {
  const bus = new CommandBus(DEFAULT_KERNEL_TUNABLES);
  const provinces = new EntityStore(PROVINCE_SCHEMA);
  const cities = new EntityStore(CITY_SCHEMA);
  const accounts = new AccountStore();
  const log = new DiagnosticsLog(DEFAULT_KERNEL_TUNABLES);
  const api = createKernelApi({ bus, stores: [provinces, cities], accounts, diagnostics: log });
  return { api, bus, provinces, cities, accounts, log };
}

const MOVE_TROOPS: CommandTypeDescriptor = {
  type: "mil.move-troops",
  minTargets: 1,
  maxTargets: 3,
  validatePayload: (p) => (typeof p.strength === "number" && Number.isFinite(p.strength) && p.strength >= 0 ? { ok: true } : { ok: false, field: "strength", reason: "must be a finite number >= 0" }),
};

function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    commandId: 1,
    type: "mil.move-troops",
    issuerKind: "player",
    issuerEntityId: 7,
    issuedDay: 4,
    scheduledDay: 5,
    priority: 0,
    targets: [11],
    payload: { strength: 100 },
    causeRef: "",
    ...overrides,
  };
}

// --------------------------------------------------- the coverage registrar
// every facade function this suite exercises is marked here; the final
// self-audit asserts the mark set equals the exported function set.

const exercised = new Set<string>();
function mark(group: string, fn: string): void {
  exercised.add(`${group}.${fn}`);
}

describe("kernel public API anchor (WBS-002044)", () => {
  // ------------------------------------------------------------ the shape
  it("exposes EXACTLY the 4 frozen groups, frozen, with the version constant", () => {
    const { api } = buildWorld();
    expect(Object.keys(api).sort()).toEqual(["commands", "diagnostics", "queries", "snapshots"]);
    expect(Object.isFrozen(api)).toBe(true);
    expect(Object.isFrozen(api.commands)).toBe(true);
    expect(Object.isFrozen(api.queries)).toBe(true);
    expect(Object.isFrozen(api.snapshots)).toBe(true);
    expect(Object.isFrozen(api.diagnostics)).toBe(true);
    expect(KERNEL_API_VERSION).toBe(1);
  });

  it("rejects malformed deps at the boundary with named codes (no facade over broken shapes)", () => {
    const { bus, accounts, log } = buildWorld();
    expect(() => createKernelApi({} as never)).toThrow(CorruptInputError);
    expect(() => createKernelApi({ bus: {}, stores: [], accounts, diagnostics: log } as never)).toThrow(/E-API-DEPS/);
    expect(() => createKernelApi({ bus, stores: [{}], accounts, diagnostics: log } as never)).toThrow(/E-API-DEPS/);
    expect(() => createKernelApi({ bus, stores: [], accounts: {}, diagnostics: log } as never)).toThrow(/E-API-DEPS/);
    expect(() => createKernelApi({ bus, stores: [], accounts, diagnostics: {} } as never)).toThrow(/E-API-DEPS/);
    // duplicate typeCodes in the register reject (codes are unique)
    const dup = new EntityStore(PROVINCE_SCHEMA);
    expect(() => createKernelApi({ bus, stores: [new EntityStore(PROVINCE_SCHEMA), dup], accounts, diagnostics: log })).toThrow(/E-API-DEPS/);
  });

  // ------------------------------------------------------------ commands
  it("commands: register + submit (queued) + runImmediate share the one pipeline", () => {
    const { api } = buildWorld();
    const applied: number[] = [];
    const hooks: CommandHooks = { apply: (env) => (applied.push(env.commandId), []) };
    api.commands.registerCommandType(MOVE_TROOPS, hooks);
    mark("commands", "registerCommandType");

    // queued path: NO result at submit; the result comes on the due day
    const queued = api.commands.submit(envelope({ commandId: 41, scheduledDay: 5 }));
    expect(queued.ok).toBe(true);
    mark("commands", "submit");
    expect(api.commands.queueLength()).toBe(1);
    mark("commands", "queueLength");
    expect(api.commands.hasSeen(41)).toBe(true);
    expect(api.commands.hasSeen(42)).toBe(false);
    mark("commands", "hasSeen");

    // applyDue runs on the bus (scheduler-level); here: immediate path
    const run = api.commands.runImmediate(envelope({ commandId: 42, scheduledDay: 4 }));
    expect(run.commandId).toBe(42);
    expect(run.status).toBe("executed");
    expect(applied).toEqual([42]);
    mark("commands", "runImmediate");

    // duplicate id rejected at the queue boundary (uniqueness)
    const dup = api.commands.submit(envelope({ commandId: 41 }));
    if (dup.ok) throw new Error("expected the duplicate commandId to reject");
    expect(dup.result.commandId).toBe(41);
    expect(dup.result.code).toBe("R-SCHEMA-FIELD");

    // malformed packets reject with the commandId-0 boundary sentinel
    const malformed = api.commands.submit({ ...envelope(), commandId: 0 });
    if (malformed.ok) throw new Error("expected the malformed packet to reject");
    expect(malformed.result.commandId).toBe(0);
    expect(malformed.result.stage).toBe(1);
  });

  // ------------------------------------------------------------- queries
  it("queries: frozen store rows, null for dead ids, named rejection for unknown typeCodes, register order", () => {
    const { api, provinces, cities } = buildWorld();
    const p0 = provinces.add({ population: 1_000_000, unrest: 0.02 });
    const p1 = provinces.add({ population: 250_000, unrest: 0.4 });
    provinces.remove(p0);
    cities.add({ level: 3 });

    expect(api.queries.storeTypeCodes()).toEqual(["province", "city"]);
    mark("queries", "storeTypeCodes");
    expect(api.queries.storeCount("province")).toBe(1);
    mark("queries", "storeCount");
    expect(api.queries.storeHas("province", p0)).toBe(false);
    expect(api.queries.storeHas("province", p1)).toBe(true);
    mark("queries", "storeHas");

    const row = api.queries.storeRow("province", p1);
    expect(row).toEqual({ population: 250_000, unrest: 0.4 });
    expect(Object.isFrozen(row)).toBe(true);
    expect(() => { (row as Record<string, number>).population = 1; }).toThrow(TypeError);
    expect(api.queries.storeRow("province", p0)).toBe(null); // dead id -> null, no throw
    mark("queries", "storeRow");

    expect(Array.from(api.queries.storeLiveIds("province"))).toEqual([p1]);
    mark("queries", "storeLiveIds");

    expect(() => api.queries.storeCount("continent")).toThrow(/E-API-STORE/);
  });

  it("queries: ledger balances/accounts/assets route to the three-family ledger", () => {
    const { api, accounts } = buildWorld();
    const treasury = accounts.createAccount("money", 7, "GAU");
    accounts.createAccount("goods", 7, "goods:wheat:t");
    accounts.debitCredit(treasury, accounts.createAccount("money", 9, "GAU"), 250.5);

    expect(api.queries.ledgerCount()).toBe(3);
    mark("queries", "ledgerCount");
    expect(api.queries.ledgerLookup("money", 7, "GAU")).toBe(treasury);
    expect(api.queries.ledgerLookup("goods", 8, "goods:wheat:t")).toBe(null);
    mark("queries", "ledgerLookup");
    expect(api.queries.ledgerBalance(treasury)).toBe(-250.5);
    expect(api.queries.ledgerBalance(9999)).toBe(null); // unknown account -> null, no throw
    mark("queries", "ledgerBalance");
    const info = api.queries.ledgerAccountInfo(treasury);
    expect(info).not.toBe(null);
    expect(info?.family).toBe("money");
    expect(info?.unit).toBe("GAU");
    expect(api.queries.ledgerAccountInfo(9999)).toBe(null);
    mark("queries", "ledgerAccountInfo");
    expect([...api.queries.ledgerAssets()].sort()).toEqual(["goods:goods:wheat:t", "money:GAU"]); // interned keys are "family:assetId"
    mark("queries", "ledgerAssets");
  });

  // ----------------------------------------------------------- snapshots
  it("snapshots: immutable build, publish delivers {snapshot, delta} in registration order, unsubscribe is idempotent", () => {
    const { api, provinces } = buildWorld();
    provinces.add({ population: 100, unrest: 0.1 });

    const built = api.snapshots.build(1);
    expect(built.day).toBe(1);
    expect(built.version).toBe(1);
    expect(Object.isFrozen(built)).toBe(true);
    mark("snapshots", "build");

    const order: string[] = [];
    const seen: { delta: unknown; day: number }[] = [];
    const offA = api.snapshots.subscribe((d) => { order.push("A"); seen.push({ delta: d.delta, day: d.day }); });
    const offB = api.snapshots.subscribe(() => { order.push("B"); });
    mark("snapshots", "subscribe");

    expect(api.snapshots.lastPublished()).toBe(null);
    mark("snapshots", "lastPublished");

    // first publish: delta is null (no previous snapshot)
    const first = api.snapshots.publish(1);
    expect(first.day).toBe(1);
    expect(first.delta).toBe(null);
    expect(first.apiVersion).toBe(KERNEL_API_VERSION);
    mark("snapshots", "publish");
    expect(order).toEqual(["A", "B"]); // registration order — deterministic
    expect(seen[0]?.delta).toBe(null);

    // a change -> the second publish carries a real delta
    provinces.add({ population: 200, unrest: 0.2 });
    const second = api.snapshots.publish(2);
    expect(second.delta).not.toBe(null);
    expect(second.delta?.ops.length).toBeGreaterThan(0);
    expect(api.snapshots.lastPublished()).toBe(second.snapshot);

    // unsubscribe stops delivery; the idempotent second call is a no-op
    offB();
    offB();
    order.length = 0;
    api.snapshots.publish(3);
    expect(order).toEqual(["A"]);

    offA();
    order.length = 0;
    api.snapshots.publish(4);
    expect(order).toEqual([]);

    // a non-function listener rejects at the boundary
    expect(() => api.snapshots.subscribe(null as never)).toThrow(/E-API-SUBSCRIBE/);
  });

  // --------------------------------------------------------- diagnostics
  it("diagnostics: records/domains/counts route to the log; explanations enforce the 5-factor cap", () => {
    const { api, log } = buildWorld();
    log.push({ day: 1, level: "info", systemCode: "KRN", category: "api.push", entityRef: "", code: "API-ONE", data: "" });
    log.push({ day: 2, level: "warn", systemCode: "ECO", category: "api.push", entityRef: "", code: "ECO-ONE", data: "" });

    expect(api.diagnostics.domains()).toEqual(["KRN", "ECO"]); // SYSTEM_CODES table order
    mark("diagnostics", "domains");
    const records = api.diagnostics.records("KRN");
    expect(records.length).toBe(1);
    expect((records[0] as { code: string }).code).toBe("API-ONE");
    mark("diagnostics", "records");
    expect(api.diagnostics.recordCount("KRN")).toBe(1);
    expect(api.diagnostics.recordCount("GEO")).toBe(0);
    mark("diagnostics", "recordCount");
    expect(api.diagnostics.dropped("KRN")).toBe(0);
    mark("diagnostics", "dropped");
    expect(api.diagnostics.samplingDropped()).toBe(0);
    mark("diagnostics", "samplingDropped");
    expect(api.diagnostics.bufferCapacity()).toBe(DEFAULT_KERNEL_TUNABLES.diagnosticsBufferCap);
    mark("diagnostics", "bufferCapacity");

    const factor = (i: number) => ({ key: `factor.${i}`, weight: 0.5, value: 10 * i });
    const explanation = api.diagnostics.buildExplanation({
      decisionRef: "dec:2044",
      topFactors: [factor(1), factor(2), factor(3)],
      alternatives: [],
      expectedOutcome: "front holds",
      causeRef: "evt:70",
    });
    expect(explanation.decisionRef).toBe("dec:2044");
    expect(explanation.topFactors.length).toBe(3);
    mark("diagnostics", "buildExplanation");
    expect(() =>
      api.diagnostics.buildExplanation({
        decisionRef: "dec:2045",
        topFactors: [factor(1), factor(2), factor(3), factor(4), factor(5), factor(6)],
        alternatives: [],
        expectedOutcome: "x",
        causeRef: "",
      }),
    ).toThrow();
  });

  // ------------------------------------------------- the message contract
  it("Worker message contract: every request kind decodes and dispatches to its response kind, version stamped", () => {
    const { api, provinces, accounts, log } = buildWorld();
    api.commands.registerCommandType(MOVE_TROOPS, {});
    const pid = provinces.add({ population: 100, unrest: 0.1 });
    const treasury = accounts.createAccount("money", 7, "GAU");
    log.push({ day: 1, level: "info", systemCode: "KRN", category: "api.msg", entityRef: "", code: "API-MSG", data: "" });

    const cases: { raw: Record<string, unknown>; kind: string; check: (r: KernelApiResponse) => void }[] = [
      { raw: { kernelApiVersion: 1, kind: "command.submit", envelope: envelope({ commandId: 90, scheduledDay: 9 }) }, kind: "command.submitted", check: (r) => { expect((r as { outcome: { ok: boolean } }).outcome.ok).toBe(true); } },
      { raw: { kernelApiVersion: 1, kind: "command.run", envelope: envelope({ commandId: 91, scheduledDay: 4 }) }, kind: "command.run-result", check: (r) => { expect((r as { result: { status: string } }).result.status).toBe("executed"); } },
      { raw: { kernelApiVersion: 1, kind: "query.store-count", typeCode: "province" }, kind: "query.store-count", check: (r) => { expect((r as { count: number }).count).toBe(1); } },
      { raw: { kernelApiVersion: 1, kind: "query.store-row", typeCode: "province", id: pid }, kind: "query.store-row", check: (r) => { expect((r as { row: { population: number } | null }).row?.population).toBe(100); } },
      { raw: { kernelApiVersion: 1, kind: "query.ledger-balance", accountId: treasury }, kind: "query.ledger-balance", check: (r) => { expect((r as { balance: number | null }).balance).toBe(0); } },
      { raw: { kernelApiVersion: 1, kind: "query.ledger-account", accountId: treasury }, kind: "query.ledger-account", check: (r) => { expect((r as { info: { family: string } | null }).info?.family).toBe("money"); } },
      { raw: { kernelApiVersion: 1, kind: "query.ledger-lookup", family: "money", owner: 7, assetId: "GAU" }, kind: "query.ledger-lookup", check: (r) => { expect((r as { accountId: number | null }).accountId).toBe(treasury); } },
      { raw: { kernelApiVersion: 1, kind: "query.ledger-count" }, kind: "query.ledger-count", check: (r) => { expect((r as { count: number }).count).toBe(1); } },
      { raw: { kernelApiVersion: 1, kind: "snapshot.build", day: 2 }, kind: "snapshot.built", check: (r) => { expect((r as { snapshot: { day: number } }).snapshot.day).toBe(2); } },
      { raw: { kernelApiVersion: 1, kind: "snapshot.publish", day: 2 }, kind: "snapshot.published", check: (r) => { expect((r as { delivery: { day: number } }).delivery.day).toBe(2); } },
      { raw: { kernelApiVersion: 1, kind: "snapshot.last" }, kind: "snapshot.last", check: (r) => { expect((r as { snapshot: { day: number } | null }).snapshot?.day).toBe(2); } },
      { raw: { kernelApiVersion: 1, kind: "diagnostics.domains" }, kind: "diagnostics.domains", check: (r) => { expect((r as unknown as { domains: string[] }).domains).toContain("KRN"); } },
      { raw: { kernelApiVersion: 1, kind: "diagnostics.records", systemCode: "KRN" }, kind: "diagnostics.records", check: (r) => { expect((r as { records: { length: number } }).records.length).toBe(1); } },
      { raw: { kernelApiVersion: 1, kind: "diagnostics.stats" }, kind: "diagnostics.stats", check: (r) => { expect((r as unknown as { bufferCapacity: number }).bufferCapacity).toBeGreaterThan(0); } },
    ];

    for (const c of cases) {
      const decoded = decodeKernelApiRequest(c.raw); // no throw for every legal kind
      expect(decoded.kind).toBe(c.raw.kind);
      const response = dispatchKernelApiRequest(api, c.raw);
      expect(response.kind).toBe(c.kind);
      expect((response as { kernelApiVersion: number }).kernelApiVersion).toBe(KERNEL_API_VERSION);
      c.check(response);
      // the response is JSON-round-trip safe (the Worker channel shape)
      const back = JSON.parse(encodeKernelApiResponse(response)) as KernelApiResponse;
      expect(back).toEqual(response);
    }
  });

  it("Worker message contract: boundary rejections are named, total and version-gated", () => {
    const { api } = buildWorld();
    const rejects: [unknown, RegExp][] = [
      ["not-an-object", /E-API-PACKET/],
      [{ kind: "query.ledger-count" }, /E-API-VERSION/], // missing version
      [{ kernelApiVersion: 2, kind: "query.ledger-count" }, /E-API-VERSION/], // future version
      [{ kernelApiVersion: 1.5, kind: "query.ledger-count" }, /E-API-VERSION/],
      [{ kernelApiVersion: 1, kind: "query.ledger-nope" }, /E-API-KIND/],
      [{ kernelApiVersion: 1, kind: "query.ledger-count", extra: 1 }, /E-API-FIELD/], // frozen packet
      [{ kernelApiVersion: 1, kind: "query.store-row", typeCode: "province" }, /E-API-FIELD/], // missing id
      [{ kernelApiVersion: 1, kind: "query.store-row", typeCode: "province", id: -3 }, /E-API-FIELD/],
      [{ kernelApiVersion: 1, kind: "query.ledger-balance", accountId: "seven" }, /E-API-FIELD/],
      [{ kernelApiVersion: 1, kind: "query.ledger-lookup", family: "land", owner: 1, assetId: "x" }, /E-API-FIELD/], // bad family
      [{ kernelApiVersion: 1, kind: "query.ledger-lookup", family: "money", owner: -1, assetId: "x" }, /E-API-FIELD/],
      [{ kernelApiVersion: 1, kind: "query.ledger-lookup", family: "money", owner: 1, assetId: "" }, /E-API-FIELD/],
      [{ kernelApiVersion: 1, kind: "snapshot.build", day: -1 }, /E-API-FIELD/],
      [{ kernelApiVersion: 1, kind: "diagnostics.records", systemCode: "" }, /E-API-FIELD/],
    ];
    for (const [raw, pattern] of rejects) {
      expect(() => decodeKernelApiRequest(raw), JSON.stringify(raw)).toThrow(pattern);
      expect(() => dispatchKernelApiRequest(api, raw), JSON.stringify(raw)).toThrow(pattern);
    }
    // a rejected packet never touched state: the store register is intact
    expect(api.queries.storeTypeCodes()).toEqual(["province", "city"]);
  });

  // ------------------------------------------------- the coverage audit
  it("SELF-AUDIT: every exported facade function has a contract test in this suite (100 percent)", () => {
    const { api } = buildWorld();
    const expected: string[] = [];
    for (const group of ["commands", "queries", "snapshots", "diagnostics"] as const) {
      const fns = Object.keys(api[group]);
      expect(fns.length).toBeGreaterThan(0);
      for (const fn of fns) expected.push(`${group}.${fn}`);
    }
    const missing = expected.filter((name) => !exercised.has(name));
    expect(missing, `functions without a contract test: ${missing.join(", ")}`).toEqual([]);
    // every mark this suite made maps to a live exported function
    expect(exercised.size).toBe(expected.length);
  });
});
