/**
 * packages/ui/tests/i18n-catalog.test.ts — TC-0455: the externalized string
 * catalogue with the English base and the key completeness check
 * (WBS-038062, UIX#I18n, AUTO-060).
 *
 * THE ACCEPTANCE: "Completeness check reports 0 missing English keys; a
 * seeded missing key fails the check in 20 of 20 trials."
 */
import { describe, expect, it } from "vitest";
import {
  CATALOG_KEY_PATTERN,
  CatalogRefusal,
  EN_CATALOG,
  EN_CATALOG_KEYS,
  checkCatalogCompleteness,
  isCatalogKey,
  loadCatalog,
  resolveString,
} from "../src/i18n/catalog.ts";
import { createSeededPrng, deriveSeed, logSeed } from "@farmandeh/test-utils";

const SUITE_SEED = deriveSeed(20260102, "TC-0455-i18n-catalog");
logSeed("TC-0455", SUITE_SEED);

describe("TC-0455 the string catalogue (WBS-038062)", () => {
  it("case 1 — the English base is complete: the check reports 0 missing English keys", () => {
    const loaded = loadCatalog(EN_CATALOG);
    const report = checkCatalogCompleteness(loaded);
    expect(report.missing).toHaveLength(0);
    expect(report.extra).toHaveLength(0);
    expect(report.ok).toBe(true);
  });

  it("case 2 — a seeded missing key fails the check in 20 of 20 trials", () => {
    for (let trial = 0; trial < 20; trial++) {
      const rng = createSeededPrng(deriveSeed(SUITE_SEED, `missing-${String(trial)}`));
      const keys = [...EN_CATALOG_KEYS];
      const removed = rng.pick(keys) as string;
      const candidate: Record<string, string> = { ...EN_CATALOG };
      delete candidate[removed];
      const report = checkCatalogCompleteness(loadCatalog(candidate));
      expect(report.ok).toBe(false);
      expect(report.missing).toEqual([removed]);
      expect(report.extra).toHaveLength(0);
    }
  });

  it("case 3 — extra keys beyond the base are reported for information, never fail the check", () => {
    const candidate = loadCatalog({ ...EN_CATALOG, "uix.shell.future.placeholder": "Future" });
    const report = checkCatalogCompleteness(candidate);
    expect(report.missing).toHaveLength(0);
    expect(report.ok).toBe(true);
    expect(report.extra).toEqual(["uix.shell.future.placeholder"]);
  });

  it("case 4 — the loader validates the key naming pattern (typed UIX-I18N-KEY refusals)", () => {
    const badKeys = [
      "uix", // too few segments
      "uix.shell", // 2 segments
      "uix.shell.map.label.extra.deep", // 5 segments
      "Uix.Shell.Map", // uppercase
      "uix.shell.map.", // trailing dot
      ".uix.shell.map", // leading dot
      "uix..map", // empty segment
      "uix.shell.map la-bel", // a space
      "uix.shell.9map", // segment must start with a letter
    ];
    for (const key of badKeys) {
      expect(() => loadCatalog({ ...EN_CATALOG, [key]: "x" })).toThrowError(
        expect.objectContaining({ code: "UIX-I18N-KEY" }),
      );
    }
  });

  it("case 5 — the loader refuses non-string and empty values (typed codes)", () => {
    expect(() => loadCatalog(null)).toThrowError(expect.objectContaining({ code: "UIX-I18N-SHAPE" }));
    expect(() => loadCatalog([EN_CATALOG] as unknown)).toThrowError(expect.objectContaining({ code: "UIX-I18N-SHAPE" }));
    expect(() => loadCatalog({ ...EN_CATALOG, "uix.shell.map.label": 7 })).toThrowError(
      expect.objectContaining({ code: "UIX-I18N-SHAPE" }),
    );
    expect(() => loadCatalog({ ...EN_CATALOG, "uix.shell.map.label": "" })).toThrowError(
      expect.objectContaining({ code: "UIX-I18N-EMPTY" }),
    );
  });

  it("case 6 — loading is atomic: one bad key refuses the whole catalogue", () => {
    let refused = false;
    try {
      loadCatalog({ ...EN_CATALOG, "bad key": "x" });
    } catch (error) {
      refused = true;
      expect(error).toBeInstanceOf(CatalogRefusal);
    }
    expect(refused).toBe(true);
  });

  it("case 7 — the loaded catalogue is frozen and canonically ordered", () => {
    const loaded = loadCatalog(EN_CATALOG);
    expect(Object.isFrozen(loaded)).toBe(true);
    expect(Object.keys(loaded)).toEqual([...EN_CATALOG_KEYS]);
    expect(() => {
      (loaded as Record<string, string>)["uix.shell.map.label"] = "mutated";
    }).toThrow();
  });

  it("case 8 — resolveString answers a hit and refuses a miss by code", () => {
    const loaded = loadCatalog(EN_CATALOG);
    expect(resolveString(loaded, "uix.shell.map.label")).toBe(EN_CATALOG["uix.shell.map.label"]);
    expect(() => resolveString(loaded, "uix.shell.absent.key")).toThrowError(
      expect.objectContaining({ code: "UIX-I18N-KEY" }),
    );
  });

  it("case 9 — the key pattern helper agrees with the loader", () => {
    expect(isCatalogKey("uix.shell.search")).toBe(true);
    expect(isCatalogKey("uix.shell.dock-left.collapsed")).toBe(true);
    expect(isCatalogKey("geo.province-panel.name.exact")).toBe(true);
    expect(isCatalogKey("uix.shell")).toBe(false);
    expect(CATALOG_KEY_PATTERN.test("eco.market-panel.price.estimate")).toBe(true);
  });

  it("case 10 — the English base carries the shell surface (the wave-19 shell keys all present)", () => {
    const shellKeys = [
      "uix.shell.search",
      "uix.shell.search.placeholder",
      "uix.shell.screen-menu",
      "uix.shell.notifications",
      "uix.shell.player-country",
      "uix.shell.dock-left.title",
      "uix.shell.dock-left.collapse",
      "uix.shell.dock-left.expand",
      "uix.shell.dock-left.collapsed",
      "uix.shell.dock-right.title",
      "uix.shell.dock-right.collapse",
      "uix.shell.dock-right.expand",
      "uix.shell.dock-right.collapsed",
      "uix.shell.map.label",
      "uix.shell.time-bar.date",
      "uix.shell.time-bar.pause",
      "uix.shell.time-bar.speed",
      "uix.shell.time-bar.active-events",
      "uix.shell.time-bar.upcoming-events",
      "uix.shell.stale-data",
    ];
    for (const key of shellKeys) {
      expect(typeof EN_CATALOG[key]).toBe("string");
      expect((EN_CATALOG[key] as string).length).toBeGreaterThan(0);
    }
    expect(EN_CATALOG_KEYS.length).toBeGreaterThanOrEqual(shellKeys.length);
  });
});
