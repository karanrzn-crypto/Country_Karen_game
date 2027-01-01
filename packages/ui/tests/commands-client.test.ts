/**
 * packages/ui/tests/commands-client.test.ts — TC-0459: the Command Bus
 * client on the UI side (WBS-038046, UIX#Data-flow rule 2,
 * KRN#command-bus).
 *
 * THE ACCEPTANCE (the task's own words):
 *   1. "100% of registry command types have typed schemas" — the client
 *      REFUSES to construct over a registry entry without a full payload
 *      descriptor; the seeded registry's every type carries one.
 *   2. "Malformed messages are blocked in 100 of 100 fuzz cases" — a
 *      SEEDED fuzzer builds 100 malformed drafts (wrong field kinds,
 *      unknown types, unknown payload fields, missing required fields,
 *      bound violations, non-plain objects...); every one is refused
 *      with a typed code and NOTHING reaches the channel (the wire
 *      stays empty and no commandId is consumed).
 *   3. "Each command gets exactly one result" — the promise resolves on
 *      the first result; a SECOND result for the same commandId refuses
 *      with UIX-CMD-DOUBLE-RESULT; an unknown commandId refuses too.
 *
 * Plus the contract locks: the 10-field envelope mirror (field-for-field
 * against the kernel packet), the u64 ascending commandIds, the frozen
 * outbound message, and the target-count bounds.
 */
import { describe, expect, it } from "vitest";
import {
  CommandClientRefusal,
  createCommandBusClient,
  type CommandDraft,
  type UiCommandTypeSchema,
} from "../src/commands/client.ts";
import { createSeededPrng, deriveSeed, logSeed } from "@farmandeh/test-utils";

const DEFAULT_SEED_BASE = 20260102;
const SUITE_SEED = deriveSeed(DEFAULT_SEED_BASE, "TC-0459-commands-client");
logSeed("TC-0459", SUITE_SEED);

// ------------------------------------------------------------- helpers

/**
 * The seeded registry — the shape the domain catalogs will inject. The
 * type codes come from the spec's own examples (the WAR move command of
 * the 11-command catalogue, UIX#Contextual-panels; the infrastructure
 * project commission, proposed `inf/project/commission`) plus a diplomacy
 * example — content is domain-owned, this only locks the MECHANISM.
 */
const REGISTRY: readonly UiCommandTypeSchema[] = [
  {
    type: "war/move",
    minTargets: 1,
    maxTargets: 1,
    payload: {
      destinationProvince: { kind: "entity-id", required: true },
      speed: { kind: "string", required: false, maxLength: 16 },
    },
  },
  {
    type: "inf/project/commission",
    minTargets: 1,
    maxTargets: 8,
    payload: {
      projectKind: { kind: "string", required: true, maxLength: 32 },
      budgetGau: { kind: "number", required: true, min: 0 },
      strict: { kind: "boolean", required: false },
    },
  },
  {
    type: "dip/alliance-offer",
    minTargets: 1,
    maxTargets: 1,
    payload: {
      treatyKind: { kind: "string", required: true, maxLength: 24 },
      clauses: { kind: "string-array", required: false, maxItems: 12 },
    },
  },
];

interface SpyChannel {
  messages: unknown[];
  postMessage(message: unknown): void;
}

function spyChannel(): SpyChannel {
  return {
    messages: [],
    postMessage(message: unknown) {
      this.messages.push(message);
    },
  };
}

function validDraft(overrides: Partial<CommandDraft> = {}): CommandDraft {
  return {
    type: "war/move",
    issuerKind: "player",
    issuerEntityId: 440,
    issuedDay: 1200,
    scheduledDay: 1200,
    priority: 0,
    targets: [8102],
    payload: { destinationProvince: 9155 },
    causeRef: "decision-42",
    ...overrides,
  };
}

/** Catch a typed refusal and return its code (the wave-19 assertion pattern). */
function refusalOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && "code" in error) return (error as { code: string }).code;
    throw error;
  }
  throw new Error("expected a typed refusal");
}

// ------------------------------------------------------------- the suite

