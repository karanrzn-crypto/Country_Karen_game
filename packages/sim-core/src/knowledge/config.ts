/**
 * packages/sim-core/src/knowledge/config.ts — the KNW tunables: every
 * numeric/policy knob of the knowledge domain that is DATA, not code
 * (supports WBS-035021/035022/035023; AUTO-044, OQ-KNW-04).
 *
 * Every value here is (proposed) per the frozen spec's no-invention rule
 * (FND#no-invention): the spec fixes the SHAPES (3 observer classes, 6
 * levels, the 5-field record, the closed source table, 3 delay channels)
 * and marks every numeric threshold as (proposed) until P04/P24
 * calibration (OQ-KNW-04). Scenario data (SCN) will supply the runtime
 * values with confidence layers; this module owns the frozen shape, the
 * (proposed) defaults and the validator — the same pattern as the kernel
 * tunables (WBS-002035: nothing in the domain may hard-code a value that
 * lives here).
 *
 * Frozen shape — EXACTLY 5 groups:
 *
 *   sourceLevel          the (proposed) source-class -> level mapping
 *                        (official statistics and market prices are L4
 *                        published data; the three reporting capabilities
 *                        are L3; derived inference is L2 — the spec's
 *                        "منبع معمول" column)
 *   noise                { noiseBound, intervalWidth } — the relative
 *                        error bound and the relative interval half-width
 *                        of the seeded estimate noise (WBS-035021)
 *   delay                { baseDays, distanceDays } — the 3-channel base
 *                        delays and the 3 distance-class extra days
 *                        (WBS-035022)
 *   staleness            { freshMaxDays, agingMaxDays } — the freshness
 *                        thresholds (WBS-035023)
 *   foreignCeiling       the visibility ceiling for foreign subjects
 *                        (L4 — the no-leak invariant's basis, WBS-035018)
 *
 * Determinism: pure data + validation — no clock, no randomness, no
 * unordered-container iteration.
 */

import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import { KNOWLEDGE_SOURCE_CLASSES } from "./records.ts";
import type { KnowledgeSourceClass } from "./records.ts";
import { VISIBILITY_LEVELS, parseVisibilityLevel } from "./observers.ts";
import type { VisibilityLevel } from "./observers.ts";
import { INFO_CHANNELS, DISTANCE_CLASSES } from "./delay.ts";
import type { KnowledgeDelayModel } from "./delay.ts";
import type { StalenessThresholds } from "./staleness.ts";

/** The (proposed) source-class -> visibility-level mapping. */
export type SourceLevelTable = Readonly<Record<KnowledgeSourceClass, VisibilityLevel>>;

/** The seeded-noise knobs (WBS-035021) — relative, unit-free. */
export interface KnowledgeNoiseConfig {
  /** Max relative estimate error: |estimate - value| <= noiseBound * |value|. */
  readonly noiseBound: number;
  /** Relative interval half-width: CI = estimate ± intervalWidth * |value|. */
  readonly intervalWidth: number;
}

/** The delay model knobs (WBS-035022) — game days, integers (delay.ts's shape). */
export type KnowledgeDelayConfig = KnowledgeDelayModel;

/** The staleness thresholds (WBS-035023) — game days, integers (staleness.ts's shape). */
export type KnowledgeStalenessConfig = StalenessThresholds;

/** The whole KNW tunables shape — EXACTLY 5 groups. */
export interface KnowledgeConfig {
  readonly sourceLevel: SourceLevelTable;
  readonly noise: KnowledgeNoiseConfig;
  readonly delay: KnowledgeDelayConfig;
  readonly staleness: KnowledgeStalenessConfig;
  readonly foreignCeiling: VisibilityLevel;
}

/**
 * The (proposed) defaults. Calibration notes: official statistics publish
 * with a 30-day delay (spec Public information row 1), news travel in
 * 1..7 days (row 8 — base 1 + distance up to 5), diplomatic reporting is
 * quarterly-ish per the spec's Inputs table (base 7 proposed for the
 * record-level lag); freshness 30/90 days mirrors the monthly/quarterly
 * cadence ladder (AUTO-051). The ceiling is policy, not calibration: L4
 * is the max any observer may hold about a foreign subject (WBS-035018).
 */
export const DEFAULT_KNW_CONFIG: KnowledgeConfig = {
  sourceLevel: {
    "official-statistics": "L4-official",
    market: "L4-official",
    diplomatic: "L3-report-based",
    reconnaissance: "L3-report-based",
    "economic-analysis": "L3-report-based",
    derived: "L2-low-confidence",
  },
  noise: { noiseBound: 0.5, intervalWidth: 0.4 },
  delay: {
    baseDays: { news: 1, "official-statistics": 30, "diplomatic-report": 7 },
    distanceDays: { near: 0, mid: 2, far: 5 },
  },
  staleness: { freshMaxDays: 30, agingMaxDays: 90 },
  foreignCeiling: "L4-official",
};

