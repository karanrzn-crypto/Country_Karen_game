/**
 * districts-decision.ts — the district-source decision record (WBS-008054,
 * P05 wave 9).
 *
 * WHAT THIS MODULE IS. The candidate evaluation record for the district
 * level of the map: WHICH external datasets were evaluated for districts
 * and urban land use, their licence status against the ADR-0010 allowlist,
 * and the ONE chosen fallback. The committed artifact
 * data/geo/districts-source-decision.json is the EXACT serialization of
 * the DISTRICTS_SOURCE_DECISION constant below (the single source of
 * truth; JSON.stringify(DISTRICTS_SOURCE_DECISION, null, 1) + "\n" must
 * be byte-equal to the committed file — locked by the suite and by the
 * P05-RV-9 independent review).
 *
 * THE EVALUATION (recorded, not decided here):
 *  - GADM v4.1 admin-2/3 — REJECTED-LICENCE: free-for-non-commercial is
 *    not on the ADR-0010 allowlist (no share-alike/non-commercial terms);
 *  - OpenStreetMap admin boundaries + land use — REJECTED-LICENCE: ODbL
 *    1.0 share-alike is on the ADR-0010 explicit reject list;
 *  - Natural Earth admin-1 — INSUFFICIENT-GRANULARITY: province level
 *    only; kept as the committed base layer, not a district source;
 *  - ESA WorldCover 10 m land cover — NOT-TAKEN: terabyte-scale for a
 *    need already served by the committed 300 m CCI raster;
 *  - the PROCEDURAL first-party fallback — CHOSEN: no district-level
 *    dataset with a licence on the ADR-0010 allowlist exists at a
 *    feasible scale, so the licence-clean guarantee is kept by generating
 *    districts procedurally.
 *
 * WHAT THIS MODULE IS NOT. It never decides the URB generation rules
 * themselves (the procedural baseline's OWNER is URB; the rules live in
 * the URB spec and its future implementation) and it carries no geometry.
 * The validator below is structural: it fails every seeded mutation
 * (missing licence status, no fallback, two fallbacks, non-procedural
 * baseline, single external source class, empty reason) and never
 * consults the filesystem.
 *
 * Determinism: the constant is frozen data — no clock, no entropy, fixed
 * key order (LINT-DET-DATE/RAND/ORDER).
 */

// ---- public types -------------------------------------------------------------

export type DistrictsSourceClass = "districts" | "land-use" | "districts+land-use" | "procedural";

export type DistrictsSourceVerdict =
  | "rejected-licence"
  | "insufficient-granularity"
  | "not-taken"
  | "chosen-fallback";

export interface DistrictsSourceCandidate {
  /** stable candidate id (kebab-case, unique in the record) */
  id: string;
  /** human-readable candidate name */
  name: string;
  /** what kind of source this candidate is */
  sourceClass: DistrictsSourceClass;
  /** "data" for external datasets, "procedural" for the first-party fallback */
  kind: "data" | "procedural";
  /** licence status against the ADR-0010 allowlist — non-empty on EVERY candidate */
  licenceStatus: string;
  /** the evaluation verdict */
  verdict: DistrictsSourceVerdict;
  /** the documented reason for the verdict — non-empty */
  reason: string;
}

export interface DistrictsSourceBaseline {
  /** the baseline generation mode — "procedural" (the chosen fallback) */
  mode: "procedural";
  /** the owning domain of the generation rules */
  owner: "URB";
  /** non-empty documented reasons for the baseline */
  reasons: string[];
  /** the committed base layers the procedural rules consume */
  baseLayers: string[];
}

export interface DistrictsSourceDecision {
  type: "farmandeh/geo-districts-source-decision@1";
  candidates: DistrictsSourceCandidate[];
  baseline: DistrictsSourceBaseline;
}

export interface DistrictsDecisionIssue {
  check: string;
  message: string;
}

