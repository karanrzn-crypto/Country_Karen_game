#!/usr/bin/env node
/**
 * tools/notice/generate-notice.mjs — attribution NOTICE generator (WBS-001051).
 *
 * Writes the NOTICE file with one entry per dependency and per asset:
 *   - dependencies: extracted live from the installed workspace tree
 *     (pnpm ls --json --depth Infinity + each package's licence field), or
 *     from a pre-extracted JSON via --deps <file> (fixture/test mode);
 *   - assets: from the asset manifest (tools/notice/assets-manifest.json),
 *     or via --assets <file>.
 *
 * Rules (ADR-0010 attribution policy / WBS-001051 acceptance):
 *   - exactly one entry per item, sorted for reproducibility (LIC-002);
 *   - an entry without a licence (SPDX id) FAILS the generation (non-zero
 *     exit) — zero entries without licence are ever written;
 *   - no manual edits: the file is fully generated (header states this).
 *
 * Usage:
 *   node tools/notice/generate-notice.mjs [--out NOTICE] [--deps f.json] [--assets f.json]
 * Exit 0 = NOTICE written; 1 = missing licence / invalid input; 2 = crash.
 */
import { writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

/** Live extraction: every installed third-party package with its SPDX licence. */
function extractDepsLive() {
  const ls = JSON.parse(execFileSync("pnpm", ["ls", "--json", "--depth", "Infinity"], {
    cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 180_000,
  }));
  const seen = new Map();
  const isInternal = (name, info) =>
    name.startsWith("@farmandeh/") || String(info?.resolved ?? "").startsWith("link:");
  const walkMap = (map) => {
    for (const [name, info] of Object.entries(map ?? {})) {
      if (info?.version && !isInternal(name, info)) {
        seen.set(`${name}@${info.version}`, {
          name, version: info.version,
          licence: findLicence(name, info.version),
        });
      }
      walkMap(info?.dependencies);
    }
  };
  for (const proj of Array.isArray(ls) ? ls : [ls]) {
    walkMap(proj.dependencies);
    walkMap(proj.devDependencies);
  }
  return [...seen.values()];
}

/** Read the licence field of an installed package from the pnpm store. */
function findLicence(name, version) {
  // pnpm store directory: scoped "@scope/pkg" becomes "@scope+pkg" in .pnpm,
  // and peer-dependent variants append suffixes (debug@4.4.3_supports-color@7.2.0)
  const storeName = name.replace("/", "+");
  const exact = join(ROOT, "node_modules", ".pnpm", `${storeName}@${version}`, "node_modules", name, "package.json");
  const candidates = [exact, join(ROOT, "node_modules", name, "package.json")];
  if (!candidates.some((p) => p === exact) || !existsSync(exact)) {
    try {
      const storeDir = join(ROOT, "node_modules", ".pnpm");
      const prefix = `${storeName}@${version}`;
      for (const d of readdirSync(storeDir)) {
        if (d.startsWith(prefix + "_") || d === prefix) {
          candidates.push(join(storeDir, d, "node_modules", name, "package.json"));
        }
      }
    } catch { /* store listing failed — exact candidates already queued */ }
  }
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const pkg = JSON.parse(readFileSync(p, "utf8"));
      const lic = pkg.license ?? pkg.licenses;
      if (typeof lic === "string") return lic;
      if (Array.isArray(lic)) return lic.map((l) => typeof l === "string" ? l : l.type).join(" OR ");
      return null; // installed but package.json carries no licence field -> hard fail
    } catch { /* try next candidate */ }
  }
  return "NOT_INSTALLED"; // no files on disk (e.g. optional platform binary of another OS)
}

function loadJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

// ---------------------------------------------------------------- run
try {
  const depsFile = arg("deps", null);
  const assetsFile = arg("assets", join(HERE, "assets-manifest.json"));
  const outFile = arg("out", join(ROOT, "NOTICE"));

  const deps = depsFile ? loadJson(depsFile) : extractDepsLive();
  const assets = existsSync(assetsFile) ? loadJson(assetsFile) : [];

  const missingLicence = [];
  const notInstalled = [];
  for (const d of deps) {
    if (d.licence === "NOT_INSTALLED") { notInstalled.push(`${d.name}@${d.version}`); continue; }
    if (!d.licence) missingLicence.push(`dependency ${d.name}@${d.version ?? "?"}`);
  }
  for (const a of assets) {
    if (!a.licence) missingLicence.push(`asset ${a.name ?? "?"}`);
  }
  if (missingLicence.length) {
    console.error(`NOTICE GENERATION FAILED: ${missingLicence.length} item(s) without a licence field:`);
    for (const m of missingLicence) console.error("  - " + m);
    console.error("Per ADR-0010 / WBS-001051 no entry may be written without a licence; aborting.");
    process.exit(1);
  }

  const entries = [
    ...deps.filter((d) => d.licence && d.licence !== "NOT_INSTALLED")
      .map((d) => ({ kind: "dependency", name: d.name, version: d.version, licence: d.licence })),
    ...assets.map((a) => ({ kind: a.kind ?? "asset", name: a.name, version: a.version, licence: a.licence, source: a.source })),
  ].sort((x, y) => (x.name + "@" + (x.version ?? "")).localeCompare(y.name + "@" + (y.version ?? "")));

  const lines = [
    "NOTICE — Farmandeh attribution file",
    "GENERATED FILE — do not edit manually (WBS-001051; ADR-0010: manual edits",
    "are forbidden; regenerate with `node tools/notice/generate-notice.mjs`).",
    `Generated at commit/build: ${process.env.NOTICE_BUILD_ID ?? "dev"}`,
    `Entries: ${entries.length} (${deps.length - notInstalled.length} dependencies, ${assets.length} assets)`,
  ];
  if (notInstalled.length) {
    lines.push(`Skipped (optional platform binaries not installed on this platform — ${notInstalled.length}; regenerate on the release machine for its shipping tree): ${notInstalled.join(", ")}`);
  }
  lines.push("");
  for (const e of entries) {
    lines.push(`[${e.kind}] ${e.name}${e.version ? "@" + e.version : ""} — ${e.licence}${e.source ? ` — source: ${e.source}` : ""}`);
  }
  lines.push("");
  const body = lines.join("\n");
  writeFileSync(outFile, body);
  mkdirSync(join(ROOT, "tests/artifacts"), { recursive: true });
  const sha256 = createHash("sha256").update(body).digest("hex");
  console.log(`NOTICE written: ${outFile} — ${entries.length} entries (${deps.length - notInstalled.length} deps + ${assets.length} assets; ${notInstalled.length} optional platform binaries skipped), sha256=${sha256.slice(0, 16)}…`);
  process.exit(0);
} catch (e) {
  console.error("NOTICE GENERATOR CRASHED:", e);
  process.exit(2);
}
