/**
 * @tst-id TC-0045
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-002038
 * @tst-wbs WBS-002038
 * @tst-owner KRN
 * @tst-status active
 *
 * Command pipeline rejection codes with golden fixtures (WBS-002038
 * acceptance): EXACTLY 60 golden commands, each asserting its EXACT result
 * record (status, stage, code, effectiveness, explanationRef, eventIds,
 * rescheduledDay) against frozen literals:
 *  - every one of the 14 rejection codes fires at least once;
 *  - every pipeline stage 1..5 decides at least once (+ the queue level);
 *  - AI-issued and player-issued variants of the same command produce
 *    IDENTICAL results (KRN#AI rule 1 — one bus, no privileged path);
 *  - delayed commands re-enter the queue and execute on the new day;
 *  - applyDue returns results in the frozen (day, priority, id) order;
 *  - every golden record survives the fixed-key-order serialisation
 *    round-trip byte-identically;
 *  - contract violations inside hooks are E-FAULTs (no result record).
 */
import { describe, expect, it } from "vitest";
import { CommandBus } from "../src/kernel/commands/bus.ts";
import type { CommandHooks, CommandEnvelope, CommandTypeDescriptor, StageOutcome } from "../src/kernel/commands/bus.ts";
import { REJECTION_CODES, serialiseCommandResult, parseCommandResult, stageOfRejection } from "../src/kernel/commands/results.ts";
import type { CommandResult } from "../src/kernel/commands/results.ts";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";
import type { KernelTunables } from "../src/kernel/tunables.ts";

// ─── fixture catalog: deterministic hooks keyed off envelope/payload values ──

const TAX: CommandTypeDescriptor = {
  type: "policy.tax",
  minTargets: 1,
  maxTargets: 1,
  validatePayload: (p) => {
    for (const key of Object.keys(p)) {
      if (!["rate", "pre", "gate", "cap", "events"].includes(key)) {
        return { ok: false, field: key, reason: `unknown payload field "${key}"` };
      }
    }
    if (typeof p.rate !== "number" || p.rate < 0) {
      return { ok: false, field: "rate", reason: "must be a number >= 0" };
    }
    return { ok: true };
  },
};

const PACT: CommandTypeDescriptor = {
  type: "dip.pact",
  minTargets: 2,
  maxTargets: 4,
  validatePayload: (p) => {
    for (const key of Object.keys(p)) {
      if (!["kind", "pre", "gate", "cap", "events"].includes(key)) {
        return { ok: false, field: key, reason: `unknown payload field "${key}"` };
      }
    }
    if (typeof p.kind !== "string" || p.kind.length === 0) {
      return { ok: false, field: "kind", reason: "must be a non-empty string" };
    }
    return { ok: true };
  },
};

const MOVE: CommandTypeDescriptor = {
  type: "mil.move",
  minTargets: 0,
  maxTargets: 3,
  validatePayload: (p) => {
    for (const key of Object.keys(p)) {
      if (!["troops", "pre", "gate", "cap", "events"].includes(key)) {
        return { ok: false, field: key, reason: `unknown payload field "${key}"` };
      }
    }
    if (typeof p.troops !== "number" || !Number.isInteger(p.troops) || p.troops <= 0) {
      return { ok: false, field: "troops", reason: "must be an integer > 0" };
    }
    return { ok: true };
  },
};

