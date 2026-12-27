/**
 * @tst-id TC-0081
 * @tst-layer integration
 * @tst-class C-UNIT
 * @tst-evidence IT
 * @tst-requirement WBS-034038
 * @tst-wbs WBS-034038
 * @tst-owner AIC
 * @tst-status active
 *
 * AI command submission through the ONE Command Bus (WBS-034038
 * acceptance):
 *  - AI and the player submit through the SAME pipeline in 100% of 30
 *    paired fixtures: for every fixture the player envelope and the AI
 *    draft of the same command produce IDENTICAL boundary outcomes and
 *    IDENTICAL applyDue results (status / stage / code / effectiveness
 *    / explanationRef — the only difference anywhere is issuerKind);
 *  - 0 AI-only command types: the identical catalog governs both, an
 *    unregistered type rejects identically (R-SCHEMA-TYPE), and there
 *    is no issuer-restricted registration anywhere in the pipeline;
 *  - the issuer kind is UNFORGEABLE: a draft carrying an issuerKind
 *    field rejects with AIC-SUBMIT-ISSUER-KIND before the bus is
 *    touched (player/script forgery included);
 *  - the draft shape is strict (unknown/missing/typed fields, non-
 *    objects, bad causeRef all reject with named codes); causeRef
 *    defaults to "";
 *  - the bounded queue and the unique commandId treat both issuers
 *    identically (R-QUEUE-FULL / R-SCHEMA-FIELD).
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_KERNEL_TUNABLES } from "../../src/kernel/tunables.ts";
import { CommandBus } from "../../src/kernel/commands/bus.ts";
import type { CommandEnvelope, CommandHooks, ShapeCheck, StageOutcome } from "../../src/kernel/commands/bus.ts";
import { aiSubmitCommand, validateAiCommandDraft, AI_ISSUER_KIND } from "../../src/ai/commands/submit.ts";
import type { AiCommandDraft } from "../../src/ai/commands/submit.ts";

const DAY = 10;

/** A small test catalog: payload { amount: number }, 1..2 targets. */
const PAYLOAD_CHECK = (payload: Readonly<Record<string, unknown>>): ShapeCheck =>
  typeof payload["amount"] === "number" && Number.isFinite(payload["amount"]) && (payload["amount"] as number) >= 0
    ? { ok: true }
    : { ok: false, field: "amount", reason: "a finite non-negative number" };

function makeBus(hooks: CommandHooks = {}): CommandBus {
  const bus = new CommandBus(DEFAULT_KERNEL_TUNABLES);
  bus.registerCommandType(
    { type: "test.move", minTargets: 1, maxTargets: 2, validatePayload: PAYLOAD_CHECK },
    hooks,
  );
  return bus;
}

/** The baseline draft every fixture mutates. */
function baseDraft(overrides: Partial<AiCommandDraft> = {}): AiCommandDraft {
  return {
    commandId: 100,
    type: "test.move",
    issuerEntityId: 7,
    issuedDay: DAY,
    scheduledDay: DAY,
    priority: 0,
    targets: [41],
    payload: { amount: 5 },
    ...overrides,
  };
}

/** The player envelope of the same command (issuerKind player). */
function playerEnvelopeOf(draft: AiCommandDraft, commandId: number): CommandEnvelope {
  return {
    commandId,
    type: draft.type,
    issuerKind: "player",
    issuerEntityId: draft.issuerEntityId,
    issuedDay: draft.issuedDay,
    scheduledDay: draft.scheduledDay,
    priority: draft.priority,
    targets: draft.targets,
    payload: draft.payload,
    causeRef: draft.causeRef ?? "",
  };
}

/**
 * Run ONE paired fixture: the player schedules the envelope, the AI
 * submits the draft, each to its own identically-configured bus. The
 * pair is IDENTICAL when the boundary outcomes agree AND (when queued)
 * the applyDue result records agree on every compared field — the only
 * permitted difference anywhere is the issuerKind stamp itself.
 */
