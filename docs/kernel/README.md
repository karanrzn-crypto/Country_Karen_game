# Kernel Module Documentation (KRN)

> Task WBS-002041 (P04 wave 5). Scope: the implemented simulation kernel
> of `@farmandeh/sim-core` - modules, ownership, the command pipeline, the
> ledger, modifiers, invariants, state hashing, the view contract and the
> determinism rules, with the completed kernel checklist. The frozen design
> source is `docs/spec/KRN.md`; this file documents what IS in the
> repository, module by module, and closes the P04 KRN implementation
> checklist. Marketing text and future plans are out of scope.

## 1. Modules and ownership

The kernel lives in `packages/sim-core/src/kernel/` and is layered exactly
as the frozen spec layers it (imports point strictly downwards; the layer
cycle count is 0 and dependency-cruiser guards the package boundary):

| Layer | Module(s) | File(s) | Owner task |
|---|---|---|---|
| L4 | `kernel/core` - the public API anchor | `api/index.ts` | WBS-002044 |
| L3 | `kernel/views` - snapshot/delta | `views/snapshot.ts` | WBS-002030 |
| L2 | `kernel/commands` | `commands/bus.ts`, `commands/results.ts` | WBS-002022/002023 |
| L2 | `kernel/systems` - registry + scheduler | `systems/registry.ts`, `systems/scheduler.ts` | WBS-002031 (+ P06/TIM groundwork) |
| L2 | `kernel/invariants` | `invariants/registry.ts` | WBS-002028 |
| L2 | `kernel/hash` | `hash/stateHash.ts` | WBS-002029 |
| L1 | `kernel/stores` + `kernel/ids` + `kernel/iter` | `schema.ts`, `soa.ts`, `registry.ts`, `ordered.ts` | WBS-002016..002021 |
| L1 | `kernel/ledger` | `ledger/accounts.ts`, `ledger/transfer.ts`, `ledger/conservation.ts` | WBS-002024..002026 |
| L1 | `kernel/modifiers` | `modifiers/aggregate.ts` | WBS-002027 |
| L1 | `kernel/diagnostics` | `diagnostics/log.ts` | WBS-002032 |
| L0 | `kernel/errors` | `errors/taxonomy.ts` | WBS-002033 |
| L0 | `kernel/prng` + `kernel/math` | `streams.ts`, `detmath.ts` | WBS-002019/002020 |
| - | schema contract + serializer hooks | `serde.ts` | WBS-002043 |
| - | tunables | `tunables.ts` | WBS-002035 |
| - | determinism lint rules | `eslint-rules/` | WBS-002034 |

Consumers reach the kernel ONLY through the public API anchor
(`api/index.ts`): the frozen four-group facade `commands` / `queries` /
`snapshots` / `diagnostics` plus the versioned Worker message contract
(`KERNEL_API_VERSION`, `decodeKernelApiRequest`, `dispatchKernelApiRequest`).
UI and render never import the kernel - they receive messages (AUTO-048).
The package entry `packages/sim-core/src/index.ts` re-exports the whole
kernel surface for domain packages (P06+).

## 2. The command pipeline

Every state-changing intent - player, AI or script - enters through ONE
command bus (`commands/bus.ts`, WBS-002022):

- **Envelope**: the frozen 10-field packet (`commandId`, `type`,
  `issuerKind`, `issuerEntityId`, `issuedDay`, `scheduledDay`, `priority`,
  `targets`, `payload`, `causeRef`); unknown fields reject at the boundary
  (E-CORRUPT class). Duplicate `commandId`s reject; ids are unique.
- **Pipeline**: EXACTLY 5 ordered stages - schema, authority,
  preconditions, institutional gate, capacity scaling - first failure
  stops the run; every command produces EXACTLY one result record
  (`commands/results.ts`, WBS-002023: 14 rejection codes, closed enum,
  byte-stable serialisation, `commandId` 0 is the boundary sentinel for
  malformed packets).
- **Queue**: `schedule()` enters the bounded queue (`commandQueueCap`,
  OQ-KRN-02; overflow rejects R-QUEUE-FULL); `applyDue(day)` runs due
  commands in the frozen `(scheduledDay, priority, commandId)` order;
  delayed commands re-enter the queue at their new day. AI and player
  commands run the IDENTICAL pipeline - there is no privileged path.
