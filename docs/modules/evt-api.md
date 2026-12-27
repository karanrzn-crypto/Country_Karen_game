# EVT Engine API Module Documentation (EVT.API)

> Task WBS-036031 (P04 wave 12). Scope: the public API of the event
> engine of `@farmandeh/sim-core` - the three API groups (intake, bus,
> feed), the domain emission envelope, the subscription and feed rules,
> two worked emitter examples and the completed block checklist. The
> frozen design source is `docs/spec/EVT.md` (Event ontology, Emitted
> catalogue, Data, Propagation limits); this file documents what IS in
> the repository and closes the EVT block (WBS-036019..036030). News
> templates, notification priorities and the archive browser UI are out
> of scope (P25/P26 tasks WBS-036053/036054/036061).

## 1. The anchors and the three public API groups

The block's ONE import surface is the anchor module
`packages/sim-core/src/events/api/index.ts` (WBS-036030). It exports
exactly three groups, stamps the contract version `EVT_API_VERSION = 1`
and closes the anchor record `evtApiAnchor()` over the three upstream
tasks. The schema block has its OWN anchor
(`packages/sim-core/src/events/schema/index.ts`, WBS-036024): the five
frozen record/link/archive/envelope/series contracts, their validators
and the recorded serializer contract
`EVT_SCHEMA_SERIALIZER_VERSION = 1` (the canonical field order with the
u64 ordinals as decimal strings, locked by the round-trip suite). The
package surface `packages/sim-core/src/events/index.ts` re-exports both.

| # | Group | Entry points | Owner task | Module |
|---|---|---|---|---|
| 1 | `intake` | `DomainEventIntake` | WBS-036026 | `packages/sim-core/src/events/api/intake.ts` |
| 2 | `bus` | `EventBus` | WBS-036025 | `packages/sim-core/src/events/bus/bus.ts` |
| 3 | `feed` | `filterObserverFeed` | WBS-036027 | `packages/sim-core/src/events/api/observer-filter.ts` |

## 2. The envelope contract (what an emitting domain hands in)

The envelope is THE delivery contract between an emitting domain and EVT
(WBS-036022, the frozen Emitted-catalogue table): exactly 5 fields -
`senderDomain`, `eventId`, `category`, `payloadRef`, `emissionDay`. The
sender domain is restricted to the closed catalogue of the 10 SIGNED
spec rows (DIP, TER, POL, ELE, ORG, CTY, CLM, HHD, MKT, AGR); WAR stays
out until its spec freezes (RV-8 clause 4) and rejects with
`EVT-INTAKE-SENDER-DOMAIN`. The category is one of the exactly-5 record
categories (state-change, scheduled, random, conditional, emergent); an
unknown category rejects with `EVT-INTAKE-CATEGORY`. The payload itself
stays in the sender's own store - `payloadRef` points there and EVT
never copies it (ASM-EVT-01).

