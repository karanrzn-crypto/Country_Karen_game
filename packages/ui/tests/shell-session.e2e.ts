/**
 * packages/ui/tests/shell-session.e2e.ts — the DRIVER of the WBS-038039
 * shell session (the acceptance evidence; node-executable:
 * `node packages/ui/tests/shell-session.e2e.ts`).
 *
 * What it drives: the session page (apps/desktop/scripts/shell-session.html
 * + the esbuild bundle of shell-session-entry.tsx — the REAL React 19
 * shell component over the pure layout model with the real loaded English
 * catalogue) through the acceptance script:
 *
 *   1. SIZE PASSES   — the page loads at each required window size
 *                      (1280x720, then 1920x1080) and the region boxes
 *                      are read back from the LIVE DOM;
 *   2. THE CHECKS    — the named acceptance rows, measured on the real
 *                      rendered DOM:
 *                        five-regions         exactly 5 regions rendered;
 *                        zero-overlaps        0 overlapping region pairs;
 *                        map-dominance-70     the map region holds
 *                                             >= 70% of the window area
 *                                             in the DEFAULT layout;
 *                        dom-equals-model     every region's DOM box
 *                                             equals the pure model's
 *                                             logical box (the CSS
 *                                             logical-property lock);
 *   3. EXTRAS        — the collapse toggle (the real React state path:
 *                      the collapsed dock shrinks to its 44px rail, the
 *                      map share only grows, still 0 overlaps) and the
 *                      RTL mirroring row (direction=rtl: the docks swap
 *                      inline positions, the map box is IDENTICAL — the
 *                      UIX#I18n rule-7 direction-independence);
 *   4. SCREENSHOTS   — one full-viewport PNG per size, sha256 + bytes
 *                      recorded;
 *   5. VERDICT       — the 5-field report lands in
 *                      packages/ui/tests/artifacts/shell-session/
 *                      (session.json + shots/<size>.png).
 *
 * SELF-CONTAINED BROWSER PORT (the zoom-identity precedent): the shared
 * spike driver is DOM-shaped and outside every type-checked scope, so
 * this driver carries a minimal local port of the same helpers — same
 * no-store static server, same honest environment rules (the artifact
 * records the real headless Chromium engine string).
 *
 * Environment honesty: this sandbox runs headless Chromium (software
 * rendering is irrelevant for this DOM-only session — no WebGL context is
 * created); the artifact's environment field records the real engine.
 */
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { cpus, totalmem } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

// playwright is a global tool (not a project dependency): resolve from the
// global npm root so the pinned project deps stay exactly the decision set.
const requireG = createRequire(import.meta.url);
const { chromium } = requireG("/home/z/.npm-global/lib/node_modules/playwright/index.js") as {
  chromium: { launch(options: Record<string, unknown>): Promise<BrowserLike> };
};

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const ARTIFACT_DIR = join(REPO_ROOT, "packages", "ui", "tests", "artifacts", "shell-session");
const SHOTS_DIR = join(ARTIFACT_DIR, "shots");
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SIZES: ReadonlyArray<{ width: number; height: number }> = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
];
const SCENARIO_ID =
  "UIX-SHELL-SESSION-v1 (the real React 19 shell over the pure 5-region layout model, the loaded English catalogue, 2 window sizes, DOM-vs-model lock, collapse + RTL mirroring rows, full-viewport screenshot set)";

// ---- the minimal browser port (same rules as the zoom-identity driver) ----

const LAUNCH_FLAGS = ["--no-sandbox", "--disable-dev-shm-usage"];

interface BrowserLike {
  newContext(options: Record<string, unknown>): Promise<ContextLike>;
  close(): Promise<void>;
}
interface ContextLike {
  newPage(): Promise<PageLike>;
}
interface PageLike {
  goto(url: string, options: Record<string, unknown>): Promise<unknown>;
  on(event: string, handler: (payload: unknown) => void): void;
  evaluate<T>(fn: string): Promise<T>;
  screenshot(options: Record<string, unknown>): Promise<Buffer>;
}

const GET_READY = "(() => { const s = globalThis.__shellSession; return s ? s.ready === true : false; })()";
const GET_BOOT_ERROR = "(() => { const s = globalThis.__shellSession; return s ? s.bootError : null; })()";
const CALL_MEASURE = "(() => { const s = globalThis.__shellSession; return s ? s.measure() : null; })()";
const CALL_TOGGLE_LEFT = "(() => { const s = globalThis.__shellSession; if (s) s.toggleLeft(); return true; })()";
const CALL_SET_DIR = "((d) => { const s = globalThis.__shellSession; if (s) s.setDirection(d); return true; })";
const ENGINE_PROBE = "(() => { const n = globalThis.navigator; return n ? String(n.userAgent) : 'unknown'; })()";

