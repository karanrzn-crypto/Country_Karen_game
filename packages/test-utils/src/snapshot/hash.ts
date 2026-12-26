/**
 * packages/test-utils/src/snapshot/hash.ts — canonical state-hash comparison
 * helper for snapshots (WBS-006025, risk H).
 *
 * Canonicalisation: object key order is normalised (recursively, keys sorted
 * by code-unit order) before serialisation, so two structurally equal states
 * hash identically regardless of the order their keys were written in. The
 * hash is SHA-256 (node:crypto) over the canonical JSON string.
 *
 * IMPORTANT BOUNDARY (reviewed independently, P03-RV-2): this is the TEST
 * snapshot hasher. The kernel's own state-hash algorithm is KRN-owned
 * (ADR-0004) and is NOT reimplemented here — sim code never imports this
 * module (dependency-cruiser MONO-E rules keep test-utils out of every
 * product package).
 */
import { createHash } from "node:crypto";

/** Values canonical JSON cannot represent are rejected loudly. */
export class CanonicalisationError extends Error {
  constructor(path: string, detail: string) {
    super(`CanonicalisationError at "${path || "/"}": ${detail}`);
    this.name = "CanonicalisationError";
  }
}

/**
 * Canonicalise a value: plain objects become key-sorted (recursively);
 * arrays keep order (order is MEANINGFUL in state); primitives pass
 * through. Returns a new value — the input is not mutated.
 */
export function canonicalize(value: unknown, path = ""): unknown {
  if (value === null) return null;
  const type = typeof value;
  if (type === "number") {
    if (!Number.isFinite(value)) {
      throw new CanonicalisationError(path, "non-finite numbers are not state (NaN/Infinity)");
    }
    return value;
  }
  if (type === "string" || type === "boolean") return value;
  if (type === "bigint") return (value as bigint).toString();
  if (type === "undefined" || type === "symbol" || type === "function") {
    throw new CanonicalisationError(path, `${type} is not serialisable state`);
  }
  if (Array.isArray(value)) {
    return value.map((element, i) => canonicalize(element, `${path}[${i}]`));
  }
  if (type === "object") {
    const source = value as Record<string, unknown>;
    const sortedKeys = Object.keys(source).sort();
    const result: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      const entry = source[key];
      result[key] = canonicalize(entry, path ? `${path}.${key}` : key);
    }
    return result;
  }
  throw new CanonicalisationError(path, `unsupported value type ${type}`);
}

/** Canonical JSON text: sorted keys, no whitespace, deterministic. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

/** SHA-256 hex of the canonical JSON text — the snapshot hash. */
export function stateHash(value: unknown): string {
  return createHash("sha256").update(stableStringify(value), "utf8").digest("hex");
}

/** First differing path between two values (canonical key order). */
export interface StateComparison {
  equal: boolean;
  hashA: string;
  hashB: string;
  /** First differing path ("" = root); null when equal. */
  firstDifferencePath: string | null;
}

function firstDifference(a: unknown, b: unknown, path: string): string | null {
  if (a === b) return null;
  const typeA = a === null ? "null" : Array.isArray(a) ? "array" : typeof a;
  const typeB = b === null ? "null" : Array.isArray(b) ? "array" : typeof b;
  if (typeA !== typeB) return path || "/";
  if (typeA === "array") {
    const arrayA = a as unknown[];
    const arrayB = b as unknown[];
    if (arrayA.length !== arrayB.length) return `${path || "/"} (length ${arrayA.length} vs ${arrayB.length})`;
    for (let i = 0; i < arrayA.length; i++) {
      const diff = firstDifference(arrayA[i], arrayB[i], `${path}[${i}]`);
      if (diff !== null) return diff;
    }
    return null;
  }
  if (typeA === "object") {
    const objectA = a as Record<string, unknown>;
    const objectB = b as Record<string, unknown>;
    for (const key of [...new Set([...Object.keys(objectA), ...Object.keys(objectB)])].sort()) {
      const inA = key in objectA;
      const inB = key in objectB;
      if (!inA || !inB) return `${path ? path + "." : ""}${key} (${inA ? "only in A" : "only in B"})`;
      const diff = firstDifference(objectA[key], objectB[key], path ? `${path}.${key}` : key);
      if (diff !== null) return diff;
    }
    return null;
  }
  return path || "/";
}

/**
 * Compare two state snapshots canonically: equality, both hashes and the
 * FIRST differing path (so a golden mismatch report points at the exact
 * field, e.g. "provinces.Tehran.population").
 */
export function compareStates(a: unknown, b: unknown): StateComparison {
  const firstDifferencePath = firstDifference(canonicalize(a), canonicalize(b), "");
  return {
    equal: firstDifferencePath === null,
    hashA: stateHash(a),
    hashB: stateHash(b),
    firstDifferencePath,
  };
}
