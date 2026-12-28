/**
 * claims.ts — the claim/status marker table of the audited source
 * (WBS-008027, P05 wave 5).
 *
 * WHAT THIS TABLE IS. A row-per-source-feature registry of the markers the
 * pinned Natural Earth admin-1 blob itself carries on territories of special
 * status. Two mechanical marker classes exist:
 *
 *  - iso-tilde — an `iso_3166_2` value ending in "~" (188 features of the
 *    pinned blob). Natural Earth's own encoding of "no ISO 3166-2 code
 *    assigned / unassigned-claimed-area marker" (the same reading the wave-1
 *    province build documents when excluding the unnamed ones).
 *  - dispute-note — a `note` value that references the administration of the
 *    feature by or for ANOTHER geopolitical unit. The pinned blob carries
 *    exactly four such note values (the census below is emitted into the
 *    validation report for independent review):
 *      "part of Nagorno-Karabakh", "partly in Nagorno-Karabakh",
 *      "partially in Nagorno-Karabakh", "Also administers Golan".
 *
 * WHAT THIS TABLE IS NOT. It does not identify claimants (who claims what):
 * that is TER/SCN scenario data — the base table carries the source markers
 * and the sov_a3/adm0_a3 sovereignty-vs-administering code pair verbatim,
 * with no interpretation. The sov_a3 != adm0_a3 field comparison is
 * deliberately NOT a marker: on the pinned blob 675 features disagree, and
 * the pattern is Natural Earth's internal "X1" subordinate-sovereignty
 * coding (GB1/FR1/US1/CH1...), not a dispute statement.
 *
 * Free-text notes that are NOT dispute references (region reorganisations,
 * expiry dates, ISO/HASC commentary) are carried verbatim on the rows of
 * features that have a marker, and dropped nowhere silently — the full
 * note-value census in the report makes every non-marked note reviewable.
 *
 * Every row carries a complete source record (dataset, version, neId, the
 * evidence fields); the acceptance audit accepts a literal source value
 * "none" (the workbook wording: "a source or the value none in every row")
 * — on the committed table no row needs it.
 *
 * The module never throws and never mutates its inputs. Determinism: no
 * clock, no entropy, no Map/Set ITERATION (LINT-DET-DATE/RAND/ORDER).
 */

/** Marker classes of the claims table. */
export type ClaimMarker = "iso-tilde" | "dispute-note";

/**
 * The dispute-note values of the pinned blob (complete census, reviewable
 * against the note-value census in the validation report).
 */
export const DISPUTE_NOTE_VALUES: readonly string[] = [
  "part of Nagorno-Karabakh",
  "partly in Nagorno-Karabakh",
  "partially in Nagorno-Karabakh",
  "Also administers Golan",
];

/** A raw admin-1 source feature, reduced to the fields this table needs. */
export interface ClaimSourceFeature {
  neId: number | null;
  name: string | null;
  admin: string | null;
  isoCode: string | null;
  note: string | null;
  /** NE sovereignty code (carried verbatim; never interpreted). */
  sovA3: string | null;
  /** NE administering code (carried verbatim; never interpreted). */
  adm0A3: string | null;
}

/** One row of the claims table: a source feature with >= 1 marker. */
export interface ClaimRow {
  neId: number | null;
  name: string | null;
  admin: string | null;
  isoCode: string | null;
  markers: ClaimMarker[];
  /** Verbatim note (when present), carried for review. */
  note: string | null;
  sovA3: string | null;
  adm0A3: string | null;
  /** Whether the feature is part of the committed province dataset. */
  inProvinceDataset: boolean;
  source: {
    dataset: string;
    version: string;
    neId: number | null;
    fields: string[];
  };
  confidence: "documented";
}

export interface ClaimDerivationOptions {
  /** Dataset identity for the per-row source records. */
  dataset?: string;
  version?: string;
  /** The neIds present in the committed province dataset (for the flag). */
  knownProvinceNeIds?: readonly number[];
}

export interface ClaimDerivationResult {
  ok: true;
  rows: ClaimRow[];
  /** Complete census of note values (value, count) for independent review. */
  noteCensus: { note: string; count: number }[];
  stats: {
    sourceFeatureCount: number;
    tildeCount: number;
    disputeNoteCount: number;
    bothCount: number;
    rowCount: number;
    rowsOutsideProvinceDataset: number;
  };
}

export interface ClaimDerivationError {
  code: "GEO-CLAIMS-NO-SOURCE" | "GEO-CLAIMS-BAD-MARKER";
  detail: string;
}

/**
 * Derive the claims table from the raw admin-1 features. Every feature with
 * at least one marker becomes exactly one row; rows are canonically ordered
 * by neId ascending.
 */
