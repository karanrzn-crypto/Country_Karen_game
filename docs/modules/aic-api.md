# AIC Framework API Module Documentation (AIC.API)

> Task WBS-034042 (P04 wave 11). Scope: the public framework API of the
> AI package of `@farmandeh/sim-core` - the four API groups a domain AI
> module (DOM.AI, P24) plugs into, the five plug-in hooks the host will
> call, the view/submission/RNG rules every hook must follow, two worked
> examples and the completed block checklist. The frozen design source is
> `docs/spec/AIC.md` (Plug-in contract, Fairness contract, Determinism);
> this file documents what IS in the repository and closes the
> observation/commands block (WBS-034036..034041). Domain module
> internals, the plug-in host runtime (WBS-034047) and player-facing
> tutorials are out of scope.

## 1. The anchor and the four public API groups

The block's ONE import surface is the anchor module
`packages/sim-core/src/ai/api/index.ts` (WBS-034041). It exports exactly
four groups, stamps the contract version `AIC_FRAMEWORK_API_VERSION = 1`
(separate from the schema block's `AIC_API_VERSION` of WBS-034035) and
closes the anchor record `aicApiAnchor()` over the five upstream tasks.

| # | Group | Entry points | Owner task | Module |
|---|---|---|---|---|
| 1 | `rng-streams` | `createActorStreamSource`, `AIC_STREAM_SYSTEM_CODE`, `ACTOR_STREAM_TYPE_TAG` | WBS-034036 | `packages/sim-core/src/ai/rng/actorStreams.ts` |
| 2 | `observation` | `createObservationAdapter`, `validateObservationRequest` | WBS-034037 | `packages/sim-core/src/ai/observe/adapter.ts` |
| 3 | `commands` | `aiSubmitCommand`, `validateAiCommandDraft`, `AI_ISSUER_KIND` | WBS-034038 | `packages/sim-core/src/ai/commands/submit.ts` |
| 4 | `queries` | `queryCurrentGoal`, `queryGoalHistory`, `queryLastDecision`, `queryTopFactors`, `AIC_HIDDEN_INTEL_FIELDS` | WBS-034039 | `packages/sim-core/src/ai/api/queries.ts` |

## 2. The five plug-in hooks (the P24 consumer side)

Every domain AI module implements EXACTLY five typed hooks
(`contractVersion: "1.0.0"`, AIC#Plug-in contract, WBS-034014). The host
(WBS-034047) calls them per the layer cadences; a hook never reorders
the calls. The framework API above is what the hooks receive and return
through:

| # | Hook | Input | Output | Uses API group |
|---|---|---|---|---|
| 1 | `observe` | `ObservedView {actorId, day, viewRefs[]}` | `DomainBelief[] {key, estimate, confidence, age}` | observation |
| 2 | `propose` | `ProposalContext {goal, plan, beliefs[], commandCatalogueRefs}` | `Proposal[] {commandType, payloadDraft, expectedCost, confidence}` | observation (beliefs), rng-streams |
| 3 | `score` | `ScoringContext {proposals[], factors[], weights[]}` | `ScoredProposal[] {utility, contributions[]}` | - (pure) |
| 4 | `act` | `ActContext {chosenProposal, cooldownState, rngStream}` | `CommandEnvelope[]` | commands, rng-streams |
| 5 | `explain` | `ExplainQuery {decisionId, audience}` | `ExplanationRecord {summary, topFactors[3], remainder, alternatives[]}` | queries |

Every hook output carries a trace fragment; the trace records land in
the AIC traces table (WBS-034031 schema) and the read side is the
queries group.

## 3. View rules (what a hook may read)

The fairness contract allows exactly two read paths - zero direct
world-state reads exist in the ai package (enforced statically by the
`farmandeh/no-world-read-in-ai` lint rule, WBS-034040):

1. **Own-country truth** - the KRN owner-truth views (class-1 observer);
   the wiring arrives with the P24 host. No knowledge record is built
   for the own country (KNW edge case 9).
2. **External facts** - the KNW observer-centred view API through the
   observation adapter (`createObservationAdapter`): requests carry
   EXACTLY the 4 key fields (observerId, subjectId, topicCode, asOfDay);
   unknown or extra fields reject with a named `AIC-OBSERVE-*` code
   (100% of 25 seeded escape-hatch requests reject). The accepted result
   is the frozen 4-field view contract (estimate, uncertainty, ageDays,
   staleness) or the L0 unknown class `{known: false}` - never a raw
   store row, never a ground-truth accessor.

The adapter is the single delegation point: information rules
(visibility, staleness) stay owned by KNW; the adapter adds none.

## 4. Command submission rules

AI commands are player commands (shortcut 5 of the fairness contract is
banned): `aiSubmitCommand(bus, draft)` takes the 9-field draft (the
10-field envelope minus `issuerKind`), stamps `issuerKind = "AI"` - the
one field a hook cannot set; a draft carrying it rejects with
`AIC-SUBMIT-ISSUER-KIND` before the bus is touched - and delegates to
the ONE Command Bus scheduled path. The five-stage pipeline (schema,
authority, preconditions, institutional gate, capacity scaling) is
identical for both issuers: proven on 30 paired fixtures where the
player envelope and the AI draft of the same command produce identical
boundary outcomes and identical `applyDue` result records. There is no
AI-only command type: one catalogue governs both (an unregistered type
rejects with `R-SCHEMA-TYPE` for either issuer at pipeline stage 1).

## 5. RNG usage rules

One seeded Philox stream per actor, derived from the world seed through
the kernel's level-2 formula `createSystemStream(worldSeed, "AIC")
.entityStream("actor", actorId)` (the spec's
`KRN.derive(worldSeed, "AIC", actorId)`). Rules: the derivation is pure
(`streamFor` rebuilds the identical stream for the same seed + actor -
20 of 20 runs reproduce the first 1000 draws bit-exactly); two actors
never share an output word; the host owns progressive stream state
across a game (snapshot `getState()`, restore `PhiloxStream.fromState`);
no unseeded entropy anywhere in the ai package (the tree lints clean).
Every stochastic decision draws ONLY from the actor's own stream - the
`act` hook receives it in its context.

## 6. Two examples

### Example 1 - a domain hook reads a view and submits a command

```ts
import { createActorStreamSource, createObservationAdapter, aiSubmitCommand }
  from "@farmandeh/sim-core/src/ai/api/index.ts";
import type { CommandBus } from "@farmandeh/sim-core/src/kernel/commands/bus.ts";

// host wiring (once per simulation)
const streams = createActorStreamSource(worldSeed);
const observe = createObservationAdapter(knwStore, knwConfig);

// inside a domain module's act hook (actor 42 of country 7, day 120)
const belief = observe.view({ observerId: 7, subjectId: 23, topicCode: 4, asOfDay: 120 });
if (belief.ok && belief.view.known && belief.view.staleness !== "stale") {
  const roll = streams.streamFor(42).nextUniform(); // the actor's OWN stream
  const amount = Math.floor(roll * belief.view.estimate);
  const outcome = aiSubmitCommand(bus, {
    commandId: nextCommandId,
    type: "trade.offer",               // a PLAYER catalogue type
    issuerEntityId: 7,
    issuedDay: 120,
    scheduledDay: 121,
    priority: 0,
    targets: [23],
    payload: { amount },
    causeRef: "goal:12/plan:3",        // the decision-chain link (DEC-006)
  });
  // outcome: { ok: true } (queued) or a boundary rejection; the single
  // result record comes from bus.applyDue(121) - same pipeline as the player
}
```

### Example 2 - a UI panel queries a foreign country's decision state

```ts
import { queryCurrentGoal, queryTopFactors } from "@farmandeh/sim-core/src/ai/api/index.ts";

// the player's panel reading country 9's AI actor (the player is NOT the
// owner, so the result is the observer-filtered public view)
const goal = queryCurrentGoal(aiState, actorId, { observerCountryId: playerCountryId });
if (goal.status === "ok") {
  render(goal.view.goalEpisode);        // the announced strategic direction
  render(goal.view.pathologyFlags);     // read-only pathology flags (AIC#UI)
  // goal.view.internals is null: personality/pressure/scheduling stay
  // hidden-intel for a non-owner (AIC_HIDDEN_INTEL_FIELDS, structurally
  // absent - 0 hidden fields leak in the 20-test sweep)
}
const factors = queryTopFactors(aiState, actorId, { observerCountryId: playerCountryId });
if (factors.status === "ok") {
  render(factors.view.factors);         // the 3 citable factors + remainder
}
```

## 7. Block checklist (WBS-034036..034042)

- [x] WBS-034036 - seeded per-actor decision streams on the KRN PRNG
      (`rng/actorStreams.ts`; 20/20 reproducibility, zero shared words,
      TC-0079)
- [x] WBS-034037 - the observation adapter over KNW views only
      (`observe/adapter.ts`; 25/25 escape hatches rejected, zero
      world-state handles, TC-0080)
- [x] WBS-034038 - AI command submission through the ONE Command Bus
      (`commands/submit.ts`; 30/30 paired fixtures identical, issuer
      kind unforgeable, TC-0081)
- [x] WBS-034039 - the observer-filtered query API
      (`api/queries.ts`; 4 functions, 0 hidden-intel fields for
      non-owners in 20 tests, TC-0082)
- [x] WBS-034040 - the no-world-read lint rule + mutation test
      (`eslint-rules/no-world-read-in-ai.mjs`, 5/5 seeded imports fire,
      0 violations in the ai tree, runs in the CI lint step, TC-0083)
- [x] WBS-034041 - the AIC.API anchor (`api/index.ts`; 4 public groups,
      5 upstream tasks closed, aggregate suite green with no skipped
      tests, TC-0084)
- [x] WBS-034042 - this module document (5 hooks, 4 API groups, 2
      examples, checklist complete - no open markers)