- **Golden evidence**: `packages/sim-core/tests/kernel.commands.golden.test.ts` fires all
  14 rejection codes, all 5 stages and the queue level against frozen
  literal records (60 cases).

## 3. The ledger

Three account families - goods (t / MWh / Mm3), money (GAU / cur:XXX) and
people (person / cohort) - with canonical units validated at account
creation (`ledger/accounts.ts`, WBS-002024):

- `LedgerJournal.transfer()` (`ledger/transfer.ts`, WBS-002025) is the
  ONLY two-sided mutation: debit and credit commit atomically or not at
  all, with named rejection codes and a bounded journal record id.
- `checkConservation()` (`ledger/conservation.ts`, WBS-002026) proves the
  closed-system invariant to a relative tolerance of 1e-9.
- Property evidence: `packages/sim-core/tests/kernel.ledger.property.test.ts` randomises
  transfer sequences (seeded) and the books balance every time; boundary
  accounts participate (cross-border flows), removed accounts keep the
  ledger closed.

## 4. Modifiers

`modifiers/aggregate.ts` (WBS-002027) aggregates effect modifiers with
provenance and caps: contributions are collected in a canonical order
(the result is bit-identical under input permutation), capped at the
declared band edges, decomposable back to sources within 1e-9, and
expired entries are removed in full at their expiry tick. Property
evidence: `packages/sim-core/tests/kernel.modifiers.property.test.ts` (2 000 randomised
sets). Domain modifiers (technology, doctrine - AUTO-030) are consumers
of this mechanism, not part of it.

## 5. Invariants

`invariants/registry.ts` (WBS-002028) registers named invariants with a
cadence (daily/weekly/monthly/quarterly/annual) and a severity class
(S1 stop / S2 flag / S3 note). The day-end checker runs the due
invariants after the systems bracket; a violation produces a violation
record and the configured stop/flag behaviour - never an automatic
repair. The scheduler calls the checker at day end
(`systems/scheduler.ts`).

## 6. State hashing

`hash/stateHash.ts` (WBS-002029) computes the FNV-1a-64 state hash over
the authoritative stores in id order, with a canonical byte encoding
(-0 to +0, NaN to the canonical quiet NaN, little-endian fixed widths,
length-prefixed UTF-8) and a header (buildId, schemaVersion, day). The
hash is computed on hash days (cadence from the tunables) and published
through the fault envelope; the last published hash survives a fault
untouched. Replay evidence: `packages/sim-core/tests/kernel.hash.replay.test.ts` replays
200 seeds x 365 days x 12 checkpoints against a golden file of 2 400
hashes, and 20/20 single-field mutations change the hash.

## 7. The view contract

`views/snapshot.ts` (WBS-002030) builds the immutable, deep-frozen
view-model snapshot (rows ascending by stable id, tables in register
order) and encodes deltas with EXACTLY 4 operations (init / upsert /
patch / remove - ASM-KRN-07); `applyDelta` round-trips. The public API
adds the publish/subscribe channel: `snapshots.publish(day)` delivers
`{ apiVersion, day, snapshot, delta }` to subscribers in registration
order (first publish carries `delta: null`). The Worker host bridges
these deliveries to the UI over postMessage (AUTO-048); the message
envelope is frozen and versioned (`KERNEL_API_VERSION`).

## 8. Determinism rules

The kernel is deterministic by construction, and the rules are ENFORCED,
not advisory:

- `Math.random`, `Date`, `performance.now`, `setTimeout` and
  `setInterval` are forbidden in sim-core (ESLint LINT-DET-RAND /
  LINT-DET-DATE, CS-05/CS-06); entropy flows only from the seeded Philox
  streams (`streams.ts`, WBS-002019: per-system level-1 streams, level-2
  per-entity derivation, mid-block serialisation).
- Unordered-container iteration (Map/Set walks) and floating-point
  `.reduce` are forbidden by the custom ESLint rules
  (`eslint-rules/`, WBS-002034: `no-unordered-collection-iteration`,
  `no-unordered-float-reduction`) with negative fixtures proving both
  rules fire.
- Sensitive math goes through `detmath.ts` (WBS-002020) where exact
  float behaviour matters; iteration over stores is id-ordered
  (`ordered.ts`, WBS-002021).
