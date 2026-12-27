/**
 * @tst-id TC-0084
 * @tst-layer integration
 * @tst-class C-UNIT
 * @tst-evidence IT
 * @tst-requirement WBS-034041
 * @tst-wbs WBS-034041
 * @tst-owner AIC
 * @tst-status active
 *
 * The AIC API anchor aggregate suite (WBS-034041 acceptance):
 *  - the anchor reports all 5 upstream tasks CLOSED (WBS-034036..034040)
 *    and complete=true, with the 4 public API groups each linked to its
 *    owning task;
 *  - the API index exports the 4 public groups as LIVE surfaces (every
 *    named export is a function/const, not a dead re-export);
 *  - a micro-smoke per group proves each surface actually runs through
 *    the block's other suites' machinery (the deep coverage lives in
 *    TC-0079..TC-0083; this suite is the aggregate gate);
 *  - the API contract version is stamped (AIC_FRAMEWORK_API_VERSION=1)
 *    and distinct from the schema block's AIC_API_VERSION.
 */
import { describe, expect, it } from "vitest";
import {
  aicApiAnchor,
  AIC_API_GROUPS,
  AIC_FRAMEWORK_API_VERSION,
  createActorStreamSource,
  AIC_STREAM_SYSTEM_CODE,
  ACTOR_STREAM_TYPE_TAG,
  createObservationAdapter,
  validateObservationRequest,
  aiSubmitCommand,
  validateAiCommandDraft,
  AI_ISSUER_KIND,
  queryCurrentGoal,
  queryGoalHistory,
  queryLastDecision,
  queryTopFactors,
  AIC_HIDDEN_INTEL_FIELDS,
} from "../../src/ai/api/index.ts";
import { AIC_API_VERSION } from "../../src/ai/schema/index.ts";
import { DEFAULT_KERNEL_TUNABLES } from "../../src/kernel/tunables.ts";
import { CommandBus } from "../../src/kernel/commands/bus.ts";
import { AiState } from "../../src/ai/save/serialize.ts";
import { KnowledgeStore, DEFAULT_KNW_CONFIG } from "../../src/knowledge/index.ts";

describe("TC-0084 AIC API anchor (WBS-034041)", () => {
  it("reports all 5 upstream tasks closed and complete", () => {
    const report = aicApiAnchor();
    expect(report.anchor).toBe("AIC-API");
    expect(report.apiVersion).toBe(AIC_FRAMEWORK_API_VERSION);
    expect(report.complete).toBe(true);
    expect(report.linkedTasks.map((t) => t.wbs)).toEqual([
      "WBS-034036",
      "WBS-034037",
      "WBS-034038",
      "WBS-034039",
      "WBS-034040",
    ]);
    expect(report.linkedTasks.every((t) => t.complete)).toBe(true); // 5 of 5 closed
  });

  it("exports the 4 public API groups, each linked to its owning task", () => {
    const report = aicApiAnchor();
    expect(report.apiGroups.map((g) => g.group)).toEqual([...AIC_API_GROUPS]);
    expect(report.apiGroups).toEqual([
      { group: "rng-streams", wbs: "WBS-034036" },
      { group: "observation", wbs: "WBS-034037" },
      { group: "commands", wbs: "WBS-034038" },
      { group: "queries", wbs: "WBS-034039" },
    ]);
    // the named exports of every group are LIVE (functions/constants)
    expect(typeof createActorStreamSource).toBe("function");
    expect(typeof createObservationAdapter).toBe("function");
    expect(typeof validateObservationRequest).toBe("function");
    expect(typeof aiSubmitCommand).toBe("function");
    expect(typeof validateAiCommandDraft).toBe("function");
    expect(typeof queryCurrentGoal).toBe("function");
    expect(typeof queryGoalHistory).toBe("function");
    expect(typeof queryLastDecision).toBe("function");
    expect(typeof queryTopFactors).toBe("function");
    expect(AIC_STREAM_SYSTEM_CODE).toBe("AIC");
    expect(typeof ACTOR_STREAM_TYPE_TAG).toBe("string");
    expect(AI_ISSUER_KIND).toBe("AI");
    expect(AIC_HIDDEN_INTEL_FIELDS.length).toBeGreaterThan(0);
  });

  it("stamps the framework API version separately from the schema block version", () => {
    expect(AIC_FRAMEWORK_API_VERSION).toBe(1);
    expect(AIC_API_VERSION).toBe(1); // the schema block's own stamp (WBS-034035)
  });

  it("micro-smokes every group end to end (the aggregate gate)", () => {
    // group 1 — rng-streams: a derived actor stream draws deterministically
    const streamA = createActorStreamSource(0x1234n).streamFor(5);
    const streamB = createActorStreamSource(0x1234n).streamFor(5);
    expect(streamA.nextU64()).toBe(streamB.nextU64());
    // group 2 — observation: the adapter returns the KNW view through the boundary
    const knwStore = new KnowledgeStore();
    knwStore.addRecord(
      1,
      2,
      3,
      { estimate: 50, confidence: [45, 55], timestamp: 90, source: { kind: "market", ref: 1 }, delay: 0 },
      100,
    );
    const adapter = createObservationAdapter(knwStore, DEFAULT_KNW_CONFIG);
    const observed = adapter.view({ observerId: 1, subjectId: 2, topicCode: 3, asOfDay: 100 });
    expect(observed).toMatchObject({ ok: true, view: { known: true, estimate: 50 } });
    const bad = validateObservationRequest({ observerId: 1, subjectId: 2, topicCode: 3, asOfDay: 4, truth: true });
    expect(bad.ok).toBe(false);
    // group 3 — commands: the draft boundary stamps issuerKind AI and queues
    const bus = new CommandBus(DEFAULT_KERNEL_TUNABLES);
    bus.registerCommandType(
      { type: "smoke.act", minTargets: 1, maxTargets: 1, validatePayload: () => ({ ok: true }) },
      {},
    );
    const outcome = aiSubmitCommand(bus, {
      commandId: 1,
      type: "smoke.act",
      issuerEntityId: 7,
      issuedDay: 3,
      scheduledDay: 3,
      priority: 0,
      targets: [41],
      payload: {},
    });
    expect(outcome).toEqual({ ok: true });
    expect(bus.applyDue(3)[0]?.status).toBe("executed");
    // group 4 — queries: the total unknown-actor status over a fresh state
    const state = new AiState({});
    expect(queryCurrentGoal(state, 1, { observerCountryId: 1 })).toEqual({ status: "unknown-actor" });
    expect(queryGoalHistory(state, 1, { observerCountryId: 1 })).toEqual({ status: "unknown-actor" });
    expect(queryLastDecision(state, 1, { observerCountryId: 1 })).toEqual({ status: "unknown-actor" });
    expect(queryTopFactors(state, 1, { observerCountryId: 1 })).toEqual({ status: "unknown-actor" });
  });
});
