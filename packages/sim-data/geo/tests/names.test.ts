/**
 * @tst-id TC-0437
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008028
 * @tst-wbs WBS-008028
 * @tst-owner GEO
 * @tst-status active
 *
 * The disputed-name alias table (WBS-008028 acceptance re-lock):
 *
 * SYNTHETIC FIXTURES (the derivation + the audit):
 *  - only dispute-note features become rows (tilde and benign notes do
 *    not — the wave-5 marker-class boundary, mechanically re-locked);
 *  - aliases are sourced (each with its NE field), deduped against the
 *    standard name and canonically ordered; rows ordered by neId;
 *  - a dispute-note feature without a standard name REFUSES with
 *    GEO-NAMES-NO-STANDARD-NAME (a silent drop would fake completeness);
 *  - the policy block records OQ-004 as open with decidedHere=false;
 *  - validateNamesTable rejects the seeded mutations (row without
 *    alias, without note, without disputed/hatch flags, alias without
 *    evidence field, source record missing, policy decided here).
 *
 * DATASET LOCKS (the committed names-disputed.json, manifest-verified):
 *  - 9 rows = the complete dispute-note census of the pinned blob;
 *  - every row: exactly 1 standard name, >= 1 alias, a note, flags, a
 *    complete source record; 0 rows without a note;
 *  - cross-file lock: every neId is a dispute-note row of claims.json;
 *  - spot rows: Stepanakert (aliases incl. the verbatim name_fa
 *    استپاناکرت and woe_name Xankandi) and the Golan note row.
 */
import { describe, expect, it } from "vitest";
import {
  deriveDisputedNames,
  validateNamesTable,
  type DisputedNameSourceFeature,
  type DisputedNamesTable,
} from "../src/index.ts";
import { loadClaims, loadNamesDisputed } from "./geo-data-helper.ts";

function src(over: Partial<DisputedNameSourceFeature>): DisputedNameSourceFeature {
  return {
    neId: 1,
    name: "Standard",
    nameAlt: null,
    nameEn: null,
    gnName: null,
    gnsName: null,
    woeName: null,
    nameFa: null,
    note: null,
    admin: "a",
    isoCode: "XX-01",
    ...over,
  };
}

