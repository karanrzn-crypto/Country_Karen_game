// SEEDED VIOLATION fixture (P05 wave 1, ADR-0002 amendment 2026-12-28):
// geo -> sim-core is forbidden — @farmandeh/geo is a data LEAF with zero
// workspace dependencies; sim-core reads geo, never the other way round.
// Test input for scripts/test-boundary-rules.mjs; never imported by product code.
// (4 levels up: boundary -> fixtures -> geo -> sim-data -> packages/)
import "../../../../sim-core/src/index.ts";