/** One named config problem (never a bare string). */
export interface KnowledgeConfigIssue {
  readonly code:
    | "KNW-CONFIG-NOT-OBJECT"
    | "KNW-CONFIG-UNKNOWN-GROUP"
    | "KNW-CONFIG-MISSING-GROUP"
    | "KNW-CONFIG-LEVEL-TABLE"
    | "KNW-CONFIG-NOISE"
    | "KNW-CONFIG-DELAY"
    | "KNW-CONFIG-STALENESS"
    | "KNW-CONFIG-CEILING";
  readonly path: string;
  readonly message: string;
}

export interface KnowledgeConfigReport {
  readonly valid: boolean;
  readonly issues: readonly KnowledgeConfigIssue[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validate one whole config (every group, every entry — full issue list). */
export function validateKnowledgeConfig(config: unknown): KnowledgeConfigReport {
  const issues: KnowledgeConfigIssue[] = [];
  if (!isPlainObject(config)) {
    issues.push({
      code: "KNW-CONFIG-NOT-OBJECT",
      path: "config",
      message: `the KNW config must be a plain object with exactly 5 groups, got ${typeof config}`,
    });
    return { valid: false, issues };
  }
  const GROUPS = ["sourceLevel", "noise", "delay", "staleness", "foreignCeiling"] as const;
  for (const key of Object.keys(config)) {
    if (!(GROUPS as readonly string[]).includes(key)) {
      issues.push({
        code: "KNW-CONFIG-UNKNOWN-GROUP",
        path: key,
        message: `unknown config group "${key}" — the shape is frozen to exactly 5 groups (${GROUPS.join(", ")})`,
      });
    }
  }
  for (const group of GROUPS) {
    if (config[group] === undefined) {
      issues.push({
        code: "KNW-CONFIG-MISSING-GROUP",
        path: group,
        message: `mandatory config group "${group}" is missing`,
      });
    }
  }
  // sourceLevel: every one of the 6 classes mapped, to a valid level,
  // and the mapping may never place a source class at L5 (that is the
  // owner-truth level — a foreign record sourced there is a leak)
  const sourceLevel = config.sourceLevel;
  if (isPlainObject(sourceLevel)) {
    for (const kind of KNOWLEDGE_SOURCE_CLASSES) {
      const level = sourceLevel[kind];
      try {
        const parsed = parseVisibilityLevel(level);
        if (parsed === "L5-direct") {
          issues.push({
            code: "KNW-CONFIG-LEVEL-TABLE",
            path: `sourceLevel.${kind}`,
            message: `source class "${kind}" maps to L5-direct — the direct-observation level is owner truth and can never be a foreign record's source level (WBS-035018)`,
          });
        }
      } catch (error) {
        issues.push({
          code: "KNW-CONFIG-LEVEL-TABLE",
          path: `sourceLevel.${kind}`,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    for (const key of Object.keys(sourceLevel)) {
      if (!(KNOWLEDGE_SOURCE_CLASSES as readonly string[]).includes(key)) {
        issues.push({
          code: "KNW-CONFIG-LEVEL-TABLE",
          path: `sourceLevel.${key}`,
          message: `unknown source class "${key}" in the level table (closed table of ${KNOWLEDGE_SOURCE_CLASSES.length})`,
        });
      }
    }
  }
  // noise: finite, non-negative, and the interval must be able to cover
  // the bound (width >= 0; a zero-width interval around a noisy estimate
  // would claim certainty the noise just disproved)
  const noise = config.noise;
  if (isPlainObject(noise)) {
    const bound = noise.noiseBound;
    const width = noise.intervalWidth;
    if (typeof bound !== "number" || !Number.isFinite(bound) || bound < 0) {
      issues.push({
        code: "KNW-CONFIG-NOISE",
        path: "noise.noiseBound",
        message: `noiseBound must be a finite number >= 0, got ${String(bound)}`,
      });
    }
    if (typeof width !== "number" || !Number.isFinite(width) || width < 0) {
      issues.push({
        code: "KNW-CONFIG-NOISE",
        path: "noise.intervalWidth",
        message: `intervalWidth must be a finite number >= 0, got ${String(width)}`,
      });
    }
  }
  // delay: every one of the 3 channels and 3 distance classes configured,
  // with non-negative integer days
  const delay = config.delay;
  if (isPlainObject(delay)) {
    const base = delay.baseDays;
    if (isPlainObject(base)) {
      for (const channel of INFO_CHANNELS) {
        const days = base[channel];
        if (typeof days !== "number" || !Number.isInteger(days) || days < 0) {
          issues.push({
            code: "KNW-CONFIG-DELAY",
            path: `delay.baseDays.${channel}`,
            message: `base delay of channel "${channel}" must be an integer >= 0 game days, got ${String(days)}`,
          });
        }
      }
    } else {
      issues.push({
        code: "KNW-CONFIG-DELAY",
        path: "delay.baseDays",
        message: "delay.baseDays must be an object keyed by the 3 channels",
      });
    }
    const dist = delay.distanceDays;
    if (isPlainObject(dist)) {
      for (const cls of DISTANCE_CLASSES) {
        const days = dist[cls];
        if (typeof days !== "number" || !Number.isInteger(days) || days < 0) {
          issues.push({
            code: "KNW-CONFIG-DELAY",
            path: `delay.distanceDays.${cls}`,
            message: `distance-class delay of "${cls}" must be an integer >= 0 game days, got ${String(days)}`,
          });
        }
      }
    } else {
      issues.push({
        code: "KNW-CONFIG-DELAY",
        path: "delay.distanceDays",
        message: "delay.distanceDays must be an object keyed by the 3 distance classes",
      });
    }
  }
  // staleness: non-negative integers, fresh < aging (equal thresholds would
  // make "aging" an empty class)
  const staleness = config.staleness;
  if (isPlainObject(staleness)) {
    const fresh = staleness.freshMaxDays;
    const aging = staleness.agingMaxDays;
    if (typeof fresh !== "number" || !Number.isInteger(fresh) || fresh < 0) {
      issues.push({
        code: "KNW-CONFIG-STALENESS",
        path: "staleness.freshMaxDays",
        message: `freshMaxDays must be an integer >= 0, got ${String(fresh)}`,
      });
    }
    if (typeof aging !== "number" || !Number.isInteger(aging) || aging < 0) {
      issues.push({
        code: "KNW-CONFIG-STALENESS",
        path: "staleness.agingMaxDays",
        message: `agingMaxDays must be an integer >= 0, got ${String(aging)}`,
      });
    }
    if (
      typeof fresh === "number" && Number.isInteger(fresh) && fresh >= 0 &&
      typeof aging === "number" && Number.isInteger(aging) && aging >= 0 &&
      fresh >= aging
    ) {
      issues.push({
        code: "KNW-CONFIG-STALENESS",
        path: "staleness",
        message: `freshMaxDays (${fresh}) must be below agingMaxDays (${aging}) — equal thresholds would make the "aging" class empty`,
      });
    }
  }
  // the ceiling: a valid level, and at most L4 (a ceiling of L5 would
  // legalise truth leaks by configuration)
  if (config.foreignCeiling !== undefined) {
    try {
      const ceiling = parseVisibilityLevel(config.foreignCeiling);
      if (ceiling === "L5-direct") {
        issues.push({
          code: "KNW-CONFIG-CEILING",
          path: "foreignCeiling",
          message: "the foreign ceiling may never be L5-direct — L5 is the owner-truth level (WBS-035018)",
        });
      }
    } catch (error) {
      issues.push({
        code: "KNW-CONFIG-CEILING",
        path: "foreignCeiling",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { valid: issues.length === 0, issues };
}

/** Assert one config — throws the first named issue as a typed error. */
export function assertKnowledgeConfig(config: unknown): KnowledgeConfig {
  const report = validateKnowledgeConfig(config);
  if (!report.valid) {
    const first = report.issues[0] as KnowledgeConfigIssue;
    throw new CorruptInputError(
      first.code,
      `KNW config rejected (${first.code} at ${first.path}): ${first.message}`,
    );
  }
  return config as KnowledgeConfig;
}

/**
 * The visibility level a record's source class carries (config-driven;
 * used by the no-leak invariant and the future P24 level queries).
 */
export function levelForSource(kind: KnowledgeSourceClass, config: KnowledgeConfig): VisibilityLevel {
  const level = config.sourceLevel[kind];
  // validateKnowledgeConfig guarantees a valid table; a bad lookup is a
  // program error, not data drift — still typed, never silent
  if (level === undefined || !(VISIBILITY_LEVELS as readonly string[]).includes(level)) {
    throw new CorruptInputError(
      "KNW-CONFIG-LEVEL-TABLE",
      `source class ${JSON.stringify(kind)} has no valid level mapping (validated configs map all ${KNOWLEDGE_SOURCE_CLASSES.length} classes)`,
    );
  }
  return level;
}