describe("TC-0437 disputed names — synthetic fixtures (WBS-008028)", () => {
  it("derives exactly the dispute-note rows with sourced, deduped aliases", () => {
    const res = deriveDisputedNames([
      src({ neId: 30, name: "Plain", note: "Was reorganized from 26 districts into 13 regions." }),
      src({ neId: 10, name: "One", note: "part of Nagorno-Karabakh", nameAlt: "Alt", nameFa: "یکی" }),
      src({ neId: 20, name: "Two", note: "Also administers Golan", nameEn: "Two", woeName: "Second", gnName: "Second District" }),
      src({ neId: 15, name: "Three", note: "partly in Nagorno-Karabakh", nameAlt: null, gnName: "Rayon" }),
      src({ neId: 40, name: "Tilde", isoCode: "XX-X01~" }), // tilde alone: NOT a name row
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.disputeNoteFeatureCount).toBe(3);
    expect(res.table.rows.map((r) => r.neId)).toEqual([10, 15, 20]); // canonical neId order
    const one = res.table.rows.find((r) => r.neId === 10)!;
    expect(one.standardName).toBe("One");
    expect(one.aliases).toEqual([
      { name: "Alt", sourceField: "name_alt" },
      { name: "یکی", sourceField: "name_fa" },
    ]);
    expect(one.disputed).toBe(true);
    expect(one.hatch).toBe(true);
    expect(one.markerClass).toBe("dispute-note");
    expect(one.note).toBe("part of Nagorno-Karabakh");
    const two = res.table.rows.find((r) => r.neId === 20)!;
    // name_en equal to the standard name is deduped away; the remaining
    // aliases follow the fixed slot order (gn_name before woe_name)
    expect(two.aliases).toEqual([
      { name: "Second District", sourceField: "gn_name" },
      { name: "Second", sourceField: "woe_name" },
    ]);
    expect(two.source.fields).toContain("name");
    expect(two.source.fields).toContain("note");
    expect(two.source.fields).toContain("woe_name");
    expect(res.stats.rowsWithoutAlias).toBe(0);
    expect(res.stats.aliasFieldCensus.find((c) => c.field === "name_alt")?.count).toBe(1);
  });

  it("refuses a dispute-note feature with no standard name instead of dropping it", () => {
    const res = deriveDisputedNames([src({ neId: 7, name: null, note: "part of Nagorno-Karabakh" })]);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe("GEO-NAMES-NO-STANDARD-NAME");
    expect(res.error.detail).toContain("7");
  });

  it("records the open policy question without deciding it", () => {
    const res = deriveDisputedNames([src({ neId: 1, note: "part of Nagorno-Karabakh", nameAlt: "A" })]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.table.policy.finalPolicyOpen.question).toBe("OQ-004");
    expect(res.table.policy.finalPolicyOpen.decidedHere).toBe(false);
    expect(res.table.policy.finalPolicyOpen.status.length).toBeGreaterThan(10);
    expect(res.table.type).toBe("farmandeh/geo-names-disputed@1");
  });

  it("validateNamesTable rejects the seeded mutations", () => {
    const base = (): DisputedNamesTable => ({
      type: "farmandeh/geo-names-disputed@1",
      policy: {
        interim: "AUTO-045",
        finalPolicyOpen: { question: "OQ-004", status: "open", decidedHere: false },
        nameFieldRule: "r",
        hatchRule: "h",
      },
      rows: [{
        neId: 1,
        standardName: "S",
        aliases: [{ name: "A", sourceField: "name_alt" }],
        disputed: true,
        hatch: true,
        note: "part of Nagorno-Karabakh",
        markerClass: "dispute-note",
        admin: null,
        isoCode: null,
        source: { dataset: "d", version: "v", neId: 1, fields: ["name", "note"] },
        confidence: "documented",
      }],
    });
    expect(validateNamesTable(base()).pass).toBe(true);
    const noAlias = base();
    noAlias.rows[0]!.aliases = [];
    expect(validateNamesTable(noAlias).rowsWithoutAlias).toBe(1);
    const noNote = base();
    noNote.rows[0]!.note = "";
    expect(validateNamesTable(noNote).rowsWithoutNote).toBe(1);
    const noDisputed = base();
    noDisputed.rows[0]!.disputed = false as true;
    expect(validateNamesTable(noDisputed).rowsWithoutDisputedFlag).toBe(1);
    const noHatch = base();
    noHatch.rows[0]!.hatch = false as true;
    expect(validateNamesTable(noHatch).rowsWithoutHatchFlag).toBe(1);
    const noEvidence = base();
    noEvidence.rows[0]!.aliases = [{ name: "A", sourceField: "" }];
    expect(validateNamesTable(noEvidence).rowsWithoutAlias).toBe(1);
    const noSource = base();
    noSource.rows[0]!.source = { dataset: "", version: "v", neId: 1, fields: ["name"] };
    expect(validateNamesTable(noSource).rowsWithoutSourceRecord).toBe(1);
    const decided = base();
    (decided.policy.finalPolicyOpen as { decidedHere: unknown }).decidedHere = true;
    expect(validateNamesTable(decided).policyDecidedHere).toBe(true);
    expect(validateNamesTable(decided).pass).toBe(false);
  });
});

describe("TC-0437 dataset locks — the committed names-disputed.json", () => {
  it("9 rows, the complete dispute-note census, every acceptance field present", () => {
    const table = loadNamesDisputed() as DisputedNamesTable;
    const audit = validateNamesTable(table);
    expect(audit.pass).toBe(true);
    expect(audit.rowCount).toBe(9);
    expect(audit.rowsWithoutNote).toBe(0);
    expect(audit.rowsWithoutAlias).toBe(0);
    for (const r of table.rows) {
      expect(r.standardName.length).toBeGreaterThan(0);
      expect(r.aliases.length).toBeGreaterThanOrEqual(1);
      expect(r.note.length).toBeGreaterThan(0);
      expect(r.disputed).toBe(true);
      expect(r.hatch).toBe(true);
    }
  });

  it("cross-file lock: every row is a dispute-note row of the committed claims table", () => {
    const table = loadNamesDisputed() as DisputedNamesTable;
    const disputeNeIds = new Set(
      loadClaims().filter((c) => c.markers.includes("dispute-note")).map((c) => c.neId),
    );
    expect(disputeNeIds.size).toBe(9);
    for (const r of table.rows) {
      expect(disputeNeIds.has(r.neId)).toBe(true);
    }
  });

  it("spot rows: Stepanakert and the Golan note row carry the verbatim source aliases", () => {
    const table = loadNamesDisputed() as DisputedNamesTable;
    const stepanakert = table.rows.find((r) => r.neId === 1159315903);
    expect(stepanakert).toBeDefined();
    expect(stepanakert?.standardName).toBe("Stepanakert");
    expect(stepanakert?.note).toBe("part of Nagorno-Karabakh");
    const aliasFields = new Map(stepanakert?.aliases.map((a) => [a.sourceField, a.name]));
    expect(aliasFields.get("name_alt")).toBe("Khojali");
    expect(aliasFields.get("woe_name")).toBe("Xankandi");
    expect(aliasFields.get("name_fa")).toBe("استپاناکرت");
    const golan = table.rows.find((r) => r.neId === 1159314191);
    expect(golan).toBeDefined();
    expect(golan?.standardName).toBe("HaZafon");
    expect(golan?.note).toBe("Also administers Golan");
    expect(golan?.aliases.length).toBeGreaterThanOrEqual(1);
  });
});
