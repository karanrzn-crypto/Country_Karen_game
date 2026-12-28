/**
 * @tst-id TC-0425
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008027
 * @tst-wbs WBS-008027
 * @tst-owner GEO
 * @tst-status active
 *
 * The claims/status marker table (WBS-008027 acceptance):
 *
 * SYNTHETIC FIXTURES (the derivation + the audit):
 *  - tilde and dispute-note markers derive exactly the marked rows with the
 *    evidence fields cited per row;
 *  - non-dispute notes do NOT become rows (but appear in the census);
 *  - rows are canonically ordered by neId and carry the inProvinceDataset
 *    flag against the known-province set;
 *  - the audit accepts the literal source "none" (the workbook wording) and
 *    counts a row without source or none.
 *
 * DATASET LOCKS (the committed claims.json, manifest sha256-verified):
 *  - acceptance 2: 196 rows, every row a source or "none" (0 without);
 *  - marker census: 188 iso-tilde, 9 dispute-note, 1 both;
 *  - spot rows: Kosovo (30 districts, all tilde), the Nagorno-Karabakh
 *    districts (dispute-note, verbatim note), the Golan note row, Western
 *    Sahara / Somaliland / Northern Cyprus / Siachen Glacier / Spratly Is.;
 *  - 6 rows sit outside the committed province dataset (the unnamed
 *    claimed-area markers the wave-1 build excluded) and are flagged;
 *  - the note census of the pinned blob is present in the validation report
 *    with the four dispute-note values reviewable.
 */
import { describe, expect, it } from "vitest";
import {
  deriveClaimMarkers,
  DISPUTE_NOTE_VALUES,
  validateClaimsTable,
  type ClaimRow,
  type ClaimSourceFeature,
} from "../src/index.ts";
import { loadClaims, loadProvinces, loadReport } from "./geo-data-helper.ts";

function src(over: Partial<ClaimSourceFeature>): ClaimSourceFeature {
  return {
    neId: 1,
    name: "n",
    admin: "a",
    isoCode: null,
    note: null,
    sovA3: "SOV",
    adm0A3: "ADM",
    ...over,
  };
}

describe("TC-0425 claims markers — synthetic fixtures (WBS-008027)", () => {
  it("derives exactly the marked rows with per-row evidence fields", () => {
    const res = deriveClaimMarkers(
      [
        src({ neId: 10, name: "Plain", isoCode: "XX-01" }),
        src({ neId: 11, name: "Marked", isoCode: "XX-X01~" }),
        src({ neId: 12, name: "Noted", isoCode: "XX-02", note: "part of Nagorno-Karabakh" }),
        src({ neId: 13, name: "Both", isoCode: "XX-X02~", note: "Also administers Golan" }),
        src({ neId: 14, name: "Benign note", isoCode: "XX-03", note: "Was reorganized from 26 districts into 13 regions." }),
      ],
      { dataset: "ne_10m_admin_1_states_provinces", version: "5.1.2", knownProvinceNeIds: [11, 12] },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows.map((r) => r.neId)).toEqual([11, 12, 13]); // ordered by neId
    const marked = res.rows.find((r) => r.neId === 11)!;
    expect(marked.markers).toEqual(["iso-tilde"]);
    expect(marked.source.fields).toEqual(["iso_3166_2"]);
    expect(marked.inProvinceDataset).toBe(true);
    const noted = res.rows.find((r) => r.neId === 12)!;
    expect(noted.markers).toEqual(["dispute-note"]);
    expect(noted.source.fields).toEqual(["note"]);
    expect(noted.note).toBe("part of Nagorno-Karabakh");
    const both = res.rows.find((r) => r.neId === 13)!;
    expect(both.markers).toEqual(["iso-tilde", "dispute-note"]);
    expect(both.inProvinceDataset).toBe(false);
    expect(res.stats).toEqual({
      sourceFeatureCount: 5,
      tildeCount: 2,
      disputeNoteCount: 2,
      bothCount: 1,
      rowCount: 3,
      rowsOutsideProvinceDataset: 1,
    });
    // every source feature's note lands in the census — nothing silently dropped
    expect(res.noteCensus).toEqual(expect.arrayContaining([
      { note: "part of Nagorno-Karabakh", count: 1 },
      { note: "Was reorganized from 26 districts into 13 regions.", count: 1 },
      { note: "Also administers Golan", count: 1 },
    ]));
    expect(res.noteCensus).toHaveLength(3);
    expect(res.ok ? validateClaimsTable(res.rows).pass : false).toBe(true);
  });

  it("exposes the four dispute-note values as the reviewable constant", () => {
    expect(DISPUTE_NOTE_VALUES).toEqual([
      "part of Nagorno-Karabakh",
      "partly in Nagorno-Karabakh",
      "partially in Nagorno-Karabakh",
      "Also administers Golan",
    ]);
  });

  it("accepts the literal source 'none' and counts a row without source or none", () => {
    const goodRow = {
      neId: 1,
      name: "x",
      admin: "a",
      isoCode: "A-X01~",
      markers: ["iso-tilde"],
      note: null,
      sovA3: null,
      adm0A3: null,
      inProvinceDataset: true,
      source: { dataset: "d", version: "1", neId: 1, fields: ["iso_3166_2"] },
      confidence: "documented",
    } as ClaimRow;
    const noneRow = { ...goodRow, source: "none" } as unknown as ClaimRow;
    const badRow = { ...goodRow, source: { dataset: "", version: "1", neId: 1, fields: ["iso_3166_2"] } } as ClaimRow;
    expect(validateClaimsTable([goodRow, noneRow]).withoutSourceOrNone).toBe(0);
    expect(validateClaimsTable([goodRow, noneRow]).pass).toBe(true);
    expect(validateClaimsTable([badRow]).withoutSourceOrNone).toBe(1);
    expect(validateClaimsTable([badRow]).pass).toBe(false);
    // a row without markers or confidence also fails the audit
    const noMarker = { ...goodRow, markers: [] } as ClaimRow;
    const noConfidence = { ...goodRow, confidence: "" } as unknown as ClaimRow;
    expect(validateClaimsTable([noMarker]).withoutMarkers).toBe(1);
    expect(validateClaimsTable([noConfidence]).withoutConfidence).toBe(1);
  });
});