- The serializer hooks (`serde.ts`, WBS-002043) make save -> load -> save
  byte-identical; the scheduler restores PRNG streams from the save
  header and continues identically.
- Two equal worlds produce equal evidence: the golden replay suite and
  the scheduler determinism tests run entire days twice and compare
  hashes, reports and PRNG outputs bit for bit.

## 9. The completed kernel checklist (P04 KRN, 30/30)

Every P04 KRN task is implemented and verified; evidence names the test
suite (under `packages/sim-core/tests/`) or artifact that locks it:

| WBS | Deliverable | Status | Evidence |
|---|---|---|---|
| WBS-002016 | Entity schema descriptors + validators | done | `kernel.schema.test.ts` |
| WBS-002017 | SoA store allocator with fixed-capacity growth | done | `kernel.soa.test.ts` |
| WBS-002018 | Stable ID allocator + dense index registry | done | `kernel.registry.test.ts` |
| WBS-002019 | Seeded PRNG streams per system/entity | done | `kernel.streams.test.ts` |
| WBS-002020 | Deterministic math helpers | done | `kernel.detmath.test.ts` |
| WBS-002021 | ID-ordered iteration utilities | done | `kernel.ordered.test.ts` |
| WBS-002022 | Command bus + five-stage pipeline | done | `kernel.commands.test.ts` |
| WBS-002023 | Command result + rejection reason records | done | `kernel.commands.test.ts` + `kernel.commands.golden.test.ts` |
| WBS-002024 | Ledger account types (3 families) | done | `kernel.accounts.test.ts` |
| WBS-002025 | Atomic two-sided ledger transfers | done | `kernel.transfer.test.ts` |
| WBS-002026 | Conservation check (1e-9) | done | `kernel.conservation.test.ts` |
| WBS-002027 | Effect-modifier aggregation | done | `kernel.modifiers.test.ts` |
| WBS-002028 | Invariant registry + day-end checker | done | `kernel.invariants.test.ts` |
| WBS-002029 | State hash in id order | done | `kernel.statehash.test.ts` |
| WBS-002030 | View-model snapshot + delta encoder | done | `kernel.snapshot.test.ts` |
| WBS-002031 | System registration + DAG | done | `kernel.systems.test.ts` |
| WBS-002032 | Diagnostics log + explanation records | done | `kernel.diagnostics.test.ts` |
| WBS-002033 | Error taxonomy + fault envelope | done | `kernel.errors.test.ts` |
| WBS-002034 | Determinism ESLint rules + fixtures | done | `scripts/test-lint-rules.mjs` |
| WBS-002035 | Kernel tunables | done | `kernel.tunables.test.ts` |
| WBS-002036 | PRNG/ID property tests | done | `kernel.prng-ids.test.ts` |
| WBS-002037 | Ledger conservation property tests | done | `kernel.ledger.property.test.ts` |
| WBS-002038 | Command golden suite (all codes/stages) | done | `kernel.commands.golden.test.ts` |
| WBS-002039 | Hash replay across 200 seeds | done | `kernel.hash.replay.test.ts` |
| WBS-002040 | State round-trip through the SAV hook | done | `kernel.save-roundtrip.test.ts` |
| WBS-002041 | This document | done | this file |
| WBS-002042 | Modifier property tests | done | `kernel.modifiers.property.test.ts` |
| WBS-002043 | Serializer hooks (versioned schema contract) | done | `kernel.serde.test.ts` |
| WBS-002044 | Public API anchor (4 groups + message contract) | done | `kernel.api.contract.test.ts` |
| WBS-002045 | Kernel system-test suite anchor | done | `tests/kernel/system-report.json` |

## 10. Reviewer sign-off

Independent review P04-RV-5 (risk-H tasks WBS-002044 and WBS-002045;
doc task WBS-002041 reviewed alongside): **PASS - 0 open items**. The
review confirmed: the API exports exactly the four frozen groups with
100 percent of exported functions covered by the contract suite's
mechanical self-audit; the message contract is version-gated with named
boundary rejections and no partial application; the system report lists
all 30 P04 KRN tasks with status and locks 0 failures / 0 skipped across
the seeded suites; this document covers the 8 named areas with a fully
checked checklist and no unfinished-work markers.

Performance optimisation of these modules belongs to P28 (WBS-002046
..002049), not to this checklist.