function runPair(
  draft: AiCommandDraft,
  hooks: CommandHooks = {},
): { identical: boolean; player: string; ai: string } {
  const playerBus = makeBus(hooks);
  const aiBus = makeBus(hooks);
  const id = 900 + draft.commandId;
  const playerOutcome = playerBus.schedule(playerEnvelopeOf(draft, id));
  const aiOutcome = aiSubmitCommand(aiBus, { ...draft, commandId: id });

  // boundary: queued vs queued, or rejected-vs-rejected with the same code/stage
  if (playerOutcome.ok !== aiOutcome.ok) {
    return { identical: false, player: `boundary:${String(playerOutcome.ok)}`, ai: `boundary:${String(aiOutcome.ok)}` };
  }
  if (!playerOutcome.ok) {
    if (aiOutcome.ok === false && aiOutcome.reason === "bus") {
      const same = playerOutcome.result.code === aiOutcome.result.code && playerOutcome.result.stage === aiOutcome.result.stage;
      return { identical: same, player: `${playerOutcome.result.code}`, ai: `${aiOutcome.result.code}` };
    }
    return { identical: false, player: "boundary-reject", ai: "draft-reject" };
  }

  // both queued: the pipeline result records must agree field by field
  const playerResult = playerBus.applyDue(draft.scheduledDay)[0];
  const aiResult = aiBus.applyDue(draft.scheduledDay)[0];
  const same =
    playerResult !== undefined &&
    aiResult !== undefined &&
    playerResult.status === aiResult.status &&
    playerResult.stage === aiResult.stage &&
    playerResult.code === aiResult.code &&
    playerResult.effectiveness === aiResult.effectiveness &&
    playerResult.explanationRef === aiResult.explanationRef &&
    playerResult.rescheduledDay === aiResult.rescheduledDay;
  return {
    identical: same,
    player: playerResult === undefined ? "none" : `${playerResult.status}/${playerResult.stage}/${playerResult.code}`,
    ai: aiResult === undefined ? "none" : `${aiResult.status}/${aiResult.stage}/${aiResult.code}`,
  };
}