interface ClaimsReportShape {
  claims: {
    stats: {
      sourceFeatureCount: number;
      tildeCount: number;
      disputeNoteCount: number;
      bothCount: number;
      rowCount: number;
      rowsOutsideProvinceDataset: number;
    };
    audit: { rowCount: number; withoutSourceOrNone: number; pass: boolean };
    noteCensus: { note: string; count: number }[];
  };
  acceptance: { claimsRowCount: number; claimsWithoutSourceOrNone: number; pass: boolean };
}

describe("TC-0425 claims dataset locks (WBS-008027)", () => {
  it("acceptance 2: 196 rows, every row a source or none (0 without)", () => {
    const rows = loadClaims() as unknown as ClaimRow[];
    expect(rows).toHaveLength(196);
    const audit = validateClaimsTable(rows);
    expect(audit.withoutSourceOrNone).toBe(0);
    expect(audit.pass).toBe(true);
    for (const r of rows) {
      expect(r.source.dataset).toBe("ne_10m_admin_1_states_provinces");
      expect(r.source.version).toBe("5.1.2");
      expect(r.markers.length).toBeGreaterThan(0);
      expect(r.confidence).toBe("documented");
    }
  });

  it("marker census: 188 iso-tilde, 9 dispute-note, 1 both", () => {
    const report = loadReport("borders-validation") as ClaimsReportShape;
    expect(report.claims.stats).toEqual({
      sourceFeatureCount: 4596,
      tildeCount: 188,
      disputeNoteCount: 9,
      bothCount: 1,
      rowCount: 196,
      rowsOutsideProvinceDataset: 6,
    });
    const rows = loadClaims() as unknown as ClaimRow[];
    const tilde = rows.filter((r) => r.markers.includes("iso-tilde")).length;
    const dispute = rows.filter((r) => r.markers.includes("dispute-note")).length;
    const both = rows.filter((r) => r.markers.length === 2).length;
    expect(tilde).toBe(188);
    expect(dispute).toBe(9);
    expect(both).toBe(1);
    const outside = rows.filter((r) => !r.inProvinceDataset).length;
    expect(outside).toBe(6);
  });

  it("spot rows: Kosovo, Nagorno-Karabakh, Golan, and the disputed territories", () => {
    const rows = loadClaims() as unknown as ClaimRow[];
    const kosovo = rows.filter((r) => r.admin === "Kosovo");
    expect(kosovo.length).toBe(30);
    for (const r of kosovo) expect(r.markers).toContain("iso-tilde");
    const nagorno = rows.filter((r) => r.note !== null && r.note.includes("Nagorno-Karabakh"));
    expect(nagorno.length).toBe(8);
    for (const r of nagorno) {
      expect(r.markers).toContain("dispute-note");
      expect(r.admin).toBe("Azerbaijan");
    }
    const golan = rows.find((r) => r.note === "Also administers Golan");
    expect(golan).toBeDefined();
    expect(golan!.admin).toBe("Israel");
    for (const admin of ["Western Sahara", "Somaliland", "Northern Cyprus", "Siachen Glacier", "Spratly Is."]) {
      const row = rows.find((r) => r.admin === admin);
      expect(row).toBeDefined();
      expect(row!.markers).toContain("iso-tilde");
    }
    // West Bank (PS-WBK) and Gaza Strip (PS-GZZ) carry NO mechanical marker
    // in the source (their special status lives in the sov/adm0 code pair,
    // which is deliberately not a marker — see claims.ts) so they are
    // correctly absent from the table
    expect(rows.find((r) => r.admin === "West Bank")).toBeUndefined();
    expect(rows.find((r) => r.admin === "Gaza Strip")).toBeUndefined();
  });

  it("the note census of the pinned blob is present with the four dispute values", () => {
    const report = loadReport("borders-validation") as ClaimsReportShape;
    const census = report.claims.noteCensus;
    expect(census.length).toBeGreaterThan(20); // the full census, not a subset
    for (const value of DISPUTE_NOTE_VALUES) {
      expect(census).toContainEqual(expect.objectContaining({ note: value }));
    }
  });

  it("every claims row's neId that is in the province dataset really exists there", () => {
    const rows = loadClaims();
    const known = new Set(loadProvinces().map((f) => f.properties.neId));
    for (const r of rows) {
      if (r.inProvinceDataset) expect(known.has(r.neId as number)).toBe(true);
      else if (r.neId != null) expect(known.has(r.neId)).toBe(false);
    }
  });
});