The intake is total over unknown input (zero silent drops, WBS-036026):
every call returns either `{accepted: true, seq, envelope}` with the
ordinal allocated from the run's deterministic counter, or a rejection
carrying a named `EVT-INTAKE-*` reason code - and every rejection is
recorded in the intake's append-only rejection ledger
(`rejectionLog()`), the evidence the host mirrors into the KRN
diagnostics log. The ordinal allocator (WBS-036028,
`packages/sim-core/src/events/ids/alloc.ts`) hands out the unique
monotonic u64 ordinals 1, 2, 3, ... in emission order; its state image
carries the world seed and `restoreEventSeqAllocator(expectedSeed,
state)` REFUSES an image minted under a different seed
(`EVT-ID-SEED-MISMATCH`) - a foreign run's counter never continues this
run's sequence. Same seed + same emission order -> identical ordinals
(20 of 20 runs over 10'000 ids).

## 3. Subscription rules (the bus)

`EventBus.subscribe(subscription)` registers the 3-part filter
(subscriberId, categories, scopeLevels, scopeIds); an EMPTY list in any
part is the explicit wildcard. A published record matches a subscriber
when (1) its category is in the subscription's category list, (2) its
scope level is in the scope-level list, and (3) when the subscription
pins scope ids, at least one of the record's scope entity ids is pinned
- a pinned subscription never matches a zero-id global scope (0
deliveries to a non-matching scope; proven on 500 constructed fixtures
where the expected match is a function of the construction flags alone).
`dispatch()` flushes the pending queue in the canonical order -
publication order first, then ascending subscriberId (with same-
subscriber subscriptions in subscription order) - and the order is a
pure function of the (publish, subscribe) sequence: 20 rebuilt buses
produce identical delivery arrays. Publishing validates through the ONE
record path (`validateEventRecord`, WBS-036019); an invalid record
queues nothing.

## 4. Feed rules (the observer filter)

`filterObserverFeed(store, config, query, entries)` is the fairness
path of the news/notification feeds (WBS-036027): an entry whose archive
key names a country is visible EXACTLY when the observer's KNW view of
that country (at the query's topic and day) is known - the information
rules are owned by KNW, the filter adds none of its own (the same
boundary as the AIC observation adapter). Entries without a country key
(a zero-actor global phenomenon, EVT spec edge case 8) are world-public.
The ONE EVT-owned rule on this path is the sensitivity hook: an entry
flagged `blocked` never enters a feed (it stays complete in the archive
- "0 gated events dropped from the archive"); gated entries stay with
their abstract presentation left to UIX. The reveal latency is within 1
day of the KNW reveal (the view query is as-of-day, so the entry shows
the SAME day the knowledge record lands - 20 fixtures check before,
at and after). The filter is read-only: the store image is bit-identical
across the sweep.

## 5. The append-only and determinism rules

- The archive (`packages/sim-core/src/events/schema/archive.ts`,
  WBS-036021) exposes NO update and NO delete anywhere on its surface;
  corrections are NEW records carrying `correctionOf` pointing at an
  existing earlier seq. Every stored entry is a deep-frozen structural
  copy - a write through any returned reference throws, and the archive
  image (`image()`) stays bit-identical. The append-only property run
  (WBS-036029) proves 10'000 random append/update/delete sequences keep
  all earlier records unchanged, and the 5 seeded corruption mutations
  (unfrozen storage, live interior array, duplicate acceptance, read
  reordering, silent append drop) each FAIL the property.
- The causal link index (`packages/sim-core/src/events/schema/link.ts`,
  WBS-036020) is acyclic BY CONSTRUCTION: both directed kinds normalise
  onto one causal DAG ("cause" contributes from -> to; "consequence"
  contributes to -> from; "same-chain" contributes no edge) and `addLink`
  rejects any link that would close a cycle (`EVT-LINK-CYCLE`; a link to
  an ancestor is exactly such a link - the always-on anti-cycle guard of
  the Propagation limits section). Exactly 3 typed kinds exist.
- No wall-clock and no unseeded entropy anywhere in the events tree (the
  repo LINT-DET-DATE/LINT-DET-RAND rules cover `packages/sim-core/src/events/`;
  the verify lint stage asserts 0 violations).

## 6. Two examples

### Example 1 - a domain emits a war declaration through the intake

```ts
import { createEventSeqAllocator, DomainEventIntake }
  from "@farmandeh/sim-core/src/events/index.ts";

// host wiring (once per simulation)
const allocator = createEventSeqAllocator(worldSeed);
const intake = new DomainEventIntake(allocator);

// inside DIP's emission step (day 120): the envelope is the 5-field
// contract; the payload stays in DIP's own store (payloadRef 9001)
const result = intake.intake({
  senderDomain: "DIP",          // a signed catalogue row
  eventId: 1,                   // WarDeclared
  category: "state-change",     // one of the exactly-5 categories
  payloadRef: 9001,             // DIP's own payload record
  emissionDay: 120,
});
if (result.accepted) {
  // result.seq is the deterministic ordinal (e.g. 1000n) the pipeline
  // stamps on the event record before the archive append (P25 wiring)
  buildRecordAndArchive(result.seq, result.envelope);
} else {
  // a named rejection - NEVER a silent drop; the ledger already holds it
  console.log(result.code, result.message);   // e.g. EVT-INTAKE-SENDER-DOMAIN
}
```

### Example 2 - the news pipeline subscribes and the player feed filters

```ts
import { EventBus, filterObserverFeed }
  from "@farmandeh/sim-core/src/events/index.ts";
import { DEFAULT_KNW_CONFIG } from "@farmandeh/sim-core/src/knowledge/index.ts";

// the notification pipeline subscribes to emergent chains (wildcard
// scope), the UI player feed subscribes pinned to the player's country
const bus = new EventBus();
bus.subscribe({ subscriberId: 1, categories: ["emergent"], scopeLevels: [], scopeIds: [] });
bus.subscribe({ subscriberId: 2, categories: [], scopeLevels: [], scopeIds: [playerCountryId] });
bus.publish(record);          // a validated EventRecord (seq 1050, POL unrest, severity 3)
const deliveries = bus.dispatch();   // canonical order, exactly once per publication

// the player's feed: only what the player's knowledge covers, blocked
// content never shows (it stays complete in the archive)
const feed = filterObserverFeed(knwStore, DEFAULT_KNW_CONFIG,
  { observerId: playerCountryId, topicCode: 4, asOfDay: 120 }, archiveEntries);
render(feed.visible);         // feed.hiddenByKnowledge / hiddenBySensitivity are the audit counters
```

## 7. Block checklist (WBS-036019..036031)

- [x] WBS-036019 - the event record schema + validators
      (`schema/event.ts`; 20 valid fixtures, 40 malformed rejected with
      named codes, the canonical serialiser round-trip, TC-0085)
- [x] WBS-036020 - the causal link schema with the acyclic check
      (`schema/link.ts`; 20 cycle fixtures rejected, 20 acyclic accepted,
      exactly 3 typed kinds, the 1000-case property run, TC-0086)
- [x] WBS-036021 - the append-only archive with unique ids
      (`schema/archive.ts`; 20 update + 20 delete attempts rejected with
      the image unchanged, 20 duplicates rejected, 0 records lost in the
      1000-record write, TC-0087)
- [x] WBS-036022 - the domain emission envelope
      (`schema/envelope.ts`; 15 fixtures missing sender or day rejected,
      15 valid accepted, the 10-domain signed catalogue with the WAR
      row pending, TC-0088)
- [x] WBS-036023 - the multi-resolution series records
      (`schema/series.ts`; 10 fixtures without the disclosure field
      rejected, the OHLC family required and consistent in 20 fixtures,
      all 3 resolutions accepted, TC-0089)
- [x] WBS-036028 - the deterministic ordinal allocator
      (`ids/alloc.ts`; same seed -> identical 10'000 ordinals in 20 of
      20 runs, the seed-bound state image, TC-0090)
- [x] WBS-036029 - the append-only property run
      (`packages/sim-core/tests/events/archive.append.property.test.ts`; 10'000 of 10'000
      sequences keep all earlier records unchanged, 5 of 5 seeded
      corruption mutations fail the property, TC-0091)
- [x] WBS-036024 - the EVT.SCHEMA anchor (`schema/index.ts`; 7 of 7
      upstream tasks closed, the serializer contract version 1 recorded,
      TC-0095)
- [x] WBS-036025 - the event bus with category/scope routing
      (`bus/bus.ts`; 500 routing fixtures, the identical delivery order
      across 20 runs, 0 deliveries to a non-matching scope, TC-0092)
- [x] WBS-036026 - the domain event intake with envelope validation
      (`api/intake.ts`; 30 valid accepted, 20 invalid rejected with
      reason codes, 0 silent drops - the rejection ledger holds every
      one, TC-0093)
- [x] WBS-036027 - the observer-relative feed filter over KNW views
      (`api/observer-filter.ts`; 50 out-of-view events hidden, 0 wrongly
      hidden across 10 observers, the reveal within 1 day in 20
      fixtures, blocked content never feeds, TC-0094)
- [x] WBS-036030 - the EVT.API anchor (`api/index.ts`; exactly 3 public
      groups, 3 of 3 upstream tasks closed, the version stamp, TC-0095)
- [x] WBS-036031 - this module document (3 API groups, the envelope
      contract, 2 examples, the checklist complete - no open markers)