export interface DistrictsDecisionReport {
  pass: boolean;
  candidateCount: number;
  fallbackCount: number;
  externalSourceClasses: string[];
  issues: DistrictsDecisionIssue[];
}

// ---- the frozen decision record (single source of truth) -----------------------

export const DISTRICTS_SOURCE_DECISION: DistrictsSourceDecision = {
  type: "farmandeh/geo-districts-source-decision@1",
  candidates: [
    {
      id: "gadm-4-1-admin2-3",
      name: "GADM v4.1 admin-2/admin-3 boundaries",
      sourceClass: "districts",
      kind: "data",
      licenceStatus: "REJECTED-LICENCE — free-for-non-commercial, not on the ADR-0010 allowlist",
      verdict: "rejected-licence",
      reason: "the GADM licence terms permit non-commercial use only, which is not an allowlisted licence family in ADR-0010 (L6 audit gate)",
    },
    {
      id: "osm-admin-landuse",
      name: "OpenStreetMap administrative boundaries + land-use polygons",
      sourceClass: "districts+land-use",
      kind: "data",
      licenceStatus: "REJECTED-LICENCE — ODbL 1.0 share-alike, on the ADR-0010 explicit reject list",
      verdict: "rejected-licence",
      reason: "ODbL 1.0 share-alike is explicitly rejected by ADR-0010; the share-alike obligation is incompatible with the game's distribution terms",
    },
    {
      id: "natural-earth-admin1",
      name: "Natural Earth admin-1 states/provinces",
      sourceClass: "districts",
      kind: "data",
      licenceStatus: "ALLOWED — public domain (NE v5.1.2 dedication, audit LA-2026-001)",
      verdict: "insufficient-granularity",
      reason: "province level only — no district-level geometry; kept as the committed base layer the procedural rules sit on top of",
    },
    {
      id: "esa-worldcover-10m",
      name: "ESA WorldCover 10 m land cover",
      sourceClass: "land-use",
      kind: "data",
      licenceStatus: "ALLOWED — CC-BY-4.0 (audit-family L8)",
      verdict: "not-taken",
      reason: "terabyte-scale global 10 m raster for a land-use need already served by the committed 300 m CCI raster of wave 8",
    },
    {
      id: "procedural-first-party",
      name: "Procedural first-party district generation",
      sourceClass: "procedural",
      kind: "procedural",
      licenceStatus: "FIRST-PARTY — no external licence; in-house generation keeps the licence-clean guarantee",
      verdict: "chosen-fallback",
      reason: "no district-level dataset with a licence on the ADR-0010 allowlist exists at a feasible scale, so districts are generated procedurally",
    },
  ],
  baseline: {
    mode: "procedural",
    owner: "URB",
    reasons: [
      "no district-level dataset with a licence on the ADR-0010 allowlist exists at a feasible scale, so the licence-clean guarantee is kept by generating districts procedurally",
    ],
    baseLayers: [
      "provinces.geojson (Natural Earth admin-1 v5.1.2, committed base layer)",
      "settlements.geojson (Natural Earth populated places, committed)",
      "terrain raster (ETOPO 2022 30s, committed wave-8 grid)",
      "land-cover raster (ESA CCI 2020 300 m, committed wave-8 grid)",
    ],
  },
};

// ---- the structural validator ---------------------------------------------------

const EXTERNAL_SOURCE_CLASSES = new Set(["districts", "land-use", "districts+land-use"]);
/** canonical report order for the external source classes (no Set iteration — LINT-DET-ORDER) */
const CANONICAL_EXTERNAL_CLASSES = ["districts", "land-use", "districts+land-use"];
const ALLOWED_TOP_LEVEL_KEYS = ["type", "candidates", "baseline"];

/**
 * Structural validation of a districts-source decision record. Fails every
 * seeded mutation: missing licence status, no fallback, two fallbacks,
 * non-procedural baseline, single external source class, empty reason —
 * plus the type/id- uniqueness/unknown-key guards. Pure: no filesystem,
 * never throws; the report lists every issue it found.
 */
