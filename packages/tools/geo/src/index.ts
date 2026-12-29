/**
 * @farmandeh/geotools — public anchor (WBS-008041).
 *
 * The geo diagnostics tool: a machine-readable JSON report of province
 * count, per-tier geometry sizes, topology validation results and
 * adjacency statistics for the lab and the build (GEO spec Outputs row
 * 7; interactive dashboards are not included).
 *
 * Public groups:
 *  - DIAGNOSTICS — the pure report generator over loaded sources and
 *    its deterministic serialiser; the committed-artifact loader lives
 *    in cli.ts (the command entry).
 *
 * Version stamp: GEOTOOLS_API_VERSION=1. The member is a dev-only tool
 * per the ADR-0002 amendment of 2026-12-29: it may import the
 * @farmandeh/geo data package (its one allowed product edge) and no
 * product package may ever import it.
 */
export {
  diagnosticsVertexCountOf,
  generateGeoDiagnostics,
  serializeGeoDiagnostics,
} from "./diagnostics.ts";
export type {
  DiagnosticsAdjacency,
  DiagnosticsProvinceFeature,
  DiagnosticsTierRow,
  DiagnosticsTierSource,
  DiagnosticsTopology,
  GeoDiagnosticsReport,
  GeoDiagnosticsSources,
} from "./diagnostics.ts";

export const GEOTOOLS_API_VERSION = 1;
