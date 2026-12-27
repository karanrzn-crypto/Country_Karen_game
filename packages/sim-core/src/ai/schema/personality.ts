/**
 * packages/sim-core/src/ai/schema/personality.ts — the seven-dimension
 * personality parameter vector (WBS-034028, AIC#Personality vector,
 * AUTO-042/044; requirement P23.02).
 *
 * Personality is a VECTOR OF CONTINUOUS PARAMETERS, never a label: exactly
 * 7 dimensions, each a finite float64 in [0, 1], with the default 0.5
 * (proposed — the spec's own default row). No dimension maps to a fixed
 * archetype ("aggressive", "isolationist", …) — 0 fixed labels; extreme
 * combinations are legal (edge case 11) and are policed by the pathology
 * detectors, never by censoring the parameter space (RISK-008/024).
 *
 * The 7-dimension table is CLOSED and mirrors the frozen spec table
 * one-to-one (Latin keys; the Persian glosses live in the spec, not in
 * code — AUTO-063 keeps code identifiers Latin):
 *
 *   1. riskTolerance            2. tradeOpenness
 *   3. territorialAmbition      4. institutionalConservatism
 *   5. alliancePreference       6. militaryPosture
 *   7. domesticPriority
 *
 * Personality only WEIGHTS decisions (utility factor weights, goal
 * priority scores); it never overrides a hard constraint — the Want-versus-
 * can rule (AIC#Want versus can) is enforced downstream at the command
 * pipeline, which is why this module validates SHAPE only.
 *
 * Difficulty overlays are EXCLUDED (task DESC: "Parameter overlays for
 * difficulty are excluded" — BAL owns them, ASM-022).
 *
 * Determinism: pure functions — no clock, no randomness.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";

/** One dimension of the closed 7-entry table. */
export interface PersonalityDimension {
  /** The Latin dimension key (stable — save payloads carry the INDEX). */
  readonly key: string;
  /** One line on which decision families this dimension weights. */
  readonly weights: string;
}

/** The CLOSED 7-dimension table — EXACTLY 7 entries (WBS-034028). */
export const PERSONALITY_DIMENSIONS: readonly PersonalityDimension[] = [
  { key: "riskTolerance", weights: "risky-plan acceptance, military/economic action thresholds, portfolio diversification" },
  { key: "tradeOpenness", weights: "tariffs/liberalisation, TRD contract acceptance, import dependence" },
  { key: "territorialAmbition", weights: "territorial-claim goal priority, chokepoint/neighbour pressure, tolerable tension cost" },
  { key: "institutionalConservatism", weights: "constitutional/policy reform (GOV), speed of change, institutional gate respect" },
  { key: "alliancePreference", weights: "alliance/defensive-pact entry, bloc coordination, reliance on guarantees" },
  { key: "militaryPosture", weights: "defence budget share, mobilisation/readiness, offensive vs defensive doctrine" },
  { key: "domesticPriority", weights: "welfare/services balance (HHD) vs external power, unrest response" },
];

/** The dimension count — the frozen contract of the vector's width. */
export const PERSONALITY_DIMENSION_COUNT = 7;

/** The 7-tuple personality vector (index = the table order above). */
export type PersonalityVector = readonly [
  number, number, number, number, number, number, number,
];

/** The proposed default: every dimension at 0.5 (the spec's default column). */
export const DEFAULT_PERSONALITY: PersonalityVector = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];

/** The personality columns of the actor table (7 × float64, frozen order). */
export const PERSONALITY_COLUMNS: readonly { readonly name: string; readonly kind: "float64" }[] =
  PERSONALITY_DIMENSIONS.map((_dimension, i) => ({ name: `personality${String(i)}`, kind: "float64" as const }));

/** One named validation problem (never a bare string). */
export interface PersonalityIssue {
  readonly code:
    | "AIC-PERSONALITY-NOT-ARRAY"
    | "AIC-PERSONALITY-WRONG-LENGTH"
    | "AIC-PERSONALITY-NOT-FINITE"
    | "AIC-PERSONALITY-OUT-OF-RANGE";
  readonly index: number;
  readonly message: string;
}

/** The validation report — every problem is reported, not just the first. */
export interface PersonalityValidationReport {
  readonly valid: boolean;
  readonly issues: readonly PersonalityIssue[];
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Validate one unknown value as a PersonalityVector: an array of EXACTLY 7
 * finite float64, each within [0, 1] (both bounds inclusive — the boundary
 * values 0 and 1 are legal personalities, edge case 11). Out-of-range,
 * non-finite and wrong-width inputs reject with named codes; a report
 * lists every offending dimension, not just the first.
 */
export function validatePersonalityVector(value: unknown): PersonalityValidationReport {
  const issues: PersonalityIssue[] = [];
  if (!Array.isArray(value)) {
    issues.push({
      code: "AIC-PERSONALITY-NOT-ARRAY",
      index: -1,
      message: `the personality vector must be an array of exactly ${PERSONALITY_DIMENSION_COUNT} float64, got ${typeof value}`,
    });
    return { valid: false, issues };
  }
  if (value.length !== PERSONALITY_DIMENSION_COUNT) {
    issues.push({
      code: "AIC-PERSONALITY-WRONG-LENGTH",
      index: -1,
      message: `the personality vector has EXACTLY ${PERSONALITY_DIMENSION_COUNT} dimensions (${PERSONALITY_DIMENSIONS.map((d) => d.key).join(", ")}), got ${value.length}`,
    });
  }
  for (let i = 0; i < value.length; i++) {
    const dim = value[i];
    if (!isFiniteNumber(dim)) {
      issues.push({
        code: "AIC-PERSONALITY-NOT-FINITE",
        index: i,
        message: `dimension ${i} (${PERSONALITY_DIMENSIONS[i]?.key ?? "?"}) must be a finite float64, got ${String(dim)}`,
      });
      continue;
    }
    if (dim < 0 || dim > 1) {
      issues.push({
        code: "AIC-PERSONALITY-OUT-OF-RANGE",
        index: i,
        message: `dimension ${i} (${PERSONALITY_DIMENSIONS[i]?.key ?? "?"}) must lie in [0, 1], got ${String(dim)} — no dimension ever leaves the unit interval (the Learning rules clamp)`,
      });
    }
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Assert one value as a PersonalityVector — throws the FIRST named issue
 * as a typed boundary error; never a partial accept.
 */
export function assertPersonalityVector(value: unknown): PersonalityVector {
  const report = validatePersonalityVector(value);
  if (!report.valid) {
    const first = report.issues[0] as PersonalityIssue;
    throw new CorruptInputError(
      first.code,
      `personality vector rejected (${first.code} at dimension ${String(first.index)}): ${first.message}${report.issues.length > 1 ? ` — plus ${report.issues.length - 1} more issue(s)` : ""}`,
    );
  }
  return value as PersonalityVector;
}
