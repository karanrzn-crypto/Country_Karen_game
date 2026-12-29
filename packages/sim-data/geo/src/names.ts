/**
 * names.ts — the disputed-name alias table (WBS-008028, P05 wave 8).
 *
 * WHAT THIS TABLE IS. A row-per-disputed-feature registry of the pinned
 * Natural Earth admin-1 blob: for every feature carrying the
 * dispute-note marker (the source's own dispute signal — a `note` value
 * referencing administration by/for ANOTHER geopolitical unit, the
 * complete four-value census re-locked from claims.ts), the table
 * records the map source's STANDARD name, every VISIBLE ALIAS the source
 * itself carries (each with its evidence field — never hand-typed, D4),
 * the disputed flag, the hatch display flag and the verbatim note.
 *
 * THE POLICY BOUNDARY (the acceptance's "open status of the policy
 * question is recorded"): the final naming policy for contested areas is
 * open question OQ-004 of the roadmap workbook; the interim rule is
 * AUTO-045 (standard international name + hatch pattern + note + the
 * claims layer). This module records DATA ROWS under that interim rule
 * and decides nothing about final wording — the table object carries a
 * policy block that states this explicitly.
 *
 * WHAT THIS TABLE IS NOT. It does not include the 188 iso-tilde
 * features: "~" is Natural Earth's unassigned-ISO marker (Kosovo
 * districts, territory codes of sovereign states, ...), which the
 * wave-5 claims table already documents as NOT a dispute statement —
 * interpreting it as one would be the exact editorialising that table
 * refused. Row scope = the dispute-note marker class, mechanically
 * complete (9 rows on the pinned blob). It also carries no translations
 * beyond the source's own localized name fields and invents no names,
 * no transliterations and no pronunciations.
 *
 * Every row carries a complete source record (dataset, version, neId,
 * the evidence fields). The module never throws and never mutates its
 * inputs. Determinism: no clock, no entropy, no Map/Set iteration
 * (LINT-DET-DATE/RAND/ORDER).
 */
import { DISPUTE_NOTE_VALUES } from "./claims.ts";

/** One alias slot: a typed reader over the source feature + its NE field name. */
interface AliasSlot {
  read: (f: DisputedNameSourceFeature) => string | null;
  field: string;
}

/** The alias evidence slots, in the fixed emission order. */
const ALIAS_SLOTS: readonly AliasSlot[] = [
  { read: (f) => f.nameAlt, field: "name_alt" },
  { read: (f) => f.nameEn, field: "name_en" },
  { read: (f) => f.gnName, field: "gn_name" },
  { read: (f) => f.gnsName, field: "gns_name" },
  { read: (f) => f.woeName, field: "woe_name" },
  { read: (f) => f.nameFa, field: "name_fa" },
];

/** The standard-name + note evidence fields every row cites. */
const BASE_FIELDS: readonly string[] = ["name", "note"];

/** A raw admin-1 source feature, reduced to the fields this table needs. */
export interface DisputedNameSourceFeature {
  neId: number | null;
  /** NE `name` — the map source's standard name. */
  name: string | null;
  /** NE `name_alt`. */
  nameAlt: string | null;
  /** NE `name_en`. */
  nameEn: string | null;
  /** NE `gn_name` (GeoNames name). */
  gnName: string | null;
  /** NE `gns_name` (GN selected name). */
  gnsName: string | null;
  /** NE `woe_name`. */
  woeName: string | null;
  /** NE `name_fa` (the source's own Persian name field, carried verbatim). */
  nameFa: string | null;
  /** NE `note` — verbatim; the dispute signal itself. */
  note: string | null;
  admin: string | null;
  isoCode: string | null;
}

/** One sourced alias: a name value plus the NE field it came from. */
export interface NameAlias {
  name: string;
  sourceField: string;
}

/** One row of the disputed-names table. */
export interface DisputedNameRow {
  neId: number | null;
  /** The map source's standard name (exactly one per row). */
  standardName: string;
  /** >= 1 sourced alias (acceptance floor; the audit enforces it). */
  aliases: NameAlias[];
  /** Always true on this table's rows (the disputed flag). */
  disputed: true;
  /** Display hint per the interim AUTO-045 rule (hatch the feature). */
  hatch: true;
  /** Verbatim source note (never empty on a dispute-note row). */
  note: string;
  /** The claims-table marker class that put this feature in scope. */
  markerClass: "dispute-note";
  admin: string | null;
  isoCode: string | null;
  source: {
    dataset: string;
    version: string;
    neId: number | null;
    fields: string[];
  };
  confidence: "documented";
}

