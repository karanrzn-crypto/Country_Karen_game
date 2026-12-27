/**
 * packages/sim-core/src/events/schema/link.ts — the causal link type and
 * the acyclic-by-construction link index (WBS-036020, EVT#archive-links,
 * AUTO-041, RISK-046).
 *
 * Links between events are EXACTLY 3 typed kinds (the frozen EVT spec,
 * Data/Archive schema): "cause" (this record IS the cause of the target),
 * "consequence" (this record IS a consequence of the target — the same
 * causal order, expressed from the other end) and "same-chain" (same
 * chain, NO direct causal direction). The physical link id is the triple
 * (fromSeq, toSeq, linkType) — the EVT spec, State/Save persistence.
 *
 * THE ACYCLIC GUARD (the always-on anti-cycle guard of the Propagation
 * limits section): the graph of cause/consequence links must stay acyclic
 * at write time. Both directed kinds normalise onto ONE causal DAG —
 *   "cause"        contributes the edge from -> to   (from causes to)
 *   "consequence"  contributes the edge to   -> from (from is caused by to)
 *   "same-chain"   contributes NO edge (no direct causality)
 * — and addLink REJECTS any link whose edge would let the target reach
 * its source (a cycle), exactly like a link to an ancestor. The check is
 * a DFS reachability probe over the accumulated edges: O(V+E) per insert
 * at schema scale; the P28 archive-query optimisation (WBS-036066/036067)
 * owns the indexed shape. Chain TRAVERSAL (walking a chain through the
 * index) is excluded per the task boundary — it is WBS-036034/P25.
 *
 * Determinism: pure data structure — no clock, no randomness; iteration
 * only over insertion-ordered ARRAYS (the adjacency lists and the link
 * list), never over an unordered container.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { stringifyUnknown } from "./event.ts";

/** The closed link-kind table — EXACTLY 3 values (the frozen EVT spec). */
export const EVENT_LINK_KINDS = ["cause", "consequence", "same-chain"] as const;

export type EventLinkKind = (typeof EVENT_LINK_KINDS)[number];

const LINK_KIND_SET: ReadonlySet<string> = new Set<string>(EVENT_LINK_KINDS);

const MAX_U64 = 0xffff_ffff_ffff_ffffn;

/** One typed causal link between two event ordinals. */
export interface EventLink {
  /** The seq of the record the link is anchored at ("this record"). */
  readonly fromSeq: bigint;
  /** The seq of the target record ("the destination"). */
  readonly toSeq: bigint;
  /** One of the exactly-3 typed kinds. */
  readonly kind: EventLinkKind;
}

/** Is a value one of the exactly-3 link kinds? (boundary helper) */
export function isEventLinkKind(value: unknown): value is EventLinkKind {
  return typeof value === "string" && LINK_KIND_SET.has(value);
}