async function startServer(): Promise<{ port: number; stop: () => Promise<void> }> {
  const MIME: Record<string, string> = {
    ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
    ".html": "text/html", ".json": "application/json",
  };
  const server: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
      if (p.includes("..")) { res.writeHead(403); res.end(); return; }
      const abs = join(REPO_ROOT, p);
      if (!abs.startsWith(REPO_ROOT)) { res.writeHead(403); res.end(); return; }
      const body = await readFile(abs);
      res.writeHead(200, {
        "content-type": MIME[extname(abs)] ?? "application/octet-stream",
        "cache-control": "no-store",
        "cross-origin-resource-policy": "same-origin",
        "cross-origin-opener-policy": "same-origin",
      });
      res.end(body);
    } catch {
      res.writeHead(404); res.end("not found");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return { port, stop: () => new Promise((r) => server.close(() => r())) };
}

async function openPage(
  browser: BrowserLike,
  port: number,
  path: string,
  width: number,
  height: number,
): Promise<{ page: PageLike; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: unknown) => errors.push(`pageerror: ${String((e as { message?: string })?.message ?? e)}`));
  page.on("crash", () => errors.push("pageerror: PAGE CRASHED (renderer oom?)"));
  page.on("console", (m: unknown) => {
    const msg = m as { type?: () => string; text?: () => string };
    if (msg.type?.() === "error") errors.push(`console: ${String(msg.text?.())}`);
  });
  await page.goto(`http://127.0.0.1:${String(port)}${path}`, { waitUntil: "load", timeout: 60_000 });
  return { page, errors };
}

/** Real browser environment for the artifact (honest, no assumptions). */
async function browserEnvironment(page: PageLike): Promise<Record<string, string>> {
  const userAgent = await page.evaluate<string>(ENGINE_PROBE);
  let buildId = "unknown";
  try { buildId = execSync("git rev-parse --short HEAD", { encoding: "utf8", cwd: REPO_ROOT }).trim(); } catch { /* keep unknown */ }
  return {
    hardwareClass: "sandbox-headless (DOM-only session — no WebGL context; the screenshot evidence is engine-true but the box measurements are layout-engine facts, not rendering-performance claims)",
    platform: `${process.platform} ${process.arch} (Chromium headless via Playwright, DPR 1)`,
    cpu: cpus()[0]?.model ?? "unknown",
    cores: String(cpus().length),
    totalMemGB: String(Math.round(totalmem() / 2 ** 30)),
    engine: userAgent,
    buildId: `${buildId}+shell-session`,
    nodeVersion: process.version,
    harnessVersion: "shell-session-e2e/1 (WBS-038039 local port of the zoom-identity browser-runner rules)",
  };
}

// ---- the measurement row shape (parsed defensively) ------------------------

interface MeasureRegion {
  id: string;
  dom: { left: number; top: number; width: number; height: number };
  model: { inlineStart: number; blockStart: number; inlineSize: number; blockSize: number };
  equalsModel: boolean;
  label: string;
}
interface MeasureRow {
  width: number;
  height: number;
  direction: string;
  leftDock: string;
  rightDock: string;
  regions: MeasureRegion[];
  regionCount: number;
  overlappingPairs: number;
  mapAreaShare: number;
  error: string | null;
}

function parseMeasure(raw: unknown, note: string): MeasureRow {
  if (typeof raw !== "object" || raw === null) throw new Error(`measure ${note}: not an object`);
  const r = raw as Record<string, unknown>;
  if (typeof r.width !== "number" || typeof r.height !== "number" || !Array.isArray(r.regions)) {
    throw new Error(`measure ${note}: bad shape — ${JSON.stringify(raw)?.slice(0, 200)}`);
  }
  if (r.error !== null && r.error !== undefined) {
    throw new Error(`measure ${note}: the page reported: ${String(r.error)}`);
  }
  return {
    width: r.width,
    height: r.height,
    direction: String(r.direction),
    leftDock: String(r.leftDock),
    rightDock: String(r.rightDock),
    regions: r.regions as MeasureRegion[],
    regionCount: Number(r.regionCount),
    overlappingPairs: Number(r.overlappingPairs),
    mapAreaShare: Number(r.mapAreaShare),
    error: null,
  };
}

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ---- the session ----------------------------------------------------------------------------

