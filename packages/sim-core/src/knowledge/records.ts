/**
 * packages/sim-core/src/knowledge/records.ts — the knowledge record TYPE and
 * its closed tables (WBS-035014, KNW#record-fields, AUTO-040).
 *
 * A knowledge record is what ONE observer knows about ONE subject on ONE
 * topic — it NEVER copies or rewrites the owning domain's truth (ASM-KNW-01:
 * the estimate, its interval, the reference time, the source and the delay
 * are stored; the truth stays with its owner). The record type has EXACTLY
 * 5 core fields (the frozen shape of the KNW spec, Data/Record fields):
 *
 *   1. estimate     float64 — the estimate's centre, in the topic
 *                  quantity's canonical unit (the unit lives with the
 *                  topic, which P24 domains register; heterogeneous topics
 *                  share this one float64 column by design)
 *   2. confidence   pair of float64 (low, high) with low <= estimate <= high
 *                  (an interval in the quantity's own unit, NOT a 0..1
 *                  probability — see validators.ts for the honest note on
 *                  the WBS-035016 wording)
 *   3. timestamp    int32 game day — the record's reference time; the age
 *                  is `today - timestamp` and a future value is invalid
 *   4. source       the closed 6-class enum + the u32 reference to the
 *                  source record in the producing domain
 *   5. delay        int32 days >= 0 — from fact to record (WBS-035022)
 *
 * Freshness and reliability are DERIVED at read time and never stored
 * (KNW spec: "مشتق‌های نمایشی ذخیره نمی‌شوند"). This module is pure types
 * and closed tables — no clocks, no randomness, no imports beyond the
 * kernel error taxonomy (the store lives in store.ts, the validators in
 * validators.ts; the layering is acyclic by construction).
 */

import { CorruptInputError } from "../kernel/errors/taxonomy.ts";

/** The closed source-class table — EXACTLY 6 values (KNW spec Record fields). */
export const KNOWLEDGE_SOURCE_CLASSES = [
  "official-statistics",
  "market",
  "diplomatic",
  "reconnaissance",
  "economic-analysis",
  "derived",
] as const;

export type KnowledgeSourceClass = (typeof KNOWLEDGE_SOURCE_CLASSES)[number];

const SOURCE_CLASS_SET: ReadonlySet<string> = new Set<string>(KNOWLEDGE_SOURCE_CLASSES);

/** The source of one record: its class + the producing domain's record ref. */
export interface KnowledgeSource {
  /** One of the 6 closed classes. */
  readonly kind: KnowledgeSourceClass;
  /**
   * u32 reference to the source record in the producing domain (an event id,
   * a settlement id, a report id); 0 = no specific record (semantic checks
   * on sources are out of P04 scope — WBS-035016).
   */
  readonly ref: number;
}

/** A knowledge record — EXACTLY 5 core fields (the frozen shape). */
export interface KnowledgeRecord {
  /** Field 1: the estimate's centre (float64, the topic quantity's unit). */
  readonly estimate: number;
  /** Field 2: the confidence interval [low, high] around the estimate. */
  readonly confidence: readonly [number, number];
  /** Field 3: the reference game day (int32; a future value is invalid). */
  readonly timestamp: number;
  /** Field 4: the source class + the source record reference. */
  readonly source: KnowledgeSource;
  /** Field 5: the information delay in days (int32, >= 0). */
  readonly delay: number;
}

/** The store key triple (stable u32 ids: observers/subjects are CTY ids). */
export interface KnowledgeKey {
  readonly observerId: number;
  readonly subjectId: number;
  readonly topicCode: number;
}

/** The u8 code of a source class (its index in the closed table). */
export function sourceClassCode(kind: KnowledgeSourceClass): number {
  const code = KNOWLEDGE_SOURCE_CLASSES.indexOf(kind);
  if (code < 0) {
    throw new CorruptInputError(
      "KNW-SOURCE-CLASS",
      `unknown source class ${JSON.stringify(kind)} (closed table: ${KNOWLEDGE_SOURCE_CLASSES.join(", ")})`,
    );
  }
  return code;
}

/** The source class of a u8 code (the round-trip of sourceClassCode). */
export function sourceClassFromCode(code: number): KnowledgeSourceClass {
  const kind = KNOWLEDGE_SOURCE_CLASSES[code];
  if (kind === undefined) {
    throw new CorruptInputError(
      "KNW-SOURCE-CODE",
      `unknown source class code ${String(code)} — the closed table has exactly ${KNOWLEDGE_SOURCE_CLASSES.length} classes`,
    );
  }
  return kind;
}

/** Is a value one of the 6 closed source classes? (boundary helper) */
export function isKnowledgeSourceClass(value: unknown): value is KnowledgeSourceClass {
  return typeof value === "string" && SOURCE_CLASS_SET.has(value);
}