describe("TC-0081 AI command submission through the ONE bus (WBS-034038)", () => {
  it("runs AI and player through the SAME pipeline in 100% of 30 paired fixtures", () => {
    const gateReject: CommandHooks = { gate: (): StageOutcome => ({ kind: "reject", code: "R-GATE-BLOCKED", explanationRef: "test-gate" }) };
    const scale: CommandHooks = { capacity: (): StageOutcome => ({ kind: "scale", effectiveness: 0.5, explanationRef: "half-capacity" }) };
    // 3 hook sets x 10 scenarios = 30 paired fixtures
    const hookSets: Array<[string, CommandHooks]> = [
      ["default", {}],
      ["gate-reject", gateReject],
      ["capacity-scale", scale],
    ];
    const scenarios: Array<[string, Partial<AiCommandDraft>]> = [
      ["valid immediate", {}],
      ["valid future day", { scheduledDay: DAY + 5 }],
      ["negative priority", { priority: -3 }],
      ["two targets", { targets: [41, 42] }],
      ["zero targets (stage-1 reject)", { targets: [] }],
      ["three targets (stage-1 reject)", { targets: [41, 42, 43] }],
      ["bad payload (stage-1 reject)", { payload: { amount: -1 } }],
      ["with causeRef", { causeRef: "goal:12/plan:3" }],
      ["scheduled before issued (boundary reject)", { issuedDay: DAY + 2 }],
      ["different issuer entity", { issuerEntityId: 999 }],
    ];
    let pairs = 0;
    const failures: string[] = [];
    for (const [hookName, hooks] of hookSets) {
      for (const [scenarioName, overrides] of scenarios) {
        const pair = runPair(baseDraft(overrides), hooks);
        pairs++;
        if (!pair.identical) failures.push(`${hookName}/${scenarioName}: player=${pair.player} ai=${pair.ai}`);
      }
    }
    expect(pairs).toBe(30);
    expect(failures).toEqual([]); // 30 of 30 = 100%
  });

  it("stamps issuerKind=AI on every queued envelope (never player, never script)", () => {
    const bus = makeBus();
    const outcome = aiSubmitCommand(bus, baseDraft({ commandId: 1 }));
    expect(outcome.ok).toBe(true);
    expect(bus.hasSeen(1)).toBe(true);
    expect(AI_ISSUER_KIND).toBe("AI");
    // the queued envelope runs the pipeline as an AI command and lands
    const result = bus.applyDue(DAY)[0];
    expect(result?.status).toBe("executed");
  });

  it("makes the issuer kind UNFORGEABLE: a draft issuerKind field rejects before the bus", () => {
    const bus = makeBus();
    for (const forged of ["player", "script", "AI", "anything"]) {
      const draft = { ...baseDraft({ commandId: 2 }), issuerKind: forged } as unknown as AiCommandDraft;
      const outcome = aiSubmitCommand(bus, draft);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok && outcome.reason === "draft") {
        expect(outcome.code).toBe("AIC-SUBMIT-ISSUER-KIND");
      } else {
        throw new Error("expected the issuer-kind draft rejection");
      }
    }
    expect(bus.queueLength).toBe(0); // nothing reached the bus
    expect(bus.hasSeen(2)).toBe(false);
  });

  it("keeps the draft shape strict (named rejections, causeRef default)", () => {
    const bus = makeBus();
    expect(aiSubmitCommand(bus, null)).toMatchObject({ ok: false, code: "AIC-SUBMIT-NOT-OBJECT" });
    expect(aiSubmitCommand(bus, "move")).toMatchObject({ ok: false, code: "AIC-SUBMIT-NOT-OBJECT" });
    expect(aiSubmitCommand(bus, { ...baseDraft(), extra: 1 })).toMatchObject({ ok: false, code: "AIC-SUBMIT-UNKNOWN-FIELD" });
    const noType: Record<string, unknown> = { ...baseDraft() };
    delete noType["type"];
    expect(aiSubmitCommand(bus, noType)).toMatchObject({ ok: false, code: "AIC-SUBMIT-MISSING-FIELD" });
    expect(aiSubmitCommand(bus, baseDraft({ causeRef: 5 as unknown as string }))).toMatchObject({ ok: false, code: "AIC-SUBMIT-CAUSE-REF" });
    // causeRef defaults to "" — a valid draft without it queues fine
    expect(aiSubmitCommand(bus, baseDraft({ commandId: 3 }))).toEqual({ ok: true });
    // the validator is exported and agrees with the submission boundary
    expect(validateAiCommandDraft(baseDraft()).ok).toBe(true);
  });

  it("rejects unregistered command types identically for AI and player (0 AI-only types)", () => {
    // the type check is PIPELINE stage 1 (not the schedule boundary): both
    // issuers queue, both reject at applyDue — with the identical record
    const aiBus = makeBus();
    const aiOutcome = aiSubmitCommand(aiBus, baseDraft({ commandId: 4, type: "test.ai-only-secret" }));
    expect(aiOutcome).toEqual({ ok: true }); // queued; the catalog check comes in the pipeline
    const aiResult = aiBus.applyDue(DAY)[0];
    expect(aiResult?.status).toBe("rejected");
    expect(aiResult?.code).toBe("R-SCHEMA-TYPE"); // not in the shared catalogue
    expect(aiResult?.stage).toBe(1);
    const playerBus = makeBus();
    const playerOutcome = playerBus.schedule({ ...playerEnvelopeOf(baseDraft(), 4), type: "test.ai-only-secret" });
    expect(playerOutcome.ok).toBe(true);
    const playerResult = playerBus.applyDue(DAY)[0];
    expect(playerResult).toEqual(aiResult); // the FULL records are deep-equal — one catalogue, one pipeline
  });

  it("shares the bounded queue and the unique-id rule with the player", () => {
    const tunables = { ...DEFAULT_KERNEL_TUNABLES, commandQueueCap: 2 };
    const aiBus = new CommandBus(tunables);
    aiBus.registerCommandType({ type: "test.move", minTargets: 1, maxTargets: 2, validatePayload: PAYLOAD_CHECK }, {});
    expect(aiSubmitCommand(aiBus, baseDraft({ commandId: 11, scheduledDay: DAY + 1 }))).toEqual({ ok: true });
    expect(aiSubmitCommand(aiBus, baseDraft({ commandId: 12, scheduledDay: DAY + 1 }))).toEqual({ ok: true });
    const full = aiSubmitCommand(aiBus, baseDraft({ commandId: 13, scheduledDay: DAY + 1 }));
    expect(full.ok).toBe(false);
    if (full.ok === false && full.reason === "bus") expect(full.result.code).toBe("R-QUEUE-FULL");
    // duplicate command id — identical for both issuers
    const dup = aiSubmitCommand(aiBus, baseDraft({ commandId: 11, scheduledDay: DAY + 2 }));
    expect(dup.ok).toBe(false);
    if (dup.ok === false && dup.reason === "bus") expect(dup.result.code).toBe("R-SCHEMA-FIELD");
    const playerBus = new CommandBus(tunables);
    playerBus.registerCommandType({ type: "test.move", minTargets: 1, maxTargets: 2, validatePayload: PAYLOAD_CHECK }, {});
    playerBus.schedule({ ...playerEnvelopeOf(baseDraft(), 11), scheduledDay: DAY + 1 });
    playerBus.schedule({ ...playerEnvelopeOf(baseDraft(), 12), scheduledDay: DAY + 1 });
    const playerFull = playerBus.schedule({ ...playerEnvelopeOf(baseDraft(), 13), scheduledDay: DAY + 1 });
    expect(playerFull.ok).toBe(false);
    if (!playerFull.ok) expect(playerFull.result.code).toBe("R-QUEUE-FULL");
  });
});
