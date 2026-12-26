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
 * Later waves add system registration (read/write sets + scheduler DAG),
 * view-model snapshots and the SAV container hook.
 */
export * from "./kernel/schema.ts";
export * from "./kernel/detmath.ts";
export * from "./kernel/streams.ts";
export * from "./kernel/soa.ts";
export * from "./kernel/registry.ts";
export * from "./kernel/ordered.ts";
export * from "./kernel/tunables.ts";
export * from "./kernel/commands/results.ts";
export * from "./kernel/commands/bus.ts";
export * from "./kernel/ledger/accounts.ts";
export * from "./kernel/ledger/transfer.ts";
export * from "./kernel/ledger/conservation.ts";
export * from "./kernel/modifiers/aggregate.ts";
export * from "./kernel/invariants/registry.ts";
export * from "./kernel/hash/stateHash.ts";
