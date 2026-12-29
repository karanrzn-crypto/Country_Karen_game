/**
 * graph-query.ts — neighbour lookup and hop distance on the province
 * adjacency graph (WBS-008052).
 *
 * A read-only query layer over the WBS-008021 AdjacencyGraph:
 *
 *  - NEIGHBOUR LOOKUP by province ID: the ascending neighbour list of one
 *    province (the GEO.020 edge list restricted to that node).
 *  - HOP DISTANCE: the unweighted shortest-path hop count between two
 *    provinces over land shared borders. Sea lanes and weighted costs are
 *    LOG's domain (AUTO-034) and are deliberately not offered here.
 *  - HOP PATH: the lexicographically smallest shortest path (ID-ordered
 *    tie-breaking — among all shortest paths the one whose id sequence is
 *    smallest, computed by a backward BFS from the target and a greedy
 *    smallest-id forward walk).
 *
 * Input normalisation (the acceptance's "0 results depend on insertion
 * order"): the index REJECTS structurally broken graphs with typed errors
 * (duplicate nodes, unknown/invalid/self-loop neighbours, asymmetry — the
 * defensive mirrors of the builder's own checks) but NORMALISES ordering:
 * nodes and neighbour lists may arrive in any order and every query output
 * is ascending. Two graphs with the same edge SET therefore answer
 * identically.
 *
 * Determinism: BFS uses an array queue with a head cursor; visited state
 * lives in point-lookup Maps only (no Map/Set iteration); all outputs are
 * canonical (ascending ids / smallest-id paths). No clock, no entropy
 * (LINT-DET-DATE/RAND/ORDER).
 */
import type { AdjacencyGraph } from "./adjacency.ts";
import { MAX_ID, MIN_ID } from "./ids.ts";

/** Typed query-index errors (named codes, CS-09). */
export type GraphQueryErrorCode =
  | "GEO-GQ-NODE-INVALID"
  | "GEO-GQ-NODE-DUPLICATE"
  | "GEO-GQ-NEIGHBOUR-INVALID"
  | "GEO-GQ-NEIGHBOUR-UNKNOWN"
  | "GEO-GQ-SELF-LOOP"
  | "GEO-GQ-ASYMMETRY";

export interface GraphQueryError {
  code: GraphQueryErrorCode;
  detail: string;
}

export type GraphQueryIndexResult =
  | { ok: true; index: GraphQueryIndex; report: GraphQueryIndexReport }
  | { ok: false; error: GraphQueryError };

/** Evidence surface of the built index. */
export interface GraphQueryIndexReport {
  nodeCount: number;
  /** Undirected edge count (each pair counted once). */
  edgeCount: number;
  /** Ascending province ids with zero neighbours (islands). */
  islandIds: number[];
  /** The node order of the INPUT graph (before normalisation). */
  inputNodeOrder: number[];
}

/** Result of a neighbour lookup. */
export type NeighbourResult =
  | { ok: true; neighbours: readonly number[] }
  | { ok: false; error: GraphQueryError };

/** Result of a hop query (null = no land path between the two). */
export type HopResult =
  | { ok: true; hops: number | null }
  | { ok: false; error: GraphQueryError };

/** Result of a path query (null = no land path). */
export type HopPathResult =
  | { ok: true; path: readonly number[] | null }
  | { ok: false; error: GraphQueryError };

/** The built query index over one adjacency graph. */
export interface GraphQueryIndex {
  readonly report: GraphQueryIndexReport;
  /** All province ids, ascending. */
  readonly provinceIds: readonly number[];
  /** Ascending neighbour list of one province (GEO.020 edge list). */
  neighboursOf(provinceId: number): NeighbourResult;
  /** Unweighted shortest-path hop distance (null = unreachable). */
  hopDistance(from: number, to: number): HopResult;
  /** Lexicographically smallest shortest path (null = unreachable). */
  hopPath(from: number, to: number): HopPathResult;
}

function isUint32Id(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_ID && value <= MAX_ID;
}

/**
 * Build the query index over an adjacency graph. Structural breaches are
 * refused with typed errors naming the offending ids; ORDER is normalised
 * (any node/neighbour order is accepted and canonicalised to ascending).
 */
