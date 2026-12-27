/**
 * @tst-id TC-0086
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036020
 * @tst-wbs WBS-036020
 * @tst-owner EVT
 * @tst-status active
 *
 * The causal link schema + the acyclic-by-construction index (WBS-036020
 * acceptance): the cycle check rejects 100% of 20 cycle fixtures and
 * accepts 100% of 20 acyclic fixtures; every link carries 1 of the
 * exactly-3 typed kinds; the 1000-case property run holds (random edge
 * sequences stay acyclic, and the reverse of every accepted directed
 * link is refused).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { EVENT_LINK_KINDS, CausalLinkIndex, isEventLinkKind } from "../../src/events/schema/link.ts";

describe("TC-0086 causal links + the acyclic guard (WBS-036020)", () => {
  it("the closed kind table carries exactly 3 typed kinds", () => {
    expect(EVENT_LINK_KINDS).toEqual(["cause", "consequence", "same-chain"]);
    expect(isEventLinkKind("cause")).toBe(true);
    expect(isEventLinkKind("same-chain")).toBe(true);
    expect(isEventLinkKind("warps-to")).toBe(false);
  });

  it("accepts 100% of the 20 acyclic fixtures (all 3 kinds, both directed orientations, forks and joins)", () => {
    const index = new CausalLinkIndex();
    const acyclic: Array<[bigint, bigint, (typeof EVENT_LINK_KINDS)[number]]> = [
      // the drought chain of the spec's worked example, cause orientation
      [1000n, 1012n, "cause"],
      [1012n, 1021n, "cause"],
      [1021n, 1034n, "cause"],
      // the same causal order expressed from the other end (parallel edge, no cycle)
      [1034n, 1021n, "consequence"],
      [1021n, 1012n, "consequence"],
      // same-chain links carry NO direction and never collide with the DAG
      [1000n, 1034n, "same-chain"],
      [1000n, 1012n, "same-chain"],
      // a second independent chain
      [2000n, 2001n, "cause"],
      [2001n, 2002n, "cause"],
      [2000n, 2002n, "same-chain"],
      // cross-chain same-chain link (no causal edge, allowed)
      [1034n, 2002n, "same-chain"],
      // a fork: one cause, two effects
      [3000n, 3001n, "cause"],
      [3000n, 3002n, "cause"],
      // a join: two causes, one effect (a DAG, not a cycle)
      [3001n, 3003n, "cause"],
      [3002n, 3003n, "cause"],
      // a long chain (the guard is structural, never depth-based)
      [4000n, 4001n, "cause"],
      [4001n, 4002n, "cause"],
      [4002n, 4003n, "cause"],
      [4003n, 4004n, "cause"],
      // a fresh consequence pair on new nodes: edge 5001 -> 5000, acyclic
      [5000n, 5001n, "consequence"],
    ];
    expect(acyclic.length).toBe(20);
    for (const [from, to, kind] of acyclic) {
      index.addLink({ fromSeq: from, toSeq: to, kind });
    }
    expect(index.linkCount).toBe(20);
    expect(index.hasLink(1000n, 1012n, "cause")).toBe(true);
    expect(index.hasLink(1000n, 1012n, "consequence")).toBe(false);
    expect(index.hasLink(9999n, 10000n, "cause")).toBe(false);
  });

  it("rejects 100% of the 20 cycle fixtures with the named EVT-LINK-CYCLE/EVT-LINK-SELF errors (nothing is written)", () => {
    // the spine every fixture tries to close onto:
    //   100 -> 200 -> 300 -> 400   and   600 -> 500, 600 -> 700
    const build = (): CausalLinkIndex => {
      const index = new CausalLinkIndex();
      index.addLink({ fromSeq: 100n, toSeq: 200n, kind: "cause" });
      index.addLink({ fromSeq: 200n, toSeq: 300n, kind: "cause" });
      index.addLink({ fromSeq: 300n, toSeq: 400n, kind: "cause" });
      index.addLink({ fromSeq: 500n, toSeq: 600n, kind: "consequence" }); // edge 600 -> 500
      index.addLink({ fromSeq: 600n, toSeq: 700n, kind: "cause" }); // edge 600 -> 700
      return index;
    };
    const cycles: Array<{ from: bigint; to: bigint; kind: (typeof EVENT_LINK_KINDS)[number]; because: string }> = [
      // direct feedback onto the spine head (both orientations)
      { from: 400n, to: 100n, kind: "cause", because: "edge 400->100 closes the spine" },
      { from: 100n, to: 400n, kind: "consequence", because: "edge 400->100 via consequence orientation" },
      // transitive cycles (both orientations, two depths)
      { from: 300n, to: 100n, kind: "cause", because: "edge 300->100 (3-edge cycle)" },
      { from: 100n, to: 300n, kind: "consequence", because: "edge 300->100 via consequence orientation" },
      { from: 400n, to: 200n, kind: "cause", because: "edge 400->200 (3-edge cycle)" },
      { from: 200n, to: 400n, kind: "consequence", because: "edge 400->200 via consequence orientation" },
      { from: 400n, to: 300n, kind: "cause", because: "edge 400->300 (2-edge cycle)" },
      { from: 300n, to: 400n, kind: "consequence", because: "edge 400->300 via consequence orientation" },
      { from: 300n, to: 200n, kind: "cause", because: "edge 300->200 (2-edge cycle)" },
      { from: 200n, to: 300n, kind: "consequence", because: "edge 300->200 via consequence orientation" },
      // the consequence spine: edge 600->500 exists — closing 500<->600 cycles
      { from: 500n, to: 600n, kind: "cause", because: "edge 500->600 closes the 2-cycle" },
      { from: 600n, to: 500n, kind: "consequence", because: "edge 500->600 via consequence orientation" },
      // edge 600->700 exists — closing 700<->600 cycles
      { from: 700n, to: 600n, kind: "cause", because: "edge 700->600 closes the 2-cycle" },
      { from: 600n, to: 700n, kind: "consequence", because: "edge 700->600 via consequence orientation" },
      // self links across all 3 kinds (trivial cycles)
      { from: 100n, to: 100n, kind: "cause", because: "self cause" },
      { from: 100n, to: 100n, kind: "consequence", because: "self consequence" },
      { from: 100n, to: 100n, kind: "same-chain", because: "self same-chain" },
      // the mutual pair: the first edge lands, the second (reverse) is refused
      { from: 800n, to: 801n, kind: "cause", because: "mutual pair — second edge rejects below" },
      { from: 801n, to: 800n, kind: "cause", because: "mutual pair — the reverse edge" },
      // one more 2-edge cycle on the spine head
      { from: 200n, to: 100n, kind: "cause", because: "edge 200->100 closes the 2-edge cycle" },
    ];
    expect(cycles.length).toBe(20);
    let rejections = 0;
    for (const { from, to, kind, because } of cycles) {
      if (because === "mutual pair — second edge rejects below") {
        // both orders of the mutual pair reject their second edge
        const pairA = new CausalLinkIndex();
        pairA.addLink({ fromSeq: 800n, toSeq: 801n, kind: "cause" }); // accepted
        expect(() => pairA.addLink({ fromSeq: 801n, toSeq: 800n, kind: "cause" })).toThrow(/EVT-LINK-CYCLE/);
        expect(pairA.linkCount).toBe(1);
        const pairB = new CausalLinkIndex();
        pairB.addLink({ fromSeq: 801n, toSeq: 800n, kind: "cause" }); // accepted (the other order)
        expect(() => pairB.addLink({ fromSeq: 800n, toSeq: 801n, kind: "cause" })).toThrow(/EVT-LINK-CYCLE/);
        expect(pairB.linkCount).toBe(1);
        rejections += 2;
        continue;
      }
      if (because === "mutual pair — the reverse edge") {
        continue; // counted with its pair above
      }
      const index = build();
      expect(() => index.addLink({ fromSeq: from, toSeq: to, kind }), `${because} must reject`).toThrow(
        /EVT-LINK-CYCLE|EVT-LINK-SELF/,
      );
      expect(index.linkCount).toBe(5); // nothing was written
      rejections += 1;
    }
    expect(rejections).toBe(20); // 18 single-fixture + 2 mutual-pair rejections
  });

  it("rejects malformed links and duplicates with the named shape errors", () => {
    const index = new CausalLinkIndex();
    index.addLink({ fromSeq: 1n, toSeq: 2n, kind: "cause" });
    expect(() => index.addLink(null)).toThrow(/EVT-LINK-NOT-OBJECT/);
    expect(() => index.addLink({ fromSeq: 1n, toSeq: 2n, kind: "cause", note: "x" })).toThrow(/EVT-LINK-UNKNOWN-FIELD/);
    expect(() => index.addLink({ fromSeq: 1n, kind: "cause" })).toThrow(/EVT-LINK-MISSING-FIELD/);
    expect(() => index.addLink({ fromSeq: 0n, toSeq: 2n, kind: "cause" })).toThrow(/EVT-LINK-SEQ-RANGE/);
    expect(() => index.addLink({ fromSeq: 1n, toSeq: 2n, kind: "implies" as never })).toThrow(/EVT-LINK-KIND-UNKNOWN/);
    expect(() => index.addLink({ fromSeq: 1n, toSeq: 2n, kind: "cause" })).toThrow(/EVT-LINK-DUPLICATE/);
    expect(index.linkCount).toBe(1); // only the first link ever landed
  });

  it("property run (1000 cases): random edge sequences stay acyclic and every reverse directed link is refused", async () => {
    const edgeArbitrary = fc.record({
      from: fc.integer({ min: 1, max: 24 }),
      to: fc.integer({ min: 1, max: 24 }),
      kind: fc.constantFrom("cause" as const, "consequence" as const, "same-chain" as const),
    });
    const result = await runProperty(
      "evt-link-acyclic",
      fc.array(edgeArbitrary, { minLength: 0, maxLength: 40 }),
      (edges) => {
        const index = new CausalLinkIndex();
        let accepted = 0;
        for (const { from, to, kind } of edges) {
          if (from === to) {
            continue; // self links are the shape rejections covered above
          }
          const before = index.linkCount;
          try {
            index.addLink({ fromSeq: BigInt(from), toSeq: BigInt(to), kind });
            accepted += 1;
          } catch {
            // refused (duplicate or cycle) — never a partial write
          }
          if (index.linkCount > before + 1) {
            return false; // more than one write per accepted call is corruption
          }
        }
        // the DAG invariant, mechanically: the reverse of every accepted
        // cause/consequence link is ALWAYS refused (it closes a 2-cycle with
        // the original edge, or it is the very duplicate of an existing link)
        for (const link of index.links()) {
          if (link.kind === "same-chain") {
            continue;
          }
          try {
            index.addLink({ fromSeq: link.toSeq, toSeq: link.fromSeq, kind: link.kind });
            return false; // an accepted reverse means the graph has a cycle
          } catch {
            // expected: cycle or duplicate — nothing was written
          }
        }
        return index.linkCount === accepted;
      },
      { cases: 1000 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });
});
