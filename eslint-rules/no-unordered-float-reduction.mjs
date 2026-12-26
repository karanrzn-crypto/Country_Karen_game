/**
 * eslint-rules/no-unordered-float-reduction.mjs — LINT-DET-ORDER
 * (WBS-002034, ADR-0004 DET-R2, KRN determinism dead-ends).
 *
 * Forbidden construct: an unordered floating reduction — `.reduce()`
 * whose callback combines the accumulator and the current element with
 * `+` or `*` (e.g. `values.reduce((acc, v) => acc + v, 0)`). The result
 * of a float summation is a function of the ORDER of the operands; a
 * bare .reduce silently depends on the array's construction order. The
 * kernel contract is canonical-order reductions: sort into the canonical
 * (value, id) order or walk a declared-order store with an explicit loop
 * (see kernel/modifiers/aggregate.ts — the reference pattern).
 *
 * The rule is uniform over + and * and fires regardless of the element
 * type (integer sums are exact and commutative, but the sim-core
 * convention is ONE reduction pattern — explicit ordered loops).
 */
export default {
  meta: {
    type: "problem",
    docs: {
      description: "Forbid unordered floating reductions (.reduce with +/*) in the simulation core (ADR-0004 DET-R2)",
    },
    schema: [],
    messages: {
      unorderedReduction:
        "LINT-DET-ORDER (WBS-002034, ADR-0004 DET-R2): unordered floating reductions are forbidden in the simulation core — .reduce with + or * makes the result depend on the array's construction order; reduce in canonical (value, id) order with an explicit loop.",
    },
  },
  create(context) {
    /** Collect the identifier names an expression reads (depth 2). */
    const identifierNamesIn = (node, out) => {
      if (node === null || typeof node !== "object") return;
      if (node.type === "Identifier") {
        out.add(node.name);
        return;
      }
      for (const key of ["left", "right", "object", "argument", "callee", "property"]) {
        if (node[key] !== null && typeof node[key] === "object") {
          identifierNamesIn(node[key], out);
        }
      }
    };

    /** Is this function body a bare acc<op>cur / cur<op>acc reduction? */
    const isSumOrProductBody = (fnNode) => {
      const params = fnNode.params
        .filter((p) => p.type === "Identifier")
        .map((p) => p.name);
      if (params.length < 2) return false;
      const [accName, curName] = params;
      let expr = fnNode.body;
      if (expr !== null && expr.type === "BlockStatement") {
        // function body: last return statement's argument
        let returned = null;
        for (const stmt of expr.body) {
          if (stmt.type === "ReturnStatement") returned = stmt.argument;
        }
        if (returned === null) return false;
        expr = returned;
      }
      if (expr === null || expr.type !== "BinaryExpression") return false;
      if (expr.operator !== "+" && expr.operator !== "*") return false;
      const names = new Set();
      identifierNamesIn(expr, names);
      return names.has(accName) && names.has(curName);
    };

    return {
      CallExpression(node) {
        if (
          node.callee.type !== "MemberExpression" ||
          node.callee.computed ||
          node.callee.property.name !== "reduce"
        ) {
          return;
        }
        const callback = node.arguments[0];
        if (
          callback !== undefined &&
          (callback.type === "ArrowFunctionExpression" || callback.type === "FunctionExpression") &&
          isSumOrProductBody(callback)
        ) {
          context.report({ node: node.callee, messageId: "unorderedReduction" });
        }
      },
    };
  },
};
