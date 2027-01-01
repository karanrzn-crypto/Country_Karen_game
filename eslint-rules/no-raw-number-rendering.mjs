/**
 * eslint-rules/no-raw-number-rendering.mjs — LINT-UIX-RAW-NUMBER
 * (WBS-038061 acceptance: "lint finds 0 raw number renderings in
 * components"; the Consistency rule of docs/spec/UIX.md — every number a
 * component renders flows through the formatter module, so grouping,
 * decimal separators, units and GAU labels are uniform everywhere).
 *
 * Forbidden construct: a JSX expression container IN CHILDREN POSITION
 * whose expression renders a number WITHOUT the formatter module. The
 * syntactic trip wires (the babel parser is not type-aware — the rule
 * catches the constructs that are UNAMBIGUOUSLY numeric on the syntax
 * tree alone, and every one of them is a raw rendering by construction):
 *
 *   1. a NumericLiteral anywhere inside the rendered expression
 *      (e.g. {5}, {count * 2});
 *   2. a number-formatting member call that BYPASSES the project
 *      formatter: .toFixed / .toPrecision / .toExponential /
 *      .toLocaleString (e.g. {gdp.toFixed(1)});
 *   3. a numeric library call: Math.* / Number.* / parseInt / parseFloat
 *      (e.g. {Math.round(pop)});
 *   4. an arithmetic BinaryExpression: * / % ** always (numeric by
 *      definition), + - when either side carries a numeric construct of
 *      this list (e.g. {total + 1}, {x / 30});
 *   5. the same constructs inside the interpolations of a template
 *      literal or the branches of a conditional/logical expression
 *      (e.g. {cond ? n * 2 : "—"}).
 *
 * Deliberately NOT flagged (documented scope): bare identifiers / member
 * expressions ({count}) — the syntax tree cannot prove the value is a
 * number; those flow through the formatter by review discipline and the
 * approved-pattern fixture. Attribute containers (width={5}) are props,
 * not renderings — only children-position containers are checked.
 *
 * The rule is scoped by eslint.config.js to the ui package's tsx sources
 * plus the seeded fixtures (packages/ui/fixtures/lint/raw-number-*.fixture.tsx,
 * asserted by scripts/test-lint-rules.mjs with ignore:false).
 */

/** The number-formatting member calls that bypass the project formatter. */
const BANNED_MEMBER_CALLS = new Set(["toFixed", "toPrecision", "toExponential", "toLocaleString"]);

/** The numeric library objects whose every call yields a number. */
const NUMERIC_OBJECTS = new Set(["Math", "Number"]);

/** The numeric bare functions. */
const NUMERIC_FUNCTIONS = new Set(["parseInt", "parseFloat"]);

/** Binary operators that are numeric regardless of operand types. */
const ALWAYS_NUMERIC_OPERATORS = new Set(["*", "/", "%", "**"]);

/** Does this node carry an unambiguously numeric construct? (recursive) */
function carriesNumericConstruct(node) {
  if (node === null || node === undefined) return false;
  switch (node.type) {
    case "NumericLiteral":
      return true;
    case "CallExpression": {
      const callee = node.callee;
      if (callee !== null && callee !== undefined) {
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.type === "Identifier"
        ) {
          if (BANNED_MEMBER_CALLS.has(callee.property.name)) return true;
          if (
            callee.object.type === "Identifier" &&
            NUMERIC_OBJECTS.has(callee.object.name)
          ) {
            return true;
          }
        }
        if (callee.type === "Identifier" && NUMERIC_FUNCTIONS.has(callee.name)) return true;
      }
      return node.arguments.some((arg) => carriesNumericConstruct(arg));
    }
    case "BinaryExpression": {
      if (ALWAYS_NUMERIC_OPERATORS.has(node.operator)) return true;
      if (node.operator === "+" || node.operator === "-") {
        return carriesNumericConstruct(node.left) || carriesNumericConstruct(node.right);
      }
      return false;
    }
    case "UnaryExpression":
    case "UpdateExpression":
      if (node.operator === "-" || node.operator === "+" || node.operator === "++" || node.operator === "--") {
        return carriesNumericConstruct(node.argument);
      }
      return false;
    case "ConditionalExpression":
      return (
        carriesNumericConstruct(node.test) ||
        carriesNumericConstruct(node.consequent) ||
        carriesNumericConstruct(node.alternate)
      );
    case "LogicalExpression":
      return carriesNumericConstruct(node.left) || carriesNumericConstruct(node.right);
    case "TemplateLiteral":
      return node.expressions.some((expr) => carriesNumericConstruct(expr));
    case "TSNonNullExpression":
      return carriesNumericConstruct(node.expression);
    case "ChainExpression":
      return carriesNumericConstruct(node.expression);
    default:
      return false;
  }
}

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Forbid raw number renderings in React components (UIX#Consistency via the formatter module; WBS-038061)",
    },
    schema: [],
    messages: {
      rawNumber:
        "LINT-UIX-RAW-NUMBER (WBS-038061): raw number renderings are forbidden in components — route every number through the formatter module (packages/ui/src/format) so grouping, separators, units and GAU labels stay uniform (UIX#Consistency).",
    },
  },
  create(context) {
    return {
      JSXExpressionContainer(node) {
        // children position only: attribute containers are props, not
        // renderings (the container's parent is a JSXAttribute there).
        const parent = node.parent;
        if (parent === null || parent === undefined || parent.type !== "JSXElement") return;
        if (carriesNumericConstruct(node.expression)) {
          context.report({ node, messageId: "rawNumber" });
        }
      },
    };
  },
};