/** The table object committed as data/geo/names-disputed.json. */
export interface DisputedNamesTable {
  type: "farmandeh/geo-names-disputed@1";
  policy: {
    interim: string;
    finalPolicyOpen: {
      question: string;
      status: string;
      decidedHere: false;
    };
    nameFieldRule: string;
    hatchRule: string;
  };
  rows: DisputedNameRow[];
}

export interface DisputedNamesOptions {
  dataset?: string;
  version?: string;
}

export interface DisputedNamesResult {
  ok: true;
  table: DisputedNamesTable;
  stats: {
    sourceFeatureCount: number;
    disputeNoteFeatureCount: number;
    rowsWithStandardName: number;
    rowsWithoutAlias: number;
    rowsWithoutNote: number;
    aliasFieldCensus: { field: string; count: number }[];
  };
}

export interface DisputedNamesError {
  code: "GEO-NAMES-NO-STANDARD-NAME";
  detail: string;
}

/** The NE field name of each alias slot (evidence fields, fixed order). */
const ALIAS_FIELD_NAMES: readonly string[] = ALIAS_SLOTS.map((s) => s.field);

/**
 * Derive the disputed-names table from the raw admin-1 features. Every
 * feature whose note is one of the dispute-note values becomes exactly
 * one row; rows are canonically ordered by neId ascending. A
 * dispute-note feature with no standard name aborts with
 * GEO-NAMES-NO-STANDARD-NAME (a silent drop would fake completeness).
 */
export function deriveDisputedNames(
  features: readonly DisputedNameSourceFeature[],
  options: DisputedNamesOptions = {},
): DisputedNamesResult | { ok: false; error: DisputedNamesError } {
  const dataset = options.dataset ?? "ne_10m_admin_1_states_provinces";
  const version = options.version ?? "5.1.2";
  const disputeValues = DISPUTE_NOTE_VALUES as readonly string[];

  const aliasCounts: Record<string, number> = {};
  for (const s of ALIAS_SLOTS) aliasCounts[s.field] = 0;
  const rows: DisputedNameRow[] = [];
  let disputeNoteFeatureCount = 0;
  let rowsWithStandardName = 0;
  let rowsWithoutAlias = 0;
  let rowsWithoutNote = 0;

  for (const f of features) {
    const note = typeof f.note === "string" && f.note.length > 0 ? f.note : null;
    if (note === null || !disputeValues.includes(note)) continue;
    disputeNoteFeatureCount += 1;
    if (typeof f.name !== "string" || f.name.length === 0) {
      return {
        ok: false,
        error: {
          code: "GEO-NAMES-NO-STANDARD-NAME",
          detail: `dispute-note feature neId=${f.neId ?? "null"} has no standard name — the row set would be incomplete`,
        },
      };
    }
    if (note.length === 0) rowsWithoutNote += 1; // unreachable for a dispute-note row; kept so the audit total is honest
    rowsWithStandardName += 1;

    const aliases: NameAlias[] = [];
    for (const slot of ALIAS_SLOTS) {
      const value = slot.read(f);
      if (typeof value === "string" && value.length > 0 && value !== f.name) {
        aliases.push({ name: value, sourceField: slot.field });
        aliasCounts[slot.field] = (aliasCounts[slot.field] ?? 0) + 1;
      }
    }
    if (aliases.length === 0) rowsWithoutAlias += 1;

    const fields = [...BASE_FIELDS];
    for (const a of aliases) if (!fields.includes(a.sourceField)) fields.push(a.sourceField);

    rows.push({
      neId: f.neId ?? null,
      standardName: f.name,
      aliases,
      disputed: true,
      hatch: true,
      note,
      markerClass: "dispute-note",
      admin: f.admin ?? null,
      isoCode: f.isoCode ?? null,
      source: { dataset, version, neId: f.neId ?? null, fields },
      confidence: "documented",
    });
  }

  rows.sort((a, b) => {
    const ai = a.neId ?? Number.MAX_SAFE_INTEGER;
    const bi = b.neId ?? Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return a.standardName < b.standardName ? -1 : a.standardName > b.standardName ? 1 : 0;
  });

  const aliasFieldCensus = ALIAS_FIELD_NAMES.map((field) => ({ field, count: aliasCounts[field] ?? 0 }));

  const table: DisputedNamesTable = {
    type: "farmandeh/geo-names-disputed@1",
    policy: {
      interim: "AUTO-045 — standard international name + hatch pattern + note + the claims layer (interim)",
      finalPolicyOpen: {
        question: "OQ-004",
        status: "open — the final naming policy for contested areas is not decided; this table records source data rows only and decides no policy wording",
        decidedHere: false,
      },
      nameFieldRule: "standardName is the map source's own standard name (NE name); aliases are recorded verbatim from the fixed NE field set [name_alt, name_en, gn_name, gns_name, woe_name, name_fa], each with its evidence field — never hand-typed (D4 computed/sourced, never eyeballed)",
      hatchRule: "every row carries hatch=true — the AUTO-045 display hint implemented by the ART hatch patterns (WBS-009039); the flag is data, the pattern is ART's",
    },
    rows,
  };

  return {
    ok: true,
    table,
    stats: {
      sourceFeatureCount: features.length,
      disputeNoteFeatureCount,
      rowsWithStandardName,
      rowsWithoutAlias,
      rowsWithoutNote,
      aliasFieldCensus,
    },
  };
}