export function buildGraphQueryIndex(graph: AdjacencyGraph): GraphQueryIndexResult {
  if (!graph || !Array.isArray(graph.nodes)) {
    return {
      ok: false,
      error: { code: "GEO-GQ-NODE-INVALID", detail: "graph.nodes is not an array" },
    };
  }

  // ---- normalise + validate nodes -----------------------------------------
  const inputNodeOrder: number[] = [];
  const byId = new Map<number, number[]>(); // id -> sorted neighbour copy
  const idsInInputOrder: number[] = [];
  for (const node of graph.nodes) {
    const id = node?.provinceId;
    if (!isUint32Id(id)) {
      return {
        ok: false,
        error: {
          code: "GEO-GQ-NODE-INVALID",
          detail: `provinceId ${String(id)} is not a uint32 integer in [1, 4294967295]`,
        },
      };
    }
    if (byId.has(id)) {
      return {
        ok: false,
        error: { code: "GEO-GQ-NODE-DUPLICATE", detail: `provinceId ${id} appears more than once` },
      };
    }
    if (!Array.isArray(node.neighbours)) {
      return {
        ok: false,
        error: {
          code: "GEO-GQ-NEIGHBOUR-INVALID",
          detail: `provinceId ${id}: neighbours is not an array`,
        },
      };
    }
    const list = node.neighbours.slice();
    for (const nb of list) {
      if (!isUint32Id(nb)) {
        return {
          ok: false,
          error: {
            code: "GEO-GQ-NEIGHBOUR-INVALID",
            detail: `provinceId ${id}: neighbour ${String(nb)} is not a uint32 integer in [1, 4294967295]`,
          },
        };
      }
      if (nb === id) {
        return {
          ok: false,
          error: { code: "GEO-GQ-SELF-LOOP", detail: `provinceId ${id} lists itself as a neighbour` },
        };
      }
    }
    list.sort((a, b) => a - b);
    // duplicate neighbour entries are a structural breach too (the edge
    // list is a SET; a double entry would double-count the pair)
    for (let i = 1; i < list.length; i++) {
      if (list[i - 1] === list[i]) {
        return {
          ok: false,
          error: {
            code: "GEO-GQ-NEIGHBOUR-INVALID",
            detail: `provinceId ${id}: neighbour ${list[i]} listed more than once`,
          },
        };
      }
    }
    byId.set(id, list);
    inputNodeOrder.push(id);
    idsInInputOrder.push(id);
  }

  // ---- unknown neighbours + symmetry (defensive, typed) --------------------
  for (const id of idsInInputOrder) {
    const list = byId.get(id)!;
    for (const nb of list) {
      if (!byId.has(nb)) {
        return {
          ok: false,
          error: {
            code: "GEO-GQ-NEIGHBOUR-UNKNOWN",
            detail: `provinceId ${id} lists neighbour ${nb} which is not a node of this graph`,
          },
        };
      }
      if (!byId.get(nb)!.includes(id)) {
        return {
          ok: false,
          error: {
            code: "GEO-GQ-ASYMMETRY",
            detail: `asymmetric link ${id} -> ${nb} without the mirror ${nb} -> ${id}`,
          },
        };
      }
    }
  }

  const provinceIds = idsInInputOrder.slice().sort((a, b) => a - b);
  let edgeCount = 0;
  const islandIds: number[] = [];
  for (const id of provinceIds) {
    const deg = byId.get(id)!.length;
    if (deg === 0) islandIds.push(id);
  }
  for (const id of provinceIds) edgeCount += byId.get(id)!.length;
  edgeCount /= 2;

  /** BFS distances from `start` (point-lookup Maps only; array queue). */
  const distancesFrom = (start: number): Map<number, number> => {
    const dist = new Map<number, number>([[start, 0]]);
    const queue: number[] = [start];
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head]!;
      const d = dist.get(cur)!;
      for (const nb of byId.get(cur)!) {
        if (!dist.has(nb)) {
          dist.set(nb, d + 1);
          queue.push(nb);
        }
      }
    }
    return dist;
  };

  const requireKnown = (id: number): GraphQueryError | null => {
    if (!isUint32Id(id)) {
      return {
        code: "GEO-GQ-NODE-INVALID",
        detail: `provinceId ${String(id)} is not a uint32 integer in [1, 4294967295]`,
      };
    }
    if (!byId.has(id)) {
      return { code: "GEO-GQ-NEIGHBOUR-UNKNOWN", detail: `provinceId ${id} is not a node of this graph` };
    }
    return null;
  };

  const index: GraphQueryIndex = {
    report: { nodeCount: provinceIds.length, edgeCount, islandIds, inputNodeOrder },
    provinceIds,
    neighboursOf(provinceId: number): NeighbourResult {
      const bad = requireKnown(provinceId);
      if (bad) return { ok: false, error: bad };
      return { ok: true, neighbours: byId.get(provinceId)! };
    },
    hopDistance(from: number, to: number): HopResult {
      for (const id of [from, to]) {
        const bad = requireKnown(id);
        if (bad) return { ok: false, error: bad };
      }
      if (from === to) return { ok: true, hops: 0 };
      const dist = distancesFrom(from);
      const d = dist.get(to);
      return { ok: true, hops: d === undefined ? null : d };
    },
    hopPath(from: number, to: number): HopPathResult {
      for (const id of [from, to]) {
        const bad = requireKnown(id);
        if (bad) return { ok: false, error: bad };
      }
      if (from === to) return { ok: true, path: [from] };
      // backward BFS from the target, then a greedy smallest-id forward
      // walk — the lexicographically smallest shortest path
      const distTo = distancesFrom(to);
      const total = distTo.get(from);
      if (total === undefined) return { ok: true, path: null };
      const path: number[] = [from];
      let cur = from;
      let remaining = total;
      while (cur !== to) {
        const list = byId.get(cur)!; // ascending: first match is smallest
        let next = -1;
        for (const nb of list) {
          const d = distTo.get(nb);
          if (d !== undefined && d === remaining - 1) {
            next = nb;
            break;
          }
        }
        path.push(next);
        cur = next;
        remaining -= 1;
      }
      return { ok: true, path };
    },
  };

  return { ok: true, index, report: index.report };
}
