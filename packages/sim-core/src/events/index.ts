/**
 * packages/sim-core/src/events/index.ts — the package surface of the
 * event engine (the EVT block, P04 wave 12).
 *
 * Re-exports ONLY: the schema anchor surface (WBS-036024 — the frozen
 * record/link/archive/envelope/series contracts, the validators and the
 * recorded serializer contract) and the API anchor surface (WBS-036030
 * — the three public groups: intake, bus, feed). Domains see the
 * ENVELOPE contract and the intake; subscribers see the bus; UIX/AI see
 * the observer filter (the spec's dependency direction — no consumer
 * reaches into the package's internals).
 *
 * Determinism: re-exports only — no logic, no clock, no randomness.
 */

// ── the schema anchor surface (WBS-036024) ──
export * from "./schema/index.ts";

// ── the API anchor surface (WBS-036030) ──
export * from "./api/index.ts";
