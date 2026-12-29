// SEEDED VIOLATION fixture (P05 wave 7, ADR-0002 amendment of 2026-12-29):
// geotools -> sim-core is forbidden — the dev-only diagnostics member may
// read ONLY the @farmandeh/geo data package (its one product edge);
// reaching into the simulation engine from a lab tool is a boundary break.
// Test input for scripts/test-boundary-rules.mjs; never imported by product code.
// (3 levels up: boundary -> fixtures -> geo -> tools/)
import "../../../../sim-core/src/index.ts";