const HOOKS: CommandHooks = {
  authority: (env): StageOutcome => {
    if (env.issuerEntityId === 404) return { kind: "reject", code: "R-AUTH-ISSUER", explanationRef: "fixture: issuer 404 has no authority" };
    if (env.targets.includes(13)) return { kind: "reject", code: "R-AUTH-SOVEREIGN", explanationRef: "fixture: target 13 is sovereign-locked" };
    if (env.type === "policy.tax" && env.targets[0] === 7) return { kind: "reject", code: "R-AUTH-OWNER", explanationRef: "fixture: province 7 is not owned by the issuer" };
    return { kind: "pass" };
  },
  preconditions: (env): StageOutcome => {
    if (env.payload.pre === "state") return { kind: "reject", code: "R-PRE-STATE", explanationRef: "fixture: precondition state missing" };
    if (env.payload.pre === "resource") return { kind: "reject", code: "R-PRE-RESOURCE", explanationRef: "fixture: not enough resources" };
    if (env.payload.pre === "conflict") return { kind: "reject", code: "R-PRE-CONFLICT", explanationRef: "fixture: conflicting order in flight" };
    return { kind: "pass" };
  },
  gate: (env): StageOutcome => {
    if (env.payload.gate === "block") return { kind: "reject", code: "R-GATE-BLOCKED", explanationRef: "fixture: parliament blocked the motion" };
    // a stateless fixture gate: it delays exactly ONCE, to the fixed day 13
    // (a real gate consults state; this one keys off the scheduled day)
    if (env.payload.gate === "delay") {
      return env.scheduledDay < 13
        ? { kind: "delay", newDay: 13, explanationRef: "fixture: parliament delayed the vote" }
        : { kind: "pass" };
    }
    if (env.payload.gate === "delay-bad") return { kind: "delay", newDay: env.scheduledDay, explanationRef: "fixture: broken delay" };
    if (env.payload.gate === "amend") return { kind: "amend", payload: { ...env.payload, amended: true }, explanationRef: "fixture: parliament amended the motion" };
    return { kind: "pass" };
  },
  capacity: (env): StageOutcome => {
    const cap = env.payload.cap;
    if (typeof cap === "number") return { kind: "scale", effectiveness: cap, explanationRef: "fixture: capacity scaled by infrastructure" };
    return { kind: "scale", effectiveness: 1, explanationRef: "" };
  },
  apply: (env) => (Array.isArray(env.payload.events) ? [...(env.payload.events as number[])] : [env.commandId]),
};

function newBus(tunables: KernelTunables = DEFAULT_KERNEL_TUNABLES): CommandBus {
  const bus = new CommandBus(tunables);
  bus.registerCommandType(TAX, HOOKS);
  bus.registerCommandType(PACT, HOOKS);
  bus.registerCommandType(MOVE, HOOKS);
  return bus;
}

/** A structurally valid envelope with deterministic defaults. */
function env(commandId: number, over: Record<string, unknown> = {}): CommandEnvelope {
  return {
    commandId,
    type: "policy.tax",
    issuerKind: "player",
    issuerEntityId: 1,
    issuedDay: 5,
    scheduledDay: 10,
    priority: 0,
    targets: [1],
    payload: { rate: 0.1 },
    causeRef: "ctx",
    ...over,
  } as CommandEnvelope;
}

// expected-record builders — PLAIN LITERALS, deliberately NOT the module's
// own result constructors (the golden must be independent of the code under test)
function rej(commandId: number, stage: number | null, code: string, explanationRef: string): CommandResult {
  return { commandId, status: "rejected", stage, code: code as CommandResult["code"], effectiveness: 0, explanationRef, eventIds: [], rescheduledDay: null };
}
function exe(commandId: number, effectiveness: number, explanationRef: string, eventIds: number[]): CommandResult {
  return { commandId, status: "executed", stage: 5, code: null, effectiveness, explanationRef, eventIds, rescheduledDay: null };
}
function amd(commandId: number, effectiveness: number, explanationRef: string, eventIds: number[]): CommandResult {
  return { commandId, status: "amended", stage: 4, code: "R-GATE-AMENDED", effectiveness, explanationRef, eventIds, rescheduledDay: null };
}
function dly(commandId: number, newDay: number, explanationRef: string): CommandResult {
  return { commandId, status: "delayed", stage: 4, code: "R-GATE-DELAYED", effectiveness: 1, explanationRef, eventIds: [], rescheduledDay: newDay };
}

