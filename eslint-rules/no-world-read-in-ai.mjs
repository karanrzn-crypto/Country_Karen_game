/**
 * eslint-rules/no-world-read-in-ai.mjs — LINT-AIC-WORLD-READ
 * (WBS-034040, AIC#fairness contract, AUTO-040).
 *
 * Forbidden construct: an import (or re-export) of a world-state module
 * from inside the ai package. AI reads external facts ONLY through the
 * KNW view API (knowledge/index.ts), own-country truth through the KRN
 * owner-truth views, and changes the world ONLY through the Command Bus
 * (kernel/commands/bus.ts) — the banned shortcuts ("omniscient map",
 * "magic resources", "hidden modifier", raw-store bypasses) are tripped
 * statically here on the module specifier, in EVERY import form:
 * named, default, namespace and side-effect imports, plus re-exports.
 *
 * The banned modules (specifier suffix match, .ts optional):
 *   kernel/soa           — the raw SoA column allocator (world truth)
 *   kernel/registry      — the world EntityStore; the module's pure
 *                          id/index utilities (StableIdAllocator,
 *                          DenseIndexRegistry) stay importable BY NAME —
 *                          the AI's own table engine builds on them
 *                          (WBS-034027: "NOT the kernel EntityStore").
 *                          A namespace/default/side-effect import still
 *                          reports (it reaches EntityStore too).
 *   kernel/ledger/**     — the commodity/money/population truth ledger
 *   kernel/modifiers/**  — the registered-modifier engine
 *   kernel/views/**      — the full view-model snapshot builder
 *   kernel/api(/**)      — the kernel public facade (its queries group
 *                          hands out raw store rows / ledger balances —
 *                          the Worker host's surface, not AI's)
 *   knowledge/store      — the raw KNW store (bypasses the view
 *                          contract: staleness/visibility/no-leak)
 *
 * The rule is scoped by eslint.config.js to packages/sim-core/src/ai/**
 * plus the seeded mutation fixtures (asserted by
 * packages/sim-core/tests/ai/no-world-read.test.ts with ignore:false).
 */

/** The registry module's importable-by-name utilities (the allowlist). */
const REGISTRY_ALLOWED_NAMES = new Set(["StableIdAllocator", "DenseIndexRegistry"]);

/** One [matcher, messageId] pair per banned module family. */
const BANNED = [
  { re: /(^|\/)kernel\/soa(\.ts)?$/, messageId: "worldRead" },
  { re: /(^|\/)kernel\/ledger\//, messageId: "worldRead" },
  { re: /(^|\/)kernel\/modifiers\//, messageId: "worldRead" },
  { re: /(^|\/)kernel\/views\//, messageId: "worldRead" },
  { re: /(^|\/)kernel\/api(\.ts)?$/, messageId: "worldRead" },
  { re: /(^|\/)kernel\/api\//, messageId: "worldRead" },
  { re: /(^|\/)knowledge\/store(\.ts)?$/, messageId: "worldRead" },
  { re: /(^|\/)kernel\/registry(\.ts)?$/, messageId: "worldReadRegistry" },
];

/** Does the import/export source specifier hit a banned module? */
function matchBanned(specifier) {
  for (const entry of BANNED) {
    if (entry.re.test(specifier)) return entry;
  }
  return null;
}

/** The names a declaration's specifiers import (null for namespace/default/side-effect forms). */
function importedNames(declaration) {
  if (declaration.specifiers === undefined || declaration.specifiers.length === 0) return null;
  const names = [];
  for (const spec of declaration.specifiers) {
    if (spec.type === "ImportNamespaceSpecifier" || spec.type === "ImportDefaultSpecifier") return null;
    if (spec.type === "ImportSpecifier") {
      names.push(spec.imported === undefined ? spec.local.name : String(spec.imported.name ?? spec.imported.value));
    } else if (spec.type === "ExportSpecifier") {
      names.push(String(spec.local.name ?? spec.local.value));
    } else {
      return null;
    }
  }
  return names;
}

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Forbid world-state module imports inside the ai package (AIC#fairness — KNW views + owner-truth + Command Bus are the only paths; WBS-034040)",
    },
    schema: [],
    messages: {
      worldRead:
        "LINT-AIC-WORLD-READ (WBS-034040): direct world-state imports are forbidden in the ai package (AIC#fairness) — read external facts through the KNW view API (knowledge/index.ts), own-country truth through the KRN owner-truth views, and change the world only through the Command Bus (kernel/commands/bus.ts).",
      worldReadRegistry:
        "LINT-AIC-WORLD-READ (WBS-034040): the kernel EntityStore (world entity truth) is forbidden in the ai package (AIC#fairness) — only the id/index utilities (StableIdAllocator, DenseIndexRegistry) are importable from this module by name; read world facts through the KNW view API instead.",
    },
  },
  create(context) {
    const check = (node) => {
      if (node.source === null || node.source === undefined) return;
      const entry = matchBanned(node.source.value);
      if (entry === null) return;
      if (entry.messageId === "worldReadRegistry") {
        // The registry allowlist: ONLY whitelisted named imports pass.
        const names = importedNames(node);
        if (names !== null && names.every((n) => REGISTRY_ALLOWED_NAMES.has(n))) return;
      }
      context.report({ node: node.source, messageId: entry.messageId });
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
    };
  },
};