describe("TC-0459 — the Command Bus client (WBS-038046)", () => {
  it("case 1 — 100% of registry command types have typed schemas; a schema-less entry refuses construction", () => {
    expect(REGISTRY.length).toBe(3);
    expect(() => createCommandBusClient(REGISTRY, spyChannel())).not.toThrow();
    // a registry entry without a payload descriptor is refused
    const bad = [{ type: "x/y", minTargets: 0, maxTargets: 1, payload: undefined as never }];
    expect(() => createCommandBusClient(bad, spyChannel())).toThrowError(CommandClientRefusal);
    try {
      createCommandBusClient(bad, spyChannel());
    } catch (error) {
      expect((error as CommandClientRefusal).code).toBe("UIX-CMD-REGISTRY");
    }
    // duplicate entries and bad target bounds refuse too
    expect(() => createCommandBusClient([...REGISTRY, REGISTRY[0]!], spyChannel())).toThrowError(CommandClientRefusal);
    expect(refusalOf(() => createCommandBusClient([...REGISTRY, REGISTRY[0]!], spyChannel()))).toBe("UIX-CMD-REGISTRY");
    const inverted = [{ type: "x/y", minTargets: 2, maxTargets: 1, payload: {} }];
    expect(refusalOf(() => createCommandBusClient(inverted, spyChannel()))).toBe("UIX-CMD-REGISTRY");
  });

  it("case 2 — malformed messages are blocked in 100 of 100 seeded fuzz cases (nothing reaches the wire)", () => {
    const prng = createSeededPrng(SUITE_SEED);
    const channel = spyChannel();
    const fuzzClient = createCommandBusClient(REGISTRY, channel);
    let blocked = 0;
    const codes = new Set<string>();
    for (let trial = 0; trial < 100; trial += 1) {
      const draft: Record<string, unknown> = { ...validDraft() };
      const mutation = prng.int(10);
      switch (mutation) {
        case 0:
          draft["type"] = "not/a/registered/type";
          break;
        case 1:
          draft["issuerKind"] = "senator";
          break;
        case 2:
          draft["issuerEntityId"] = -5;
          break;
        case 3:
          draft["scheduledDay"] = 1199; // before issuedDay 1200
          break;
        case 4:
          draft["targets"] = "8102";
          break;
        case 5:
          draft["payload"] = { destinationProvince: "nine-one-five-five" };
          break;
        case 6:
          draft["payload"] = { destinationProvince: 9155, surprise: true };
          break;
        case 7:
          draft["payload"] = {}; // missing the required field
          break;
        case 8:
          draft["priority"] = 0.5;
          break;
        default:
          draft["type"] = 42;
          break;
      }
      let refused = false;
      try {
        fuzzClient.submit(draft as unknown as CommandDraft);
      } catch (error) {
        refused = true;
        expect(error).toBeInstanceOf(CommandClientRefusal);
        codes.add((error as CommandClientRefusal).code);
      }
      expect(refused).toBe(true); // every fuzz case is blocked
      blocked += 1;
    }
    expect(blocked).toBe(100);
    expect(channel.messages.length).toBe(0); // the wire stayed EMPTY
    expect(fuzzClient.sentCount).toBe(0); // no commandId consumed
    // the fuzz hit a spread of refusal families (type/field/payload)
    expect(codes.has("UIX-CMD-TYPE") || codes.has("UIX-CMD-FIELD")).toBe(true);
    expect(codes.has("UIX-CMD-PAYLOAD")).toBe(true);
  });

  it("case 3 — each command gets exactly one result (double and unknown results refuse)", async () => {
    const channel = spyChannel();
    const client = createCommandBusClient(REGISTRY, channel);
    const promise = client.submit(validDraft());
    expect(channel.messages.length).toBe(1);
    const sent = channel.messages[0] as { kind: string; command: Record<string, unknown> };
    expect(sent.kind).toBe("command");
    let resolved: unknown = null;
    const capture = promise.then((value) => {
      resolved = value;
    });
    // the one result resolves the promise
    const result = client.onResult({
      commandId: 1,
      status: "executed",
      stage: 5,
      code: null,
      effectiveness: 0.9,
      explanationRef: "exp-1",
      eventIds: [77],
      rescheduledDay: null,
    });
    expect(result.commandId).toBe(1);
    expect(result.status).toBe("executed");
    // a SECOND result for the same command refuses
    expect(
      refusalOf(() =>
        client.onResult({
          commandId: 1,
          status: "rejected",
          stage: 3,
          code: "R-PRE-STATE",
          effectiveness: 0,
          explanationRef: "exp-2",
          eventIds: [],
          rescheduledDay: null,
        }),
      ),
    ).toBe("UIX-CMD-DOUBLE-RESULT");
    // an unknown commandId refuses
    expect(
      refusalOf(() =>
        client.onResult({
          commandId: 999,
          status: "executed",
          stage: 5,
          code: null,
          effectiveness: 1,
          explanationRef: "",
          eventIds: [],
          rescheduledDay: null,
        }),
      ),
    ).toBe("UIX-CMD-UNKNOWN-RESULT");
    // the promise resolved exactly once with the FIRST result
    await capture;
    expect(resolved).toEqual(result);
  });

  it("case 4 — the 10-field envelope mirror: field-for-field packet, u64 ascending ids, frozen outbound", () => {
    const channel = spyChannel();
    const client = createCommandBusClient(REGISTRY, channel);
    void client.submit(validDraft());
    void client.submit(
      validDraft({
        type: "dip/alliance-offer",
        targets: [200],
        payload: { treatyKind: "defence", clauses: ["mutual-defence"] },
        causeRef: "",
      }),
    );
    expect(channel.messages.length).toBe(2);
    const [m1, m2] = channel.messages as [{ command: Record<string, unknown> }, { command: Record<string, unknown> }];
    // commandIds are unique ascending starting at 1
    expect(m1.command["commandId"]).toBe(1);
    expect(m2.command["commandId"]).toBe(2);
    // the EXACTLY-10 packet fields (the KRN#command-bus envelope table)
    expect(Object.keys(m1.command).sort()).toEqual([
      "causeRef",
      "commandId",
      "issuedDay",
      "issuerEntityId",
      "issuerKind",
      "payload",
      "priority",
      "scheduledDay",
      "targets",
      "type",
    ]);
    // the field values survive the crossing
    expect(m1.command["type"]).toBe("war/move");
    expect(m1.command["issuerKind"]).toBe("player");
    expect(m1.command["causeRef"]).toBe("decision-42");
    expect(m1.command["targets"]).toEqual([8102]);
    expect(m1.command["payload"]).toEqual({ destinationProvince: 9155 });
    // the outbound message is frozen (read-only from here on)
    expect(Object.isFrozen(m1.command)).toBe(true);
    expect(Object.isFrozen(m1.command["targets"])).toBe(true);
    expect(Object.isFrozen(m1.command["payload"])).toBe(true);
    // both promises still pending until their results arrive
    client.onResult({
      commandId: 1,
      status: "delayed",
      stage: 4,
      code: "R-GATE-DELAYED",
      effectiveness: 1,
      explanationRef: "gate",
      eventIds: [],
      rescheduledDay: 1210,
    });
    client.onResult({
      commandId: 2,
      status: "rejected",
      stage: 2,
      code: "R-AUTH-SOVEREIGN",
      effectiveness: 0,
      explanationRef: "auth",
      eventIds: [],
      rescheduledDay: null,
    });
  });

  it("case 5 — the target-count bounds + the malformed result refusals", () => {
    const channel = spyChannel();
    const client = createCommandBusClient(REGISTRY, channel);
    // war/move takes exactly 1 target
    expect(refusalOf(() => client.submit(validDraft({ targets: [] })))).toBe("UIX-CMD-FIELD");
    expect(refusalOf(() => client.submit(validDraft({ targets: [1, 2] })))).toBe("UIX-CMD-FIELD");
    // inf/project/commission takes 1..8
    const wide = validDraft({
      type: "inf/project/commission",
      targets: [1, 2, 3, 4, 5, 6, 7, 8],
      payload: { projectKind: "railway", budgetGau: 1200.5 },
    });
    expect(() => client.submit(wide)).not.toThrow();
    expect(
      refusalOf(() =>
        client.submit(
          validDraft({
            type: "inf/project/commission",
            targets: [1, 2, 3, 4, 5, 6, 7, 8, 9],
            payload: { projectKind: "railway", budgetGau: 1 },
          }),
        ),
      ),
    ).toBe("UIX-CMD-FIELD");
    // malformed result intakes
    expect(refusalOf(() => client.onResult(null))).toBe("UIX-CMD-RESULT");
    expect(refusalOf(() => client.onResult({ commandId: 1, status: "vanished" }))).toBe("UIX-CMD-RESULT");
    expect(
      refusalOf(() => client.onResult({ commandId: 1, status: "executed", stage: 9, effectiveness: 1 })),
    ).toBe("UIX-CMD-RESULT");
    expect(
      refusalOf(() => client.onResult({ commandId: 1, status: "executed", stage: 5, effectiveness: 2 })),
    ).toBe("UIX-CMD-RESULT");
    // a rejected result without a stage refuses (WBS-002023 lock)
    expect(
      refusalOf(() => client.onResult({ commandId: 1, status: "rejected", stage: null, effectiveness: 0 })),
    ).toBe("UIX-CMD-RESULT");
    // a delayed result without rescheduledDay refuses
    expect(
      refusalOf(() =>
        client.onResult({ commandId: 1, status: "delayed", stage: 4, effectiveness: 1, rescheduledDay: null }),
      ),
    ).toBe("UIX-CMD-RESULT");
  });

  it("case 6 — the descriptor-kind matrix: all 6 field kinds, wrong types and every bound family refuse", () => {
    const channel = spyChannel();
    const matrix: UiCommandTypeSchema[] = [
      {
        type: "tst/matrix",
        minTargets: 0,
        maxTargets: 1,
        payload: {
          name: { kind: "string", required: true, maxLength: 8 },
          ratio: { kind: "number", required: true, min: 0, max: 1 },
          count: { kind: "integer", required: true, min: 1, max: 10 },
          flag: { kind: "boolean", required: false },
          owner: { kind: "entity-id", required: true },
          tags: { kind: "string-array", required: false, maxItems: 2 },
        },
      },
    ];
    const client = createCommandBusClient(matrix, channel);
    const base = {
      type: "tst/matrix",
      issuerKind: "player" as const,
      issuerEntityId: 1,
      issuedDay: 1,
      scheduledDay: 1,
      priority: 0,
      targets: [],
      causeRef: "",
    };
    // the all-kinds-valid pass
    expect(() =>
      client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 3, flag: true, owner: 7, tags: ["x", "y"] } }),
    ).not.toThrow();
    // wrong types per kind
    expect(refusalOf(() => client.submit({ ...base, payload: { name: 9, ratio: 0.5, count: 3, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: "half", count: 3, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 2.5, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 3, flag: "yes", owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 3, owner: -1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 3, owner: 1, tags: "nope" } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 3, owner: 1, tags: ["a", 2] } }))).toBe("UIX-CMD-PAYLOAD");
    // bound violations per kind
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abcdefghi", ratio: 0.5, count: 3, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: -0.1, count: 3, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 1.1, count: 3, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 0, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 11, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: 0.5, count: 3, owner: 1, tags: ["a", "b", "c"] } }))).toBe("UIX-CMD-PAYLOAD");
    // a NaN number refuses (non-finite)
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "abc", ratio: Number.NaN, count: 3, owner: 1 } }))).toBe("UIX-CMD-PAYLOAD");
    // the envelope field families not hit by the fuzzer
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "a", ratio: 0.1, count: 1, owner: 1 }, issuerKind: 7 as never }))).toBe("UIX-CMD-FIELD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "a", ratio: 0.1, count: 1, owner: 1 }, issuedDay: -1 }))).toBe("UIX-CMD-FIELD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "a", ratio: 0.1, count: 1, owner: 1 }, scheduledDay: -1 }))).toBe("UIX-CMD-FIELD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "a", ratio: 0.1, count: 1, owner: 1 }, causeRef: 5 as never }))).toBe("UIX-CMD-FIELD");
    expect(refusalOf(() => client.submit({ ...base, payload: { name: "a", ratio: 0.1, count: 1, owner: 1 }, targets: [1.5] }))).toBe("UIX-CMD-FIELD");
    // a non-plain draft / payload refuses
    expect(refusalOf(() => client.submit(null as never))).toBe("UIX-CMD-FIELD");
    expect(refusalOf(() => client.submit({ ...base, payload: null as never }))).toBe("UIX-CMD-PAYLOAD");
    // the malformed result families not hit yet
    expect(refusalOf(() => client.onResult({ commandId: 0, status: "executed", stage: 5, effectiveness: 1 }))).toBe("UIX-CMD-RESULT");
    expect(refusalOf(() => client.onResult({ commandId: 2, status: "executed", stage: 5, effectiveness: Number.NaN }))).toBe("UIX-CMD-RESULT");
    expect(refusalOf(() => client.onResult({ commandId: 2, status: "executed", stage: 5, effectiveness: 1, eventIds: [0] }))).toBe("UIX-CMD-RESULT");
    expect(refusalOf(() => client.onResult({ commandId: 2, status: "executed", stage: 5, effectiveness: 1, explanationRef: 9 }))).toBe("UIX-CMD-RESULT");
    expect(refusalOf(() => client.onResult({ commandId: 2, status: "executed", stage: 5, effectiveness: 1, rescheduledDay: -3 }))).toBe("UIX-CMD-RESULT");
    // everything refused so far sent NOTHING extra beyond the one valid submit
    expect(channel.messages.length).toBe(1);
  });
});