async function main(): Promise<void> {
  // 0. bundle the REAL page entry (esbuild, the pinned root dep)
  const bundle = join(REPO_ROOT, "apps", "desktop", "scripts", "shell-session-bundle.mjs");
  execFileSync(join(REPO_ROOT, "node_modules", ".bin", "esbuild"), [
    join(REPO_ROOT, "apps", "desktop", "scripts", "shell-session-entry.tsx"),
    "--bundle", "--format=esm", "--platform=browser",
    "--jsx=automatic",
    `--outfile=${bundle}`,
    "--log-level=error",
  ], { cwd: REPO_ROOT, stdio: "inherit", maxBuffer: 16 * 1024 * 1024 });

  const { port, stop } = await startServer();
  const browser = await chromium.launch({ headless: true, args: LAUNCH_FLAGS });
  const checks: Array<{ name: string; result: string; measured: string; note: string }> = [];
  const check = (name: string, pass: boolean, measured: string, note: string): boolean => {
    checks.push({ name, result: pass ? "pass" : "fail", measured, note });
    console.log(`  ${pass ? "PASS" : "FAIL"}  ${name} (${measured}) ${note}`);
    return pass;
  };

  interface SizeRow {
    width: number;
    height: number;
    measure: MeasureRow;
    screenshot: { file: string; bytes: number; sha256: string };
  }
  const sizeRows: SizeRow[] = [];
  const pageErrors: string[] = [];
  let environment: Record<string, string> = {};

  try {
    mkdirSync(SHOTS_DIR, { recursive: true });
    for (const stale of readdirSync(SHOTS_DIR)) {
      if (stale.endsWith(".png")) rmSync(join(SHOTS_DIR, stale));
    }

    // 1. THE SIZE PASSES (default layout: both docks expanded)
    for (const size of SIZES) {
      console.log(`[shell-session] size pass ${String(size.width)}x${String(size.height)}…`);
      const handle = await openPage(
        browser, port, `/apps/desktop/scripts/shell-session.html?w=${String(size.width)}&h=${String(size.height)}`,
        size.width, size.height,
      );
      pageErrors.push(...handle.errors.map((e) => `${String(size.width)}x${String(size.height)}: ${e}`));
      const page = handle.page;
      const deadline = Date.now() + 60_000;
      for (;;) {
        const ready = await page.evaluate<boolean>(GET_READY);
        if (ready) break;
        if (Date.now() > deadline) {
          throw new Error(`boot timeout; collected page errors: ${pageErrors.slice(0, 8).join(" | ") || "none"}`);
        }
        await sleep(120);
      }
      const bootError = await page.evaluate<unknown>(GET_BOOT_ERROR);
      if (bootError !== null && bootError !== undefined) {
        throw new Error(`boot refused: ${JSON.stringify(bootError)}`);
      }
      const row = parseMeasure(await page.evaluate<unknown>(CALL_MEASURE), `${String(size.width)}x${String(size.height)}`);
      const png = await page.screenshot({ fullPage: false });
      const isPng = png.length > 8 && png.subarray(0, 8).equals(PNG_MAGIC);
      if (!isPng || png.length < 1000) {
        check(`screenshot-valid-${String(size.width)}`, false, `${String(png.length)}B`, "the screenshot is not a valid non-trivial PNG");
      }
      const file = `shell-${String(size.width)}x${String(size.height)}.png`;
      writeFileSync(join(SHOTS_DIR, file), png);
      sizeRows.push({ width: size.width, height: size.height, measure: row, screenshot: { file, bytes: png.length, sha256: sha256(png) } });
      console.log(`  regions=${String(row.regionCount)} overlaps=${String(row.overlappingPairs)} mapShare=${(row.mapAreaShare * 100).toFixed(2)}% shot=${String(png.length)}B`);
      if (Object.keys(environment).length === 0) {
        environment = await browserEnvironment(page);
      }
    }

    // 2. THE CHECKS (the acceptance, one row each)
    console.log(`[shell-session] verdict:`);
    check(
      "five-regions",
      sizeRows.every((r) => r.measure.regionCount === 5 && r.measure.regions.every((reg) => reg.id.length > 0)),
      `${sizeRows.map((r) => `${String(r.measure.regionCount)}@${String(r.width)}`).join(", ")}`,
      "the shell rendered EXACTLY the 5 top-level regions at both required sizes",
    );
    check(
      "zero-overlaps",
      sizeRows.every((r) => r.measure.overlappingPairs === 0),
      `${sizeRows.map((r) => String(r.measure.overlappingPairs)).join(", ")} overlapping pairs`,
      "0 overlapping regions at 1280x720 and 1920x1080",
    );
    check(
      "map-dominance-70",
      sizeRows.every((r) => r.measure.mapAreaShare >= 0.7),
      `${sizeRows.map((r) => `${(r.measure.mapAreaShare * 100).toFixed(2)}%`).join(", ")}`,
      "the map region holds at least 70% of the window area in the default layout",
    );
    check(
      "dom-equals-model",
      sizeRows.every((r) => r.measure.regions.length === 5 && r.measure.regions.every((reg) => reg.equalsModel)),
      `${sizeRows.map((r) => `${r.measure.regions.filter((reg) => reg.equalsModel).length}/5`).join(", ")} boxes equal`,
      "every region's DOM box equals the pure layout model's logical box (the CSS logical-property lock)",
    );
    check(
      "screenshot-set-2",
      sizeRows.length === 2 && sizeRows.every((r) => r.screenshot.bytes > 1000 && r.screenshot.sha256.length === 64),
      `${sizeRows.map((r) => `${r.screenshot.file}:${String(r.screenshot.bytes)}B`).join(", ")}`,
      "one full-viewport screenshot per size, sha256 + bytes recorded",
    );

    // 3. THE EXTRAS — the collapse toggle + the RTL mirroring row (1280x720)
    const handle = await openPage(browser, port, "/apps/desktop/scripts/shell-session.html?w=1280&h=720", 1280, 720);
    pageErrors.push(...handle.errors.map((e) => `extras: ${e}`));
    const page = handle.page;
    const deadline = Date.now() + 60_000;
    for (;;) {
      const ready = await page.evaluate<boolean>(GET_READY);
      if (ready) break;
      if (Date.now() > deadline) throw new Error("extras boot timeout");
      await sleep(120);
    }
    // the REAL collapse path: toggle first, let React commit, then measure
    await page.evaluate<boolean>(CALL_TOGGLE_LEFT);
    await sleep(200);
    const collapsed = parseMeasure(await page.evaluate<unknown>(CALL_MEASURE), "collapsed");
    check(
      "collapse-toggle",
      collapsed.leftDock === "collapsed" && collapsed.regions.length === 5 && collapsed.overlappingPairs === 0 && collapsed.mapAreaShare >= (sizeRows[0]?.measure.mapAreaShare ?? 1),
      `leftDock=${collapsed.leftDock} overlaps=${String(collapsed.overlappingPairs)} mapShare=${(collapsed.mapAreaShare * 100).toFixed(2)}%`,
      "the real collapse control path: the dock shrinks to its rail, the map share only grows, still 0 overlaps",
    );
    await page.evaluate<boolean>(CALL_TOGGLE_LEFT); // expand back
    await sleep(150);
    await page.evaluate<boolean>(`(${CALL_SET_DIR})("rtl")`);
    await sleep(150);
    const rtl = parseMeasure(await page.evaluate<unknown>(CALL_MEASURE), "rtl");
    const rtlLeftDock = rtl.regions.find((reg) => reg.id === "left-dock");
    const rtlRightDock = rtl.regions.find((reg) => reg.id === "right-dock");
    const rtlMap = rtl.regions.find((reg) => reg.id === "map");
    const ltrMap = sizeRows[0]?.measure.regions.find((reg) => reg.id === "map");
    check(
      "rtl-mirroring",
      rtl.direction === "rtl" &&
        rtlLeftDock !== undefined && rtlRightDock !== undefined &&
        rtlLeftDock.dom.left + rtlLeftDock.dom.width === 1280 && // mirrored to the right edge
        rtlRightDock.dom.left === 0 && // mirrored to the left edge
        rtlMap !== undefined && ltrMap !== undefined &&
        rtlMap.dom.left === ltrMap.dom.left && rtlMap.dom.width === ltrMap.dom.width && // the map box is direction-independent
        rtl.overlappingPairs === 0,
      `left-dock@right-edge, right-dock@left-edge, map box identical (${String(rtlMap?.dom.width)}x${String(rtlMap?.dom.height)})`,
      "direction=rtl mirrors the docks through the CSS logical properties while the map box stays identical (UIX#I18n rules 1+7)",
    );
    check(
      "engine-clean",
      pageErrors.length === 0,
      `${String(pageErrors.length)} page errors`,
      pageErrors.length === 0 ? "0 window errors, 0 unhandled rejections, 0 console errors over the whole session" : pageErrors.slice(0, 4).join(" | "),
    );

    // 4. THE 5-FIELD REPORT
    const verdict = checks.every((c) => c.result === "pass") ? "PASS" : "FAIL";
    const report = {
      scenario: SCENARIO_ID,
      environment,
      sizes: sizeRows,
      extras: { collapsed, rtl },
      checks,
      verdict,
    };
    writeFileSync(join(ARTIFACT_DIR, "session.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(`[shell-session] verdict: ${verdict} (${checks.filter((c) => c.result === "pass").length}/${String(checks.length)} checks pass)`);
    console.log(`[shell-session] artifact: packages/ui/tests/artifacts/shell-session/session.json`);
    await browser.close();
    await stop();
    process.exit(verdict === "PASS" ? 0 : 1);
  } catch (err) {
    console.error("[shell-session] FAILED:", err);
    try { await browser.close(); await stop(); } catch { /* already down */ }
    process.exit(2);
  }
}

void main();