export interface NamesTableReport {
  rowCount: number;
  rowsWithExactlyOneStandardName: number;
  rowsWithoutAlias: number;
  rowsWithoutNote: number;
  rowsWithoutDisputedFlag: number;
  rowsWithoutHatchFlag: number;
  rowsWithoutSourceRecord: number;
  policyOpenRecorded: boolean;
  policyDecidedHere: boolean;
  pass: boolean;
}

/**
 * The WBS-008028 acceptance audit of the committed table: a row per
 * disputed feature with exactly 1 standard name, >= 1 alias and a note
 * (0 rows without a note), the disputed + hatch flags, a complete source
 * record on every row, and the OQ-004 open status recorded without
 * deciding it here.
 */
export function validateNamesTable(table: unknown): NamesTableReport {
  const t = table as DisputedNamesTable;
  const rows = Array.isArray(t?.rows) ? t.rows : [];
  let rowsWithExactlyOneStandardName = 0;
  let rowsWithoutAlias = 0;
  let rowsWithoutNote = 0;
  let rowsWithoutDisputedFlag = 0;
  let rowsWithoutHatchFlag = 0;
  let rowsWithoutSourceRecord = 0;
  for (const r of rows) {
    if (typeof r.standardName === "string" && r.standardName.length > 0) rowsWithExactlyOneStandardName += 1;
    if (!Array.isArray(r.aliases) || r.aliases.length === 0) rowsWithoutAlias += 1;
    else {
      for (const a of r.aliases) {
        if (a == null || typeof a.name !== "string" || a.name.length === 0 ||
          typeof a.sourceField !== "string" || a.sourceField.length === 0) { rowsWithoutAlias += 1; break; }
      }
    }
    if (typeof r.note !== "string" || r.note.length === 0) rowsWithoutNote += 1;
    if (r.disputed !== true) rowsWithoutDisputedFlag += 1;
    if (r.hatch !== true) rowsWithoutHatchFlag += 1;
    const complete = r.source != null && typeof r.source === "object" &&
      typeof (r.source as { dataset?: unknown }).dataset === "string" && (r.source as { dataset?: unknown }).dataset !== "" &&
      typeof (r.source as { version?: unknown }).version === "string" && (r.source as { version?: unknown }).version !== "" &&
      Array.isArray((r.source as { fields?: unknown }).fields) && ((r.source as { fields?: string[] }).fields ?? []).length > 0;
    if (!complete) rowsWithoutSourceRecord += 1;
  }
  const policyOpenRecorded =
    t?.policy?.finalPolicyOpen?.question === "OQ-004" &&
    typeof t?.policy?.finalPolicyOpen?.status === "string" && t.policy.finalPolicyOpen.status.length > 0;
  // runtime guard over the committed JSON (the interface types it false; a
  // wrongly-true value in the data must fail the audit, not the type)
  const decidedHere = (t?.policy?.finalPolicyOpen as { decidedHere?: unknown } | undefined)?.decidedHere;
  const policyDecidedHere = decidedHere === true;
  const pass =
    rows.length > 0 &&
    rowsWithExactlyOneStandardName === rows.length &&
    rowsWithoutAlias === 0 &&
    rowsWithoutNote === 0 &&
    rowsWithoutDisputedFlag === 0 &&
    rowsWithoutHatchFlag === 0 &&
    rowsWithoutSourceRecord === 0 &&
    policyOpenRecorded &&
    !policyDecidedHere;
  return {
    rowCount: rows.length,
    rowsWithExactlyOneStandardName,
    rowsWithoutAlias,
    rowsWithoutNote,
    rowsWithoutDisputedFlag,
    rowsWithoutHatchFlag,
    rowsWithoutSourceRecord,
    policyOpenRecorded,
    policyDecidedHere,
    pass,
  };
}
