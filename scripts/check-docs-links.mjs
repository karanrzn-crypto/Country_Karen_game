#!/usr/bin/env node
/**
 * scripts/check-docs-links.mjs — documentation tree link checker (WBS-001043).
 *
 * Scans every Markdown file under docs/ (plus the repo README) and verifies:
 *   1. relative file links (../x.md, ./x.md, x/y.md) resolve to existing files;
 *   2. anchors (#slug or file.md#slug) exist as a heading slug in the target
 *      file (GitHub-style slug: lowercase, spaces -> "-", punctuation stripped,
 *      Unicode letters preserved — Persian headings stay as-is);
 *   3. raw paths in backticks pointing at repo files (e.g. `docs/spec/FND.md`)
 *      resolve — only for paths that start with a known repo prefix
 *      (docs/, packages/, scripts/, tools/, apps/, spikes/, tests/);
 *   4. mailto: and http(s):// links are skipped (no network calls in this
 *      check; external liveness is the CI link-audit's job, not this rule).
 *
 * Exit codes: 0 = no broken links; 1 = broken links found; 2 = usage error.
 * Usage: node scripts/check-docs-links.mjs [--root <dir>]
 */
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";

const ROOT_IDX = process.argv.indexOf("--root");
const ROOT = resolve(ROOT_IDX >= 0 ? process.argv[ROOT_IDX + 1] : ".");
const DOC_DIRS = ["docs"];
const EXTRA_FILES = ["README.md"];

// ---------------------------------------------------------------- helpers
function walkMd(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walkMd(p, acc);
    else if (e.name.endsWith(".md")) acc.push(p);
  }
  return acc;
}

/** GitHub-style heading slug (Unicode-preserving). */
function slugify(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_[\]()~]/g, "")      // markdown emphasis residue
    .replace(/[^\p{L}\p{N}\s-]/gu, "") // strip punctuation, keep letters/digits (Unicode)
    .trim()
    .replace(/\s+/g, "-");
}

function headingSlugs(mdText) {
  const slugs = new Set();
  let inFence = false;
  for (const line of mdText.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = line.match(/^(#{1,6})\s+(.*)$/);
    if (m) {
      let h = m[2];
      // strip links to their text: [a](b) -> a
      h = h.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
      slugs.add(slugify(h));
    }
  }
  return slugs;
}

// ---------------------------------------------------------------- scan
const files = [];
for (const d of DOC_DIRS) {
  const abs = join(ROOT, d);
  if (existsSync(abs)) walkMd(abs, files);
}
for (const f of EXTRA_FILES) {
  const abs = join(ROOT, f);
  if (existsSync(abs)) files.push(abs);
}

// forward references: paths cited by frozen docs whose creating task has not
// run yet (scripts/doc-link-allowlist.json) — counted, never failed.
let allowlist = [];
try {
  allowlist = JSON.parse(readFileSync(join(ROOT, "scripts/doc-link-allowlist.json"), "utf8")).forward ?? [];
} catch { /* no allowlist file = strict mode */ }
const FORWARD = new Set(allowlist.map((e) => e.path));

const broken = [];
let forwardHits = 0;
const linkRe = /\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const repoPathRe = /`((?:docs|packages|scripts|tools|apps|spikes|tests)\/[A-Za-z0-9._\-/]+\.(?:md|json|ts|tsx|js|mjs|cjs|yml|yaml|sh|py))`/g;

let checked = 0;
for (const file of files) {
  const text = readFileSync(file, "utf8");
  const fileSlugs = headingSlugs(text);
  const rel = (p) => relative(ROOT, p);

  // 1+2. markdown links
  for (const [, , target] of text.matchAll(linkRe)) {
    if (/^(https?:|mailto:|data:)/.test(target)) continue; // external: skipped
    checked++;
    const [pathPart, anchor] = target.split("#");
    let targetFile = file;
    if (pathPart !== "") {
      targetFile = resolve(dirname(file), decodeURIComponent(pathPart));
      if (!existsSync(targetFile)) {
        broken.push(`${rel(file)}: missing file link -> ${target}`);
        continue;
      }
      if (statSync(targetFile).isDirectory()) {
        targetFile = join(targetFile, "README.md");
        if (!existsSync(targetFile)) {
          broken.push(`${rel(file)}: directory link without README -> ${target}`);
          continue;
        }
      }
    }
    if (anchor !== undefined && anchor !== "") {
      const slugs = targetFile === file ? fileSlugs : headingSlugs(readFileSync(targetFile, "utf8"));
      if (!slugs.has(slugify(decodeURIComponent(anchor)))) {
        broken.push(`${rel(file)}: missing anchor #${anchor} in ${rel(targetFile)}`);
      }
    }
  }

  // 3. raw repo paths in backticks
  for (const [, p] of text.matchAll(repoPathRe)) {
    checked++;
    if (FORWARD.has(p)) { forwardHits++; continue; }
    if (!existsSync(join(ROOT, p))) {
      broken.push(`${rel(file)}: backtick repo path does not exist -> ${p}`);
    }
  }
}

// ---------------------------------------------------------------- report
console.log(`doc link check: ${files.length} markdown files, ${checked} internal references checked (${forwardHits} known forward references, tracked in scripts/doc-link-allowlist.json)`);
if (broken.length) {
  console.error(`BROKEN LINKS: ${broken.length}`);
  for (const b of broken) console.error("  - " + b);
  process.exit(1);
}
console.log("doc link check: 0 broken links — PASS");
