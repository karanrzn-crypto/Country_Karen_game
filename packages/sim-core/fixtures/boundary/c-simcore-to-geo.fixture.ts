// CLEAN fixture (P05 wave 1, ADR-0002 amendment 2026-12-28): sim-core ->
// geo is an ALLOWED direction (the INF spatial query service imports the
// sim-data/geo package — INF#import-directions).
// Test input for scripts/test-boundary-rules.mjs; never imported by product code.
import "../../../sim-data/geo/src/index.ts";