/** schedule() boundary outcome (ok = QUEUED; !ok carries the one result). */
interface ScheduleBoundary {
  readonly ok: boolean;
  readonly result?: CommandResult;
}

interface GoldenCase {
  readonly name: string;
  readonly act: () => CommandResult | CommandResult[] | ScheduleBoundary | ScheduleBoundary[];
  readonly expected: CommandResult | CommandResult[] | ScheduleBoundary | ScheduleBoundary[] | { readonly throws: RegExp };
}

const CAP_ONE: KernelTunables = { ...DEFAULT_KERNEL_TUNABLES, commandQueueCap: 1 };

const CASES: GoldenCase[] = [
  // ── stage 1 — envelope malformations (boundary: commandId 0) ──
  { name: "01 envelope null", act: () => newBus().runCommand(null), expected: rej(0, 1, "R-SCHEMA-FIELD", "envelope must be a plain object") },
  { name: "02 envelope array", act: () => newBus().runCommand([1, 2]), expected: rej(0, 1, "R-SCHEMA-FIELD", "envelope must be a plain object") },
  { name: "03 unknown envelope field", act: () => newBus().runCommand({ ...env(1), extra: 1 }), expected: rej(0, 1, "R-SCHEMA-FIELD", 'unknown envelope field "extra" (the 10-field packet is frozen, KRN#command-bus)') },
  { name: "04 missing mandatory field", act: () => { const e: Record<string, unknown> = { ...env(1) }; delete e.scheduledDay; return newBus().runCommand(e); }, expected: rej(0, 1, "R-SCHEMA-FIELD", 'missing mandatory envelope field "scheduledDay" (at least 8 of 10 fields are mandatory)') },
  { name: "05 commandId zero", act: () => newBus().runCommand(env(0)), expected: rej(0, 1, "R-SCHEMA-FIELD", "commandId must be a safe integer >= 1, got 0") },
  { name: "06 commandId fractional", act: () => newBus().runCommand(env(1.5)), expected: rej(0, 1, "R-SCHEMA-FIELD", "commandId must be a safe integer >= 1, got 1.5") },
  { name: "07 issuerKind alien", act: () => newBus().runCommand(env(1, { issuerKind: "alien" })), expected: rej(0, 1, "R-SCHEMA-FIELD", 'issuerKind must be one of player | AI | script, got "alien"') },
  { name: "08 priority fractional", act: () => newBus().runCommand(env(1, { priority: 0.5 })), expected: rej(0, 1, "R-SCHEMA-FIELD", "priority must be an integer, got 0.5") },
  { name: "09 scheduledDay before issuedDay", act: () => newBus().runCommand(env(1, { scheduledDay: 2 })), expected: rej(0, 1, "R-SCHEMA-FIELD", "scheduledDay (2) cannot precede issuedDay (5)") },
  // ── stage 1 — type / targets / payload ──
  { name: "10 type with a space (shape)", act: () => newBus().runCommand(env(1, { type: "policy tax" })), expected: rej(0, 1, "R-SCHEMA-TYPE", 'command type must match /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/, got "policy tax"') },
  { name: "11 type not in catalog", act: () => newBus().runCommand(env(1, { type: "policy.nosuch" })), expected: rej(1, 1, "R-SCHEMA-TYPE", 'command type "policy.nosuch" is not registered in the catalog') },
  { name: "12 target negative", act: () => newBus().runCommand(env(1, { targets: [-1] })), expected: rej(0, 1, "R-SCHEMA-TARGET", "targets must be an array of non-negative integer entity ids") },
  { name: "13 target fractional", act: () => newBus().runCommand(env(1, { targets: [2.5] })), expected: rej(0, 1, "R-SCHEMA-TARGET", "targets must be an array of non-negative integer entity ids") },
  { name: "14 policy.tax zero targets", act: () => newBus().runCommand(env(1, { targets: [] })), expected: rej(1, 1, "R-SCHEMA-TARGET", 'command type "policy.tax" takes 1..1 targets, got 0') },
  { name: "15 policy.tax two targets", act: () => newBus().runCommand(env(1, { targets: [1, 2] })), expected: rej(1, 1, "R-SCHEMA-TARGET", 'command type "policy.tax" takes 1..1 targets, got 2') },
  { name: "16 dip.pact one target", act: () => newBus().runCommand(env(1, { type: "dip.pact", targets: [1], payload: { kind: "trade" } })), expected: rej(1, 1, "R-SCHEMA-TARGET", 'command type "dip.pact" takes 2..4 targets, got 1') },
  { name: "17 payload rate missing", act: () => newBus().runCommand(env(1, { payload: {} })), expected: rej(1, 1, "R-SCHEMA-FIELD", 'payload field "rate" invalid: must be a number >= 0') },
  { name: "18 payload rate negative", act: () => newBus().runCommand(env(1, { payload: { rate: -0.1 } })), expected: rej(1, 1, "R-SCHEMA-FIELD", 'payload field "rate" invalid: must be a number >= 0') },
  { name: "19 payload rate wrong type", act: () => newBus().runCommand(env(1, { payload: { rate: "high" } })), expected: rej(1, 1, "R-SCHEMA-FIELD", 'payload field "rate" invalid: must be a number >= 0') },
  // ── stage 2 — authority ──
  { name: "20 R-AUTH-ISSUER", act: () => newBus().runCommand(env(1, { issuerEntityId: 404 })), expected: rej(1, 2, "R-AUTH-ISSUER", "fixture: issuer 404 has no authority") },
  { name: "21 R-AUTH-SOVEREIGN", act: () => newBus().runCommand(env(1, { targets: [13] })), expected: rej(1, 2, "R-AUTH-SOVEREIGN", "fixture: target 13 is sovereign-locked") },
  { name: "22 R-AUTH-OWNER", act: () => newBus().runCommand(env(1, { targets: [7] })), expected: rej(1, 2, "R-AUTH-OWNER", "fixture: province 7 is not owned by the issuer") },
  // ── stage 3 — preconditions ──
  { name: "23 R-PRE-STATE", act: () => newBus().runCommand(env(1, { payload: { rate: 1, pre: "state" } })), expected: rej(1, 3, "R-PRE-STATE", "fixture: precondition state missing") },
  { name: "24 R-PRE-RESOURCE", act: () => newBus().runCommand(env(1, { payload: { rate: 1, pre: "resource" } })), expected: rej(1, 3, "R-PRE-RESOURCE", "fixture: not enough resources") },
  { name: "25 R-PRE-CONFLICT", act: () => newBus().runCommand(env(1, { payload: { rate: 1, pre: "conflict" } })), expected: rej(1, 3, "R-PRE-CONFLICT", "fixture: conflicting order in flight") },
  // ── stage 4 — institutional gate ──
  { name: "26 R-GATE-BLOCKED", act: () => newBus().runCommand(env(1, { payload: { rate: 1, gate: "block" } })), expected: rej(1, 4, "R-GATE-BLOCKED", "fixture: parliament blocked the motion") },
  { name: "27 R-GATE-DELAYED (delayed, re-enters the queue)", act: () => { const bus = newBus(); bus.schedule(env(1, { payload: { rate: 1, gate: "delay" } })); return bus.applyDue(10); }, expected: [dly(1, 13, "fixture: parliament delayed the vote")] },
  { name: "28 the delayed command executes on day 13", act: () => { const bus = newBus(); bus.schedule(env(1, { payload: { rate: 1, gate: "delay" } })); bus.applyDue(10); return bus.applyDue(13); }, expected: [exe(1, 1, "", [1])] },
  { name: "29 R-GATE-AMENDED (amended version applied)", act: () => newBus().runCommand(env(1, { payload: { rate: 1, gate: "amend" } })), expected: amd(1, 1, "fixture: parliament amended the motion", [1]) },
  { name: "30 amend + capacity 0.5", act: () => newBus().runCommand(env(1, { payload: { rate: 1, gate: "amend", cap: 0.5 } })), expected: amd(1, 0.5, "fixture: parliament amended the motion", [1]) },
  // ── stage 5 — capacity scaling ──
  { name: "31 R-CAP-ZERO", act: () => newBus().runCommand(env(1, { payload: { rate: 1, cap: 0 } })), expected: rej(1, 5, "R-CAP-ZERO", "fixture: capacity scaled by infrastructure") },
  { name: "32 executed, effectiveness 1", act: () => newBus().runCommand(env(1)), expected: exe(1, 1, "", [1]) },
  { name: "33 executed, effectiveness 0.55", act: () => newBus().runCommand(env(1, { payload: { rate: 1, cap: 0.55 } })), expected: exe(1, 0.55, "fixture: capacity scaled by infrastructure", [1]) },
  { name: "34 executed with explicit event ids", act: () => newBus().runCommand(env(1, { payload: { rate: 1, events: [11, 12] } })), expected: exe(1, 1, "", [11, 12]) },
  { name: "35 executed, effectiveness 1e-9 (near-zero but not zero)", act: () => newBus().runCommand(env(1, { payload: { rate: 1, cap: 1e-9 } })), expected: exe(1, 1e-9, "fixture: capacity scaled by infrastructure", [1]) },
  // ── queue level ──
  { name: "36 R-QUEUE-FULL (bounded queue)", act: () => { const bus = newBus(CAP_ONE); const first = bus.schedule(env(1)); const second = bus.schedule(env(2)); return [first, second]; }, expected: [{ ok: true }, { ok: false, result: rej(2, null, "R-QUEUE-FULL", "scheduled queue is full (1 commands — OQ-KRN-02)") }] },
  { name: "37 duplicate commandId rejected at the boundary", act: () => { const bus = newBus(); bus.schedule(env(7)); return bus.schedule(env(7)); }, expected: { ok: false, result: rej(7, 1, "R-SCHEMA-FIELD", "commandId 7 was already scheduled (command ids are unique)") } },
  // ── AI vs player: IDENTICAL results (one bus, no privileged path) ──
  { name: "38 player executed", act: () => newBus().runCommand(env(1, { issuerKind: "player" })), expected: exe(1, 1, "", [1]) },
  { name: "39 AI executed (identical to 38)", act: () => newBus().runCommand(env(1, { issuerKind: "AI" })), expected: exe(1, 1, "", [1]) },
  { name: "40 player R-PRE-STATE", act: () => newBus().runCommand(env(1, { issuerKind: "player", payload: { rate: 1, pre: "state" } })), expected: rej(1, 3, "R-PRE-STATE", "fixture: precondition state missing") },
  { name: "41 AI R-PRE-STATE (identical to 40)", act: () => newBus().runCommand(env(1, { issuerKind: "AI", payload: { rate: 1, pre: "state" } })), expected: rej(1, 3, "R-PRE-STATE", "fixture: precondition state missing") },
  { name: "42 player R-GATE-BLOCKED", act: () => newBus().runCommand(env(1, { issuerKind: "player", payload: { rate: 1, gate: "block" } })), expected: rej(1, 4, "R-GATE-BLOCKED", "fixture: parliament blocked the motion") },
  { name: "43 AI R-GATE-BLOCKED (identical to 42)", act: () => newBus().runCommand(env(1, { issuerKind: "AI", payload: { rate: 1, gate: "block" } })), expected: rej(1, 4, "R-GATE-BLOCKED", "fixture: parliament blocked the motion") },
  // ── script issuer ──
  { name: "44 script executed", act: () => newBus().runCommand(env(1, { issuerKind: "script" })), expected: exe(1, 1, "", [1]) },
  // ── applyDue ordering: the frozen (day, priority, commandId) triple ──
  {
    name: "45-47 applyDue returns results in (day, priority, id) order",
    act: () => {
      const bus = newBus();
      bus.schedule(env(1, { priority: 5 }));
      bus.schedule(env(2, { priority: 1 }));
      bus.schedule(env(3, { priority: 3 }));
      return bus.applyDue(10);
    },
    expected: [exe(2, 1, "", [2]), exe(3, 1, "", [3]), exe(1, 1, "", [1])],
  },
  // ── boundary shapes ──
  { name: "48 mil.move zero targets is legal (minTargets 0)", act: () => newBus().runCommand(env(1, { type: "mil.move", targets: [], payload: { troops: 100 } })), expected: exe(1, 1, "", [1]) },
  { name: "49 dip.pact exactly max targets", act: () => newBus().runCommand(env(1, { type: "dip.pact", targets: [1, 2, 3, 4], payload: { kind: "defense" } })), expected: exe(1, 1, "", [1]) },
  { name: "49b mil.move fractional troops", act: () => newBus().runCommand(env(1, { type: "mil.move", targets: [1], payload: { troops: 1.5 } })), expected: rej(1, 1, "R-SCHEMA-FIELD", "payload field \"troops\" invalid: must be an integer > 0") },
  { name: "49c dip.pact kind missing", act: () => newBus().runCommand(env(1, { type: "dip.pact", targets: [1, 2], payload: {} })), expected: rej(1, 1, "R-SCHEMA-FIELD", "payload field \"kind\" invalid: must be a non-empty string") },
  { name: "50 commandId at MAX_SAFE_INTEGER", act: () => newBus().runCommand(env(Number.MAX_SAFE_INTEGER)), expected: exe(Number.MAX_SAFE_INTEGER, 1, "", [Number.MAX_SAFE_INTEGER]) },
  { name: "51 causeRef defaults to empty", act: () => { const e: Record<string, unknown> = { ...env(1) }; delete e.causeRef; return newBus().runCommand(e); }, expected: exe(1, 1, "", [1]) },
  { name: "52 target id 0 boundary", act: () => newBus().runCommand(env(1, { targets: [0] })), expected: exe(1, 1, "", [1]) },
  { name: "53 issuedDay === scheduledDay (same-day command)", act: () => newBus().runCommand(env(1, { issuedDay: 10 })), expected: exe(1, 1, "", [1]) },
  { name: "54 delay + capacity 0.5 (delayed, then scaled on the new day)", act: () => { const bus = newBus(); bus.schedule(env(1, { payload: { rate: 1, gate: "delay", cap: 0.5 } })); bus.applyDue(10); return bus.applyDue(13); }, expected: [exe(1, 0.5, "fixture: capacity scaled by infrastructure", [1])] },
  { name: "55 payload unknown key", act: () => newBus().runCommand(env(1, { payload: { rate: 1, unknown: true } })), expected: rej(1, 1, "R-SCHEMA-FIELD", 'payload field "unknown" invalid: unknown payload field "unknown"') },
  { name: "56 E-FAULT: gate delay to a non-later day", act: () => newBus().runCommand(env(1, { payload: { rate: 1, gate: "delay-bad" } })), expected: { throws: /E-FAULT: gate delay must reschedule/ } },
  { name: "57 E-FAULT: capacity effectiveness out of [0,1]", act: () => newBus().runCommand(env(1, { payload: { rate: 1, cap: 2 } })), expected: { throws: /E-FAULT: capacity effectiveness must be a finite number in \[0,1\]/ } },
  { name: "58 mil.move troops zero", act: () => newBus().runCommand(env(1, { type: "mil.move", targets: [1], payload: { troops: 0 } })), expected: rej(1, 1, "R-SCHEMA-FIELD", "payload field \"troops\" invalid: must be an integer > 0") },
  { name: "59 executed with three event ids", act: () => newBus().runCommand(env(1, { payload: { rate: 1, events: [7, 8, 9] } })), expected: exe(1, 1, "", [7, 8, 9]) },
  { name: "60 AI amended (identical to the player-amended 29)", act: () => newBus().runCommand(env(1, { issuerKind: "AI", payload: { rate: 1, gate: "amend" } })), expected: amd(1, 1, "fixture: parliament amended the motion", [1]) },
];

