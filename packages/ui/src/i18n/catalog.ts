/**
 * packages/ui/src/i18n/catalog.ts — the externalized string catalogue with
 * the English base and the key completeness check (WBS-038062, UIX#I18n,
 * AUTO-060: "English is the mandatory base language and 100% of interface
 * strings are externalized — no hardcoded string in any component").
 *
 * THE MODEL (UIX#I18n):
 *   - keys follow the `<domain>.<screen>.<element>.<state>` naming pattern
 *     (proposed) — 3 or 4 dot-separated lowercase segments; the optional
 *     4th segment is a state variant (`uix.shell.dock-left.collapsed`);
 *   - the English base catalogue (EN_CATALOG below) is the MANDATORY
 *     reference: a locale catalogue is complete when every English base
 *     key is present (the completeness check); translated content is
 *     added by the later locale tasks (Persian/RTL is WBS-038063);
 *   - locale-dependent NUMBER/DATE/CURRENCY formatting belongs to the
 *     formatter module (packages/ui/src/format), not to the catalogue.
 *
 * WHAT THIS MODULE OWNS: the loader (structural validation of a candidate
 * catalogue — key naming, non-empty string values), the completeness
 * check against the English base (missing keys fail; extra keys are
 * reported for information — forward-compatible additions), and the
 * frozen English base itself with the strings the shell renders
 * (WBS-038039 consumes exactly these keys; screen content and domain
 * panels add their own keys with their owning waves).
 *
 * FAILURE DISCIPLINE (CS-09): every rejection is a typed CatalogRefusal
 * (UIX-I18N-*) and loading is ATOMIC — a catalogue with one bad key loads
 * as nothing (all-or-nothing), never partially.
 *
 * DETERMINISM: key walks run over the SORTED key array (the canonical
 * ascending order); the loaded catalogue is frozen shallow (values are
 * strings — immutable by construction).
 */

/** The typed refusal (CS-09) — every rejection carries a stable code. */
export type CatalogRefusalCode =
  | "UIX-I18N-SHAPE" // not a plain object / not a string value
  | "UIX-I18N-KEY" // key violates the naming pattern
  | "UIX-I18N-EMPTY"; // empty string value

export class CatalogRefusal extends Error {
  readonly code: CatalogRefusalCode;
  constructor(code: CatalogRefusalCode, message: string) {
    super(message);
    this.name = "CatalogRefusal";
    this.code = code;
  }
}

// ------------------------------------------------------------- key pattern

/**
 * The catalogue key naming pattern (proposed, UIX#I18n):
 * `<domain>.<screen>.<element>` with the optional 4th state segment —
 * lowercase segments, letters/digits/hyphens, each 1..32 characters.
 */
export const CATALOG_KEY_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){2,3}$/;

/** Is this a well-formed catalogue key? */
export function isCatalogKey(key: string): boolean {
  return typeof key === "string" && CATALOG_KEY_PATTERN.test(key);
}

// -------------------------------------------------------- the English base

/**
 * The frozen English base catalogue — the mandatory reference every locale
 * must cover completely. The keys below are the shell's strings
 * (WBS-038039); owning waves append their own screens' keys here.
 */
export const EN_CATALOG: Readonly<Record<string, string>> = Object.freeze({
  // top bar (region 2)
  "uix.shell.search": "Search",
  "uix.shell.search.placeholder": "Search countries, markets, events…",
  "uix.shell.screen-menu": "Screens",
  "uix.shell.notifications": "Notifications",
  "uix.shell.player-country": "Player country",
  // left dock (region 4) — the screen-group navigation
  "uix.shell.dock-left.title": "Screens",
  "uix.shell.dock-left.collapse": "Collapse the screens dock",
  "uix.shell.dock-left.expand": "Expand the screens dock",
  "uix.shell.dock-left.collapsed": "Screens dock collapsed",
  // right dock (region 5) — the contextual panels of the current selection
  "uix.shell.dock-right.title": "Panels",
  "uix.shell.dock-right.collapse": "Collapse the panels dock",
  "uix.shell.dock-right.expand": "Expand the panels dock",
  "uix.shell.dock-right.collapsed": "Panels dock collapsed",
  // map region (region 1) — the canvas slot placeholder label
  "uix.shell.map.label": "Map",
  // time bar (region 3)
  "uix.shell.time-bar.date": "Date",
  "uix.shell.time-bar.pause": "Pause",
  "uix.shell.time-bar.speed": "Speed",
  "uix.shell.time-bar.active-events": "Active events",
  "uix.shell.time-bar.upcoming-events": "Upcoming events",
  // the stale-data banner (UIX#Data-flow resync rule) + the two reason
  // variants (WBS-038045 — the 4th segment is the state variant)
  "uix.shell.stale-data": "Stale data — resynchronising…",
  "uix.shell.stale-data.seq-gap": "Stale data — a message was lost; resynchronising…",
  "uix.shell.stale-data.worker-restart": "Stale data — the simulation restarted; resynchronising…",
});

