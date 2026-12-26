/**
 * @farmandeh/sim-core — simulation engine entry.
 * P04 wave 1 (WBS-002016..002021, WBS-002036): entity schema descriptors,
 * SoA store allocator, stable-ID registry, seeded Philox PRNG streams,
 * deterministic math helpers and ID-ordered iteration (ADR-0002/0004;
 * owner KRN). Later waves add the command bus, ledgers, invariants,
 * registration, state hash and the SAV container hook.
 */
export * from "./kernel/schema.ts";
export * from "./kernel/detmath.ts";
export * from "./kernel/streams.ts";
export * from "./kernel/soa.ts";
export * from "./kernel/registry.ts";
export * from "./kernel/ordered.ts";
