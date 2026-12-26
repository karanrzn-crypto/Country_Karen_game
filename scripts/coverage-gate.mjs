/**
 * scripts/coverage-gate.mjs — pure coverage threshold gate (WBS-006031).
 *
 * Applies the per-package thresholds from build/ci/coverage.config.json
 * to a vitest json-summary report. Pure logic only (no IO) so
 * scripts/unit-coverage-gate.mjs can prove the gate on seeded summaries,
 * including the acceptance's injected low-coverage sample (1 of 1 fails).
 *
 * Gate semantics:
 *   - thresholds.packages["<package dir>"] = { lines, branches } — the
 *     gate fails when the measured value is BELOW the threshold
 *     (>= passes; a null threshold disables that metric);
 *   - packages with NO covered source files (empty shells at scaffold
 *     time) are skipped and listed as "skipped" — an empty package has
 *     nothing to cover yet, not a coverage failure;
 *   - every package found in the report gets a row — line and branch
 *     percentage per package, always (the report requirement).
 */
export const DEFAULT_METRICS = ["lines", "branches"];

/**
 * Map a source file path to its workspace member by LONGEST prefix match
 * ("packages/tools/perf/src/a.ts" -> "packages/tools/perf"; without the
 * member list a path regex cannot tell "src" from a package segment).
 * Coverage summaries carry ABSOLUTE paths — when `root` is given it is
 * stripped first; absolute paths outside root fall back to suffix matching.
 * Files under no known member are ignored (returned as null).
 */
export function memberOfFile(file, members, root = "") {
  let path = file;
  if (root && (path.startsWith(`${root}/`) || path === root)) {
    path = path.slice(root.length + 1);
  }
  let best = null;
  for (const member of members) {
    if (path === member || path.startsWith(`${member}/`) || file.endsWith(`/${member}`) || file.endsWith(`/${member}/`) || file === member) {
      if (best === null || member.length > best.length) best = member;
    }
  }
  return best;
}

/**
 * @param {Record<string, {lines: {pct: number, total: number, covered: number}, branches: {pct: number, total: number, covered: number}, functions: {pct: number, total: number, covered: number}, statements: {pct: number, total: number, covered: number}}>} summary
 *        vitest json-summary shape: path -> { lines/branches/functions/statements }
 * @param {{members?: string[], thresholds: {default: {lines: ?number, branches: ?number}, packages: Record<string, {lines: ?number, branches: ?number}>}}} config
 * @returns {{ok: boolean, rows: Array<{package: string, linesPct: number, branchesPct: number, files: number, skipped: boolean, failures: Array<{metric: string, actual: number, threshold: number}>}>}}
 */
export function applyCoverageThresholds(summary, config, root = "") {
  const thresholds = config?.thresholds ?? { default: {}, packages: {} };
  const packageThresholds = thresholds.packages ?? {};
  const defaultThresholds = thresholds.default ?? {};
  const members = config?.members ?? Object.keys(packageThresholds);

  // aggregate per workspace member: longest-prefix match, files counted
  const perMember = new Map();
  for (const [file, metrics] of Object.entries(summary)) {
    if (file === "total") continue; // the global row is not a package row
    const member = memberOfFile(file, members, root);
    if (member === null) continue;
    if (!perMember.has(member)) {
      perMember.set(member, { files: 0, linesTotal: 0, linesCovered: 0, branchesTotal: 0, branchesCovered: 0, sourceFiles: 0 });
    }
    const entry = perMember.get(member);
    entry.files += 1;
    // a file with 0 coverable statements (type-only shells) is not a source file
    if ((metrics.statements?.total ?? 0) > 0) {
      entry.sourceFiles += 1;
      entry.linesTotal += metrics.lines?.total ?? 0;
      entry.linesCovered += metrics.lines?.covered ?? 0;
      entry.branchesTotal += metrics.branches?.total ?? 0;
      entry.branchesCovered += metrics.branches?.covered ?? 0;
    }
  }

  const rows = [];
  for (const [member, entry] of [...perMember.entries()].sort()) {
    const threshold = packageThresholds[member] ?? defaultThresholds;
    const skipped = entry.sourceFiles === 0;
    const linesPct = entry.linesTotal > 0 ? (entry.linesCovered / entry.linesTotal) * 100 : null;
    const branchesPct = entry.branchesTotal > 0 ? (entry.branchesCovered / entry.branchesTotal) * 100 : null;

    const failures = [];
    if (!skipped) {
      for (const metric of DEFAULT_METRICS) {
        const limit = threshold?.[metric] ?? null;
        if (limit === null || limit === undefined) continue;
        const actual = metric === "lines" ? linesPct : branchesPct;
        if (actual === null || actual < limit) {
          failures.push({ metric, actual: actual ?? 0, threshold: limit });
        }
      }
    }
    rows.push({
      package: member,
      linesPct: linesPct === null ? 0 : Number(linesPct.toFixed(2)),
      branchesPct: branchesPct === null ? 0 : Number(branchesPct.toFixed(2)),
      files: entry.files,
      skipped,
      failures,
    });
  }
  return { ok: rows.every((row) => row.failures.length === 0), rows };
}

/** Human-readable table of the gate result (the "text" part of the report). */
export function formatCoverageReport(result) {
  const lines = [
    "coverage gate (WBS-006031): line and branch percentage per package",
    "package                              lines%  branch%  verdict",
    "-------------------------------------------------------------------",
  ];
  for (const row of result.rows) {
    const verdict = row.skipped
      ? "skipped (no covered source files yet)"
      : row.failures.length === 0
        ? "PASS"
        : `FAIL — ${row.failures.map((f) => `${f.metric} ${f.actual.toFixed(1)}% < ${f.threshold}%`).join("; ")}`;
    lines.push(
      `${row.package.padEnd(36)} ${String(row.linesPct.toFixed(1)).padStart(6)} ${String(row.branchesPct.toFixed(1)).padStart(8)}  ${verdict}`,
    );
  }
  if (result.rows.length === 0) lines.push("(no source files were covered by the run)");
  lines.push(result.ok ? "coverage gate: PASS" : "coverage gate: FAIL");
  return lines.join("\n");
}
