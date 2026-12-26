/**
 * eslint-rules/no-unordered-collection-iteration.mjs — LINT-DET-ORDER
 * (WBS-002034, ADR-0004 DET-R2, KRN determinism dead-ends).
 *
 * Forbidden construct: ITERATION over a Map or Set (for...of, spread,
 * Array.from, .forEach, .entries()/.keys()/.values()) inside the
 * simulation core. JS specifies insertion-order iteration, but the
 * INSERTION ORDER is a hidden function of the write history — the kernel
 * contract is ascending-stable-id order over the stores (WBS-002021) and
 * point-lookup Maps (KRN "point-lookup only" convention).
 *
 * Detection (scope-insensitive name tracking — no type info needed):
 * names bound to `new Map(...)` / `new Set(...)` via variable
 * declarators, class property definitions or plain assignments, plus
 * `this.<prop>` for tracked class properties, plus inline `new Map/Set`
 * expressions. The rule flags every iteration construct whose iterated
 * value resolves to a tracked name.
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description: "Forbid Map/Set iteration in the simulation core (deterministic order contract, ADR-0004 DET-R2)",
    },
    schema: [],
    messages: {
      unorderedIteration:
        "LINT-DET-ORDER (WBS-002034, ADR-0004 DET-R2): iterating a Map/Set is forbidden in the simulation core — insertion order is a hidden dependency; use the ordered stores (ascending stable-id order) or point lookups.",
    },
  },
  create(context) {
    /** variable names bound to new Map/Set. */
    const trackedNames = new Set();
    /** class property names bound to new Map/Set (this.<prop>). */
    const trackedProps = new Set();

    const isMapOrSetCallee = (node) =>
      node !== null && typeof node === "object" &&
      node.type === "Identifier" && (node.name === "Map" || node.name === "Set");

    const isNewMapOrSet = (node) =>
      node !== null && typeof node === "object" &&
      node.type === "NewExpression" && isMapOrSetCallee(node.callee);

    const trackTarget = (node) => {
      if (node === null || typeof node !== "object") return;
      if (node.type === "Identifier") {
        trackedNames.add(node.name);
        return;
      }
      if (node.type === "MemberExpression" && node.object.type === "ThisExpression" && !node.computed) {
        trackedProps.add(node.property.name);
      }
    };

    /** Does this node READ a tracked Map/Set value? */
    const readsTracked = (node) => {
      if (node === null || typeof node !== "object") return false;
      if (node.type === "Identifier") return trackedNames.has(node.name);
      if (isNewMapOrSet(node)) return true;
      if (node.type === "MemberExpression" && node.object.type === "ThisExpression" && !node.computed) {
        return trackedProps.has(node.property.name);
      }
      // <tracked>.entries() / .keys() / .values() — the iteration views
      if (
        node.type === "CallExpression" &&
        node.callee.type === "MemberExpression" &&
        !node.callee.computed &&
        ["entries", "keys", "values"].includes(node.callee.property.name)
      ) {
        return readsTracked(node.callee.object);
      }
      return false;
    };

    const report = (node) => {
      context.report({ node, messageId: "unorderedIteration" });
    };

    return {
      // ---- tracking: names bound to new Map/Set ----
      VariableDeclarator(node) {
        if (isNewMapOrSet(node.init)) trackTarget(node.id);
      },
      PropertyDefinition(node) {
        // class fields (this.<prop>) — track under the property table
        if (
          isNewMapOrSet(node.value) &&
          !node.computed &&
          node.key !== null && typeof node.key === "object" &&
          node.key.type === "Identifier"
        ) {
          trackedProps.add(node.key.name);
        }
      },
      AssignmentExpression(node) {
        if (isNewMapOrSet(node.right)) trackTarget(node.left);
      },
      // ---- violations: iteration constructs ----
      ForOfStatement(node) {
        if (readsTracked(node.right)) report(node.right);
      },
      SpreadElement(node) {
        if (readsTracked(node.argument)) report(node.argument);
      },
      CallExpression(node) {
        // <tracked>.forEach(...)
        if (
          node.callee.type === "MemberExpression" &&
          !node.callee.computed &&
          node.callee.property.name === "forEach" &&
          readsTracked(node.callee.object)
        ) {
          report(node.callee.object);
          return;
        }
        // Array.from(<tracked>)
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "Array.from" &&
          node.arguments.length >= 1 &&
          readsTracked(node.arguments[0])
        ) {
          report(node.arguments[0]);
        }
      },
    };
  },
};