export function deriveClaimMarkers(
  features: readonly ClaimSourceFeature[],
  options: ClaimDerivationOptions = {},
): ClaimDerivationResult | { ok: false; error: ClaimDerivationError } {
  const dataset = options.dataset ?? "ne_10m_admin_1_states_provinces";
  const version = options.version ?? "5.1.2";
  const known = new Set(options.knownProvinceNeIds ?? []);

  const noteCensusMap = new Map<string, number>();
  const noteCensusKeys: string[] = [];
  const rows: ClaimRow[] = [];
  let tildeCount = 0;
  let disputeNoteCount = 0;
  let bothCount = 0;
  let rowsOutsideProvinceDataset = 0;

  for (const f of features) {
    const note = typeof f.note === "string" && f.note.length > 0 ? f.note : null;
    if (note !== null) {
      const prev = noteCensusMap.get(note);
      if (prev === undefined) noteCensusKeys.push(note);
      noteCensusMap.set(note, (prev ?? 0) + 1);
    }
    const iso = typeof f.isoCode === "string" ? f.isoCode : "";
    const isTilde = iso.endsWith("~");
    const isDisputeNote = note !== null && (DISPUTE_NOTE_VALUES as readonly string[]).includes(note);
    if (!isTilde && !isDisputeNote) continue;
    const markers: ClaimMarker[] = [];
    if (isTilde) markers.push("iso-tilde");
    if (isDisputeNote) markers.push("dispute-note");
    if (isTilde) tildeCount += 1;
    if (isDisputeNote) disputeNoteCount += 1;
    if (isTilde && isDisputeNote) bothCount += 1;
    const inSet = f.neId != null && known.has(f.neId);
    if (!inSet) rowsOutsideProvinceDataset += 1;
    const fields: string[] = [];
    if (isTilde) fields.push("iso_3166_2");
    if (isDisputeNote) fields.push("note");
    rows.push({
      neId: f.neId ?? null,
      name: f.name ?? null,
      admin: f.admin ?? null,
      isoCode: f.isoCode ?? null,
      markers,
      note,
      sovA3: f.sovA3 ?? null,
      adm0A3: f.adm0A3 ?? null,
      inProvinceDataset: inSet,
      source: { dataset, version, neId: f.neId ?? null, fields },
      confidence: "documented",
    });
  }

  rows.sort((a, b) => {
    const ai = a.neId ?? Number.MAX_SAFE_INTEGER;
    const bi = b.neId ?? Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return (a.name ?? "") < (b.name ?? "") ? -1 : (a.name ?? "") > (b.name ?? "") ? 1 : 0;
  });
  noteCensusKeys.sort();
  const noteCensus = noteCensusKeys.map((note) => ({ note, count: noteCensusMap.get(note)! }));
  noteCensus.sort((a, b) => (a.note < b.note ? -1 : a.note > b.note ? 1 : 0));

  return {
    ok: true,
    rows,
    noteCensus,
    stats: {
      sourceFeatureCount: features.length,
      tildeCount,
      disputeNoteCount,
      bothCount,
      rowCount: rows.length,
      rowsOutsideProvinceDataset,
    },
  };
}

export interface ClaimsTableReport {
  rowCount: number;
  /** Rows with neither a complete source record nor the literal "none". */
  withoutSourceOrNone: number;
  withoutConfidence: number;
  withoutMarkers: number;
  unknownMarkers: number;
  pass: boolean;
}

/**
 * Acceptance audit of the claims table: every row carries a complete source
 * record (dataset, version, neId, evidence fields) or the literal value
 * "none"; every row carries at least one known marker and a confidence tier.
 */
export function validateClaimsTable(rows: readonly ClaimRow[]): ClaimsTableReport {
  let withoutSourceOrNone = 0;
  let withoutConfidence = 0;
  let withoutMarkers = 0;
  let unknownMarkers = 0;
  const known: ClaimMarker[] = ["iso-tilde", "dispute-note"];
  for (const r of rows) {
    // the acceptance wording: "a source or the value none in every row"
    const literalNone = (r.source as unknown) === "none";
    const complete = r.source != null && typeof r.source === "object" &&
      typeof (r.source as { dataset?: unknown }).dataset === "string" && (r.source as { dataset?: unknown }).dataset !== "" &&
      typeof (r.source as { version?: unknown }).version === "string" && (r.source as { version?: unknown }).version !== "" &&
      Array.isArray((r.source as { fields?: unknown }).fields) && ((r.source as { fields?: string[] }).fields ?? []).length > 0;
    if (!complete && !literalNone) withoutSourceOrNone += 1;
    if (typeof r.confidence !== "string" || r.confidence.length === 0) withoutConfidence += 1;
    if (!Array.isArray(r.markers) || r.markers.length === 0) withoutMarkers += 1;
    for (const m of r.markers ?? []) if (!known.includes(m)) unknownMarkers += 1;
  }
  const pass = withoutSourceOrNone === 0 && withoutConfidence === 0 && withoutMarkers === 0 && unknownMarkers === 0;
  return { rowCount: rows.length, withoutSourceOrNone, withoutConfidence, withoutMarkers, unknownMarkers, pass };
}