/** The English base keys in the canonical ascending order. */
export const EN_CATALOG_KEYS: readonly string[] = Object.freeze(Object.keys(EN_CATALOG).sort());

// ------------------------------------------------------------- the loader

/**
 * Load (validate) a candidate catalogue: every key must match the naming
 * pattern and every value must be a non-empty string. Loading is ATOMIC —
 * one bad key refuses the whole catalogue (all-or-nothing). The returned
 * record is a frozen shallow copy in the canonical key order.
 */
export function loadCatalog(catalog: unknown): Readonly<Record<string, string>> {
  if (typeof catalog !== "object" || catalog === null || Array.isArray(catalog)) {
    throw new CatalogRefusal("UIX-I18N-SHAPE", "a catalogue must be a plain object of key → string");
  }
  const entries = Object.entries(catalog as Record<string, unknown>);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry === undefined) continue;
    const key = entry[0];
    const value = entry[1];
    if (!isCatalogKey(key)) {
      throw new CatalogRefusal(
        "UIX-I18N-KEY",
        `"${key}" violates the <domain>.<screen>.<element>[.<state>] naming pattern`,
      );
    }
    if (typeof value !== "string") {
      throw new CatalogRefusal("UIX-I18N-SHAPE", `the value of "${key}" must be a string`);
    }
    if (value.length === 0) {
      throw new CatalogRefusal("UIX-I18N-EMPTY", `the value of "${key}" must not be empty`);
    }
  }
  const loaded: Record<string, string> = {};
  for (const key of Object.keys(catalog as Record<string, unknown>).sort()) {
    loaded[key] = (catalog as Record<string, string>)[key] as string;
  }
  return Object.freeze(loaded);
}

// --------------------------------------------------- the completeness check

/** The completeness report of a candidate catalogue against the base. */
export interface CatalogCompleteness {
  /** Base keys the candidate is MISSING (the acceptance: this must be empty). */
  readonly missing: readonly string[];
  /** Candidate keys beyond the base (informational — forward-compatible additions). */
  readonly extra: readonly string[];
  /** True when nothing is missing. */
  readonly ok: boolean;
}

/**
 * Check a candidate catalogue against the English base: every base key
 * must be present. The candidate should be loaded first (loadCatalog) —
 * this check compares KEY SETS only, in the canonical ascending order.
 * The English base checked against itself reports 0 missing (the base is
 * complete by construction — the acceptance row).
 */
export function checkCatalogCompleteness(
  candidate: Readonly<Record<string, string>>,
  base: Readonly<Record<string, string>> = EN_CATALOG,
): CatalogCompleteness {
  const baseKeys = Object.keys(base).sort();
  const candidateKeys = Object.keys(candidate).sort();
  const candidateSet = new Set(candidateKeys);
  const baseSet = new Set(baseKeys);
  const missing: string[] = [];
  for (let i = 0; i < baseKeys.length; i++) {
    const key = baseKeys[i] as string;
    if (!candidateSet.has(key)) missing.push(key);
  }
  const extra: string[] = [];
  for (let i = 0; i < candidateKeys.length; i++) {
    const key = candidateKeys[i] as string;
    if (!baseSet.has(key)) extra.push(key);
  }
  return { missing, extra, ok: missing.length === 0 };
}

/** Resolve one key from a loaded catalogue; a miss is a typed refusal. */
export function resolveString(catalog: Readonly<Record<string, string>>, key: string): string {
  const value = catalog[key];
  if (typeof value !== "string") {
    throw new CatalogRefusal("UIX-I18N-KEY", `"${String(key)}" is not in the catalogue`);
  }
  return value;
}