describe("TC-0045 command pipeline golden fixtures (WBS-002038)", () => {
  it("EXACTLY 60 golden cases, every rejection code and every stage covered", () => {
    expect(CASES.length).toBe(60);
    const firedCodes = new Set<string>();
    const decidingStages = new Set<number>();
    let resultRecords = 0;
    for (const testCase of CASES) {
      const expected = testCase.expected;
      const expectsThrow = expected !== null && typeof expected === "object" && "throws" in expected;
      let produced: CommandResult | CommandResult[] | ScheduleBoundary | ScheduleBoundary[] | undefined;
      try {
        produced = testCase.act();
      } catch (e) {
        if (!expectsThrow) throw e;
        // contract violations inside hooks are E-FAULTs — no result record
        expect((e as Error).message, testCase.name).toMatch((expected as { throws: RegExp }).throws);
        continue;
      }
      if (expectsThrow) {
        throw new Error(`${testCase.name}: expected an E-FAULT throw, but the act returned ${JSON.stringify(produced)}`);
      }
      const producedList = Array.isArray(produced) ? (produced as unknown[]) : [produced];
      const expectedList = Array.isArray(expected) ? (expected as unknown[]) : [expected];
      expect(producedList.length, testCase.name).toBe(expectedList.length);
      for (let i = 0; i < expectedList.length; i++) {
        const exp = expectedList[i] as unknown as Record<string, unknown>;
        if ("ok" in exp) {
          // schedule() boundary outcomes — the single result rides on !ok
          const got = producedList[i] as unknown as { ok: boolean; result?: CommandResult };
          expect(got.ok, testCase.name).toBe(exp.ok);
          if (got.ok !== true) {
            expect(got.result, testCase.name).toStrictEqual(exp.result);
            if (got.result?.code) firedCodes.add(got.result.code);
            if (got.result?.stage !== null && got.result?.stage !== undefined) decidingStages.add(got.result.stage);
          }
          continue;
        }
        const record = producedList[i] as CommandResult;
        expect(record, testCase.name).toStrictEqual(exp);
        resultRecords += 1;
        if (record.code !== null) firedCodes.add(record.code);
        if (record.stage !== null) decidingStages.add(record.stage);
        // the golden record survives the fixed-key-order serialisation
        expect(parseCommandResult(serialiseCommandResult(record)), testCase.name).toStrictEqual(record);
        // the stage/code table agrees with the record
        if (record.code !== null) {
          expect(stageOfRejection(record.code), testCase.name).toBe(record.stage);
        }
      }
    }
    // every one of the 14 frozen rejection codes fired at least once
    expect(firedCodes.size).toBe(REJECTION_CODES.length);
    for (const code of REJECTION_CODES) {
      expect(firedCodes.has(code), `code ${code} never fired`).toBe(true);
    }
    // every pipeline stage 1..5 decided at least once
    expect(decidingStages.has(1) && decidingStages.has(2) && decidingStages.has(3) && decidingStages.has(4) && decidingStages.has(5)).toBe(true);
    expect(resultRecords).toBeGreaterThanOrEqual(50);
  });

  it("AI and player issuers produce IDENTICAL records for the same command", () => {
    const bus = newBus();
    for (const issuerKind of ["player", "AI"] as const) {
      const result = bus.runCommand(env(900 + (issuerKind === "AI" ? 1 : 0), { issuerKind, payload: { rate: 1, gate: "amend" } }));
      expect(result).toStrictEqual(amd(900 + (issuerKind === "AI" ? 1 : 0), 1, "fixture: parliament amended the motion", [900 + (issuerKind === "AI" ? 1 : 0)]));
    }
  });
});