export function validateDistrictsDecision(doc: unknown): DistrictsDecisionReport {
  const issues: DistrictsDecisionIssue[] = [];
  const record = (doc ?? {}) as Partial<DistrictsSourceDecision> & Record<string, unknown>;

  if (record.type !== "farmandeh/geo-districts-source-decision@1") {
    issues.push({ check: "type", message: "type must be farmandeh/geo-districts-source-decision@1" });
  }
  for (const key of Object.keys(record)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.includes(key)) {
      issues.push({ check: "no-urb-rules", message: `unknown top-level key "${key}" — the record never decides the URB generation rules themselves` });
    }
  }

  const candidates = Array.isArray(record.candidates) ? (record.candidates as DistrictsSourceCandidate[]) : [];
  if (candidates.length < 4) {
    issues.push({ check: "candidate-floor", message: `${candidates.length} candidates — the floor is 4 (GADM, OSM, NE, WorldCover + the fallback)` });
  }
  const seenIds = new Set<string>();
  for (const c of candidates) {
    if (typeof c.id !== "string" || c.id.length === 0) {
      issues.push({ check: "candidate-id", message: "a candidate carries no id" });
    } else if (seenIds.has(c.id)) {
      issues.push({ check: "candidate-id", message: `duplicate candidate id "${c.id}"` });
    } else {
      seenIds.add(c.id);
    }
    if (typeof c.licenceStatus !== "string" || c.licenceStatus.trim().length === 0) {
      issues.push({ check: "licence-status", message: `candidate ${c.id ?? "(no id)"} has no licence status — every candidate carries one (0 without)` });
    }
    if (typeof c.reason !== "string" || c.reason.trim().length === 0) {
      issues.push({ check: "reason", message: `candidate ${c.id ?? "(no id)"} has an empty reason` });
    }
  }

  const fallbacks: DistrictsSourceCandidate[] = [];
  for (const c of candidates) {
    if (c.verdict === "chosen-fallback") fallbacks.push(c);
  }
  if (fallbacks.length !== 1) {
    issues.push({ check: "single-fallback", message: `${fallbacks.length} chosen-fallback candidates — exactly one is allowed` });
  }

  const externalSeen = new Set<string>();
  for (const c of candidates) {
    if (EXTERNAL_SOURCE_CLASSES.has(c.sourceClass as string)) externalSeen.add(c.sourceClass as string);
  }
  const externalClasses: string[] = [];
  for (const cls of CANONICAL_EXTERNAL_CLASSES) {
    if (externalSeen.has(cls)) externalClasses.push(cls);
  }
  if (externalClasses.length < 2) {
    issues.push({ check: "source-classes", message: `${externalClasses.length} external source classes — 2+ required (districts + land-use)` });
  }

  const baseline = (record.baseline ?? {}) as Partial<DistrictsSourceBaseline>;
  if (baseline.mode !== "procedural") {
    issues.push({ check: "baseline-mode", message: `baseline mode must be "procedural" (got ${String(baseline.mode)})` });
  }
  if (baseline.owner !== "URB") {
    issues.push({ check: "baseline-owner", message: `baseline owner must be "URB" (got ${String(baseline.owner)})` });
  }
  const reasons = Array.isArray(baseline.reasons) ? baseline.reasons : [];
  if (reasons.length === 0) {
    issues.push({ check: "baseline-reasons", message: "the baseline carries no reason" });
  } else {
    for (const r of reasons) {
      if (typeof r !== "string" || r.trim().length === 0) {
        issues.push({ check: "baseline-reasons", message: "a baseline reason is empty" });
      }
    }
  }

  return {
    pass: issues.length === 0,
    candidateCount: candidates.length,
    fallbackCount: fallbacks.length,
    externalSourceClasses: externalClasses,
    issues,
  };
}
