/**
 * @farmandeh/sim-core — simulation engine entry.
 * P04 wave 1 (WBS-002016..002021, WBS-002036): entity schema descriptors,
 * SoA store allocator, stable-ID registry, seeded Philox PRNG streams,
 * deterministic math helpers and ID-ordered iteration (ADR-0002/0004;
 * owner KRN).
 * P04 wave 2 (WBS-002022..002029, WBS-002035, WBS-002037): kernel
 * tunables, command bus with the five-stage pipeline and result records,
 * three-family ledger (accounts / atomic transfer / conservation check),
 * effect-modifier aggregation with provenance and caps, invariant registry
 * with the day-end checker, and the canonical FNV-1a state hash.
 * P04 wave 3 (WBS-002030..002034, WBS-002039/002042): the typed error
 * taxonomy and fault envelope, the structured diagnostics log and
 * explanation records, system registration with read/write sets and the
 * scheduler DAG, and the read-only view-model snapshot/delta encoder.
 * P04 wave 4 (WBS-002043, WBS-002038/002040): the versioned serializer
 * hooks (entity stores, ledger accounts + journal, PRNG streams) and the
 * day-stepping scheduler wired to the registry DAG (P06/TIM groundwork).
 * P04 wave 5 (WBS-002044): the stable PUBLIC API anchor — the frozen
 * four-group facade (commands, queries, snapshots, diagnostics) with the
 * versioned Worker message contract.
 * Later waves add the remaining SAV integration and the domain systems.
 */
export * from "./kernel/schema.ts";
export * from "./kernel/detmath.ts";
export * from "./kernel/streams.ts";
export * from "./kernel/soa.ts";
export * from "./kernel/registry.ts";
export * from "./kernel/ordered.ts";
export * from "./kernel/tunables.ts";
export * from "./kernel/errors/taxonomy.ts";
export * from "./kernel/diagnostics/log.ts";
export * from "./kernel/systems/registry.ts";
export * from "./kernel/views/snapshot.ts";
export * from "./kernel/commands/results.ts";
export * from "./kernel/commands/bus.ts";
export * from "./kernel/ledger/accounts.ts";
export * from "./kernel/ledger/transfer.ts";
export * from "./kernel/ledger/conservation.ts";
export * from "./kernel/modifiers/aggregate.ts";
export * from "./kernel/invariants/registry.ts";
export * from "./kernel/hash/stateHash.ts";
export * from "./kernel/serde.ts";
export * from "./kernel/systems/scheduler.ts";
export * from "./kernel/api/index.ts";
