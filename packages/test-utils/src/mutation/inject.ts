/**
 * packages/test-utils/src/mutation/inject.ts — mutation sanity injector for
 * seeded order-dependent defects (WBS-006029, risk H).
 *
 * Purpose: a test harness that never fails is not evidence. The injector
 * produces DEFECT VARIANTS of an ordered-update pipeline (the class of bug
 * this whole test strategy exists to catch: order-dependent updates, double
 * application, dropped elements) so the attached test can prove it DETECTS
 * each one. The reference (unmodified) pipeline must keep passing.
 *
 * ISOLATION (independently reviewed, P03-RV-2): injected variants exist only
 * inside test code. test-utils is a dev-only leaf of the ADR-0002 matrix —
 * dependency-cruiser MONO-E rules forbid every product package from
 * importing it, so nothing here can reach the sim build.
 */

/** Ordered-update pipeline: apply `update` to each state element in order. */
export type ApplyAll<S> = (states: S[], update: (state: S, index: number) => S) => S[];

/** One named defect variant. */
export interface MutationVariant {
  /** Stable id, e.g. "reverse-order". */
  id: string;
  /** What the defect does — for the failure report and the review record. */
  description: string;
  /** Wraps a correct pipeline into the defective one. */
  wrap: (apply: ApplyAll<never>) => ApplyAll<never>;
}

function identity<S>(apply: ApplyAll<S>): ApplyAll<S> {
  return apply;
}

/**
 * The 10 defect variants. Each `wrap` transforms a CORRECT ordered pipeline
 * into a defective one; none of them generate randomness (the defects are
 * structural, so they are 100% reproducible).
 */
export const MUTATION_VARIANTS: readonly MutationVariant[] = [
  {
    id: "reverse-order",
    description: "applies updates in reverse index order (order-dependent accumulation drifts)",
    wrap: (apply) => (states, update) => {
      const reversed = [...states].reverse();
      return apply(reversed, update).reverse();
    },
  },
  {
    id: "skip-first",
    description: "drops the first element's update (element stays stale)",
    wrap: (apply) => (states, update) => {
      if (states.length === 0) return apply(states, update);
      const [head, ...rest] = states;
      const updatedTail = apply(rest, (state, index) => update(state, index + 1));
      return head === undefined ? updatedTail : [head, ...updatedTail];
    },
  },
  {
    id: "skip-last",
    description: "drops the last element's update (element stays stale)",
    wrap: (apply) => (states, update) => {
      if (states.length === 0) return apply(states, update);
      const head = states.slice(0, -1);
      const tail = states[states.length - 1];
      const updatedHead = apply(head, update);
      return tail === undefined ? updatedHead : [...updatedHead, tail];
    },
  },
  {
    id: "double-apply-first",
    description: "applies the update twice to the first element (double consumption)",
    wrap: (apply) => (states, update) => {
      const once = apply(states, update);
      if (once.length === 0) return once;
      const [head, ...rest] = once;
      if (head === undefined) return once;
      return [update(update(head, 0), 0), ...rest];
    },
  },
  {
    id: "double-apply-last",
    description: "applies the update twice to the last element (double consumption)",
    wrap: (apply) => (states, update) => {
      const once = apply(states, update);
      if (once.length === 0) return once;
      const head = once.slice(0, -1);
      const tail = once[once.length - 1];
      if (tail === undefined) return once;
      return [...head, update(update(tail, once.length - 1), once.length - 1)];
    },
  },
  {
    id: "drop-middle",
    description: "removes the middle element from the result set (a lost entity)",
    wrap: (apply) => (states, update) => {
      const once = apply(states, update);
      if (once.length < 3) return once;
      const middle = Math.floor(once.length / 2);
      return once.filter((_, index) => index !== middle);
    },
  },
  {
    id: "duplicate-middle",
    description: "duplicates the middle element in the result (a double-counted entity)",
    wrap: (apply) => (states, update) => {
      const once = apply(states, update);
      if (once.length === 0) return once;
      const middle = Math.floor(once.length / 2);
      const middleValue = once[middle];
      if (middleValue === undefined) return once;
      return [...once.slice(0, middle), middleValue, ...once.slice(middle)];
    },
  },
  {
    id: "swap-adjacent-pairs",
    description: "swaps every adjacent pair of results (mis-assigned updates)",
    wrap: (apply) => (states, update) => {
      const once = apply(states, update);
      const out = [...once];
      for (let i = 0; i + 1 < out.length; i += 2) {
        const a = out[i];
        const b = out[i + 1];
        if (a !== undefined && b !== undefined) {
          out[i] = b;
          out[i + 1] = a;
        }
      }
      return out;
    },
  },
  {
    id: "shifted-index",
    description: "passes index+1 to every update call (index-dependent updates compute wrong values)",
    wrap: (apply) => (states, update) => apply(states, (state, index) => update(state, index + 1)),
  },
  {
    id: "off-by-one-end",
    description: "stops the pipeline one element early (the last element is LOST from the result)",
    wrap: (apply) => (states, update) => apply(states.slice(0, -1), update),
  },
] as const;

/** Thrown when an unknown mutation id is requested. */
export class UnknownMutationError extends Error {
  constructor(id: string) {
    super(`UnknownMutationError: no mutation variant "${id}" (see MUTATION_VARIANTS)`);
    this.name = "UnknownMutationError";
  }
}

/**
 * Inject a named defect variant into a correct ordered-update pipeline.
 * The returned function is the DEFECTED pipeline — use it in tests only.
 */
export function injectMutation<S>(base: ApplyAll<S>, mutationId: string): ApplyAll<S> {
  const variant = MUTATION_VARIANTS.find((v) => v.id === mutationId);
  if (!variant) throw new UnknownMutationError(mutationId);
  // The double cast is the point: a correct pipeline becomes a defective
  // one. The variant wraps the generic shape structurally; S only lives in
  // the caller's signature.
  const wrapped = variant.wrap(base as unknown as ApplyAll<never>);
  return identity<S>(wrapped as unknown as ApplyAll<S>);
}

/** The reference (correct) pipeline — canonical in-order update, no defects. */
export const referencePipeline: ApplyAll<unknown> = (states, update) =>
  states.map((state, index) => update(state, index));

/**
 * List the available mutation ids (for catalogue output and reviews).
 * Exactly 10 — the attached test asserts this count.
 */
export function mutationIds(): string[] {
  return MUTATION_VARIANTS.map((v) => v.id);
}