function isU64(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= 1n && value <= MAX_U64;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The append-only causal link index — the ONLY place links are written.
 * addLink validates (shape, closed kind table, self-link, duplicate link
 * id, acyclicity) and inserts; there is no update and no delete anywhere
 * on the surface (links are archive-grade facts, exactly like records).
 */
export class CausalLinkIndex {
  /** Insertion-ordered link list (the deterministic iteration order). */
  private readonly linkList: EventLink[] = [];
  /** linkId membership: "from:to:kind" — point lookups only. */
  private readonly linkIds = new Set<string>();
  /** The causal DAG: cause -> effects, insertion-ordered adjacency. */
  private readonly adjacency = new Map<bigint, bigint[]>();

  /** Number of links in the index. */
  get linkCount(): number {
    return this.linkList.length;
  }

  /** The links in insertion order (READ-ONLY view — frozen per insert). */
  links(): readonly EventLink[] {
    return this.linkList;
  }

  /** Point lookup: is the exact (from, to, kind) link present? */
  hasLink(fromSeq: bigint, toSeq: bigint, kind: EventLinkKind): boolean {
    return this.linkIds.has(`${fromSeq.toString()}:${toSeq.toString()}:${kind}`);
  }

  /**
   * The causal edge one link contributes (or null for same-chain):
   * "cause" is from -> to; "consequence" is to -> from.
   */
  private static causalEdge(link: EventLink): readonly [bigint, bigint] | null {
    if (link.kind === "cause") {
      return [link.fromSeq, link.toSeq] as const;
    }
    if (link.kind === "consequence") {
      return [link.toSeq, link.fromSeq] as const;
    }
    return null;
  }

  /** Can `target` reach `source` through the accumulated causal edges? */
  private reaches(target: bigint, source: bigint): boolean {
    const visited = new Set<bigint>();
    const stack: bigint[] = [target];
    while (stack.length > 0) {
      const node = stack.pop() as bigint;
      if (node === source) {
        return true;
      }
      if (visited.has(node)) {
        continue;
      }
      visited.add(node);
      const next = this.adjacency.get(node);
      if (next !== undefined) {
        for (const neighbour of next) {
          if (!visited.has(neighbour)) {
            stack.push(neighbour);
          }
        }
      }
    }
    return false;
  }

  /**
   * Validate and append one link. Rejections are NAMED (E-FAULT hygiene):
   *   EVT-LINK-NOT-OBJECT / EVT-LINK-UNKNOWN-FIELD / EVT-LINK-MISSING-FIELD
   *   EVT-LINK-SEQ-RANGE       a seq outside u64 >= 1
   *   EVT-LINK-KIND-UNKNOWN    outside the exactly-3 closed table
   *   EVT-LINK-SELF            fromSeq === toSeq (a trivial cycle)
   *   EVT-LINK-DUPLICATE       the exact (from, to, kind) already present
   *   EVT-LINK-CYCLE           the edge would close a cause/consequence
   *                            cycle (the always-on anti-cycle guard)
   */
  addLink(link: unknown): EventLink {
    if (!isPlainObject(link)) {
      throw new CorruptInputError(
        "EVT-LINK-NOT-OBJECT",
        `a causal link must be a plain object with exactly 3 fields, got ${typeof link}`,
      );
    }
    // exact shape, order-independent: unknown fields reject, missing
    // fields reject (the same set-based sweep as the record validator)
    const known = new Set<string>(["fromSeq", "toSeq", "kind"]);
    for (const key of Object.keys(link)) {
      if (!known.has(key)) {
        throw new CorruptInputError(
          "EVT-LINK-UNKNOWN-FIELD",
          `unknown field "${key}" — a causal link carries exactly the 3 fields fromSeq, toSeq, kind`,
        );
      }
    }
    if (link.fromSeq === undefined || link.toSeq === undefined || link.kind === undefined) {
      throw new CorruptInputError(
        "EVT-LINK-MISSING-FIELD",
        "a causal link carries all 3 fields — fromSeq, toSeq and kind (incomplete fixtures never partially pass)",
      );
    }
    if (!isU64(link.fromSeq) || !isU64(link.toSeq)) {
      throw new CorruptInputError(
        "EVT-LINK-SEQ-RANGE",
        `both link seqs must be u64 bigints >= 1, got fromSeq=${String(link.fromSeq)}, toSeq=${String(link.toSeq)}`,
      );
    }
    if (!isEventLinkKind(link.kind)) {
      throw new CorruptInputError(
        "EVT-LINK-KIND-UNKNOWN",
        `unknown link kind ${stringifyUnknown(link.kind)} (closed table of exactly ${EVENT_LINK_KINDS.length}: ${EVENT_LINK_KINDS.join(", ")})`,
      );
    }
    const typed: EventLink = {
      fromSeq: link.fromSeq,
      toSeq: link.toSeq,
      kind: link.kind,
    };
    if (typed.fromSeq === typed.toSeq) {
      throw new CorruptInputError(
        "EVT-LINK-SELF",
        `a link from seq ${typed.fromSeq.toString()} to itself is a trivial cycle — the anti-cycle guard rejects it`,
      );
    }
    if (this.hasLink(typed.fromSeq, typed.toSeq, typed.kind)) {
      throw new CorruptInputError(
        "EVT-LINK-DUPLICATE",
        `the link (${typed.fromSeq.toString()}, ${typed.toSeq.toString()}, ${typed.kind}) is already in the index — the link id is unique`,
      );
    }
    const edge = CausalLinkIndex.causalEdge(typed);
    if (edge !== null) {
      const [cause, effect] = edge;
      if (this.reaches(effect, cause)) {
        throw new CorruptInputError(
          "EVT-LINK-CYCLE",
          `the link (${typed.fromSeq.toString()}, ${typed.toSeq.toString()}, ${typed.kind}) would close a cause/consequence cycle — ${cause.toString()} already (transitively) causes ${effect.toString()}; feedback flows through state, never through event links (EVT spec, Propagation limits)`,
        );
      }
    }
    // validated — write: the frozen link, the id membership, the DAG edge
    this.linkList.push(Object.freeze({ ...typed }));
    this.linkIds.add(`${typed.fromSeq.toString()}:${typed.toSeq.toString()}:${typed.kind}`);
    if (edge !== null) {
      const [cause, effect] = edge;
      const list = this.adjacency.get(cause);
      if (list === undefined) {
        this.adjacency.set(cause, [effect]);
      } else {
        list.push(effect);
      }
    }
    return typed;
  }
}
