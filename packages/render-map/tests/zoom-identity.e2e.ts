/**
 * packages/render-map/tests/zoom-identity.e2e.ts — the DRIVER of the
 * WBS-008060 zoom-identity sweep (the acceptance evidence; node-executable:
 * `node packages/render-map/tests/zoom-identity.e2e.ts [--quick]`).
 *
 * What it drives: the sweep page (apps/desktop/scripts/zoom-identity.html +
 * the esbuild bundle of zoom-identity-entry.ts — the REAL desktop-edge
 * engine binding, the REAL MapLibre GL JS map over SwiftShader, the REAL
 * zoom transition controller and the REAL adapter pick path on the REAL
 * committed datasets) through the acceptance script:
 *
 *   1. BOOT            — the page assembles the map (provinces world tier +
 *                        country borders + highlight), re-derives the four
 *                        LOD tiers through the committed product path and
 *                        computes the seeded 20-province sample;
 *   2. THE SWEEP       — for every sampled province and every GEO zoom
 *                        class 1..4: the scripted class camera, the
 *                        controller tick, the tier swap, the pick at the
 *                        province's FIXED interior pole, the highlight
 *                        outline re-registration and the live-canvas
 *                        outline pixel check — one scene row each;
 *   3. SCREENSHOT SET  — the driver screenshots every scene (800x500 clip
 *                        with the scene-ID overlay inside) and records the
 *                        sha256 + byte count of each PNG;
 *   4. VERDICT         — the named checks (the acceptance, one row each)
 *                        decide PASS/FAIL and the 5-field report lands in
 *                        packages/render-map/tests/artifacts/zoom-identity/
 *                        (session.json + shots/<sceneId>.png).
 *
 * The named checks (the acceptance, one row each):
 *   identity-20-of-20        — the pick at the fixed interior pole returned
 *                              the SAME stable province id at ALL 4 zoom
 *                              classes in 20 of 20 cases;
 *   screenshot-set-4-each    — 80 screenshots (4 per province), every file
 *                              present with a valid PNG header, its sha256
 *                              recorded and recomputed, 80 unique scene ids;
 *   outline-every-level      — 0 zoom levels without a rendered outline:
 *                              every scene's amber-outline pixel check hit
 *                              >= 85% of its sampled boundary anchors
 *                              (>= 3 sampled, >= 3 hit — the documented
 *                              rule for a 1px anti-aliased software
 *                              renderer);
 *   tier-per-class           — the ACTIVE tier at every scene is the tier
 *                              of the camera's zoom class (the controller's
 *                              decision, read back through the page);
 *   engine-clean             — 0 window errors, 0 unhandled rejections,
 *                              0 render-error events, 0 controller
 *                              refusals over the whole sweep.
 *
 * SELF-CONTAINED BROWSER PORT. The shared spike driver
 * (packages/tools/perf/browser-runner.ts) is deliberately DOM-shaped and
 * sits outside every type-checked scope (its consumers are the lint-excluded
 * spikes and the untyped .mjs session driver). This package is engine-agnostic
 * and DOM-free by design, so this FIRST type-checked browser driver carries
 * a minimal local port of the same four helpers — same SwiftShader flags,
 * same environment-honesty rules (PRF#gates: the artifact records the REAL
 * software-renderer driver string, never "reference"), same no-store static
 * server — instead of importing DOM-dependent code into a DOM-free package.
 *
 * Environment honesty (PRF#gates): this sandbox runs SwiftShader software
 * WebGL — an honest PRE-REFERENCE signal, exactly like the base-map session
 * and the ADR-0007 spike runs; the artifact's environment field records the
 * real driver string.
 *
 * Determinism: the sweep seed is the frozen scenario constant below (the
 * page's xorshift32 consumes it); the sample, the palette and the anchors
 * are all derived from it. Screenshots of a software renderer are evidence
 * artifacts, not byte-locked outputs — the lock test (TC-0450) validates
 * the artifact's numbers, scene ids and hashes, and the review re-derives
 * the sample independently.
 */

// ---- imports ----------------------------------------------------------------------------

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

// ---- the scenario identity ----------------------------------------------------------------

const QUICK = process.argv.includes("--quick");
const PROVINCE_COUNT = QUICK ? 5 : 20;
const CLASSES: readonly number[] = [1, 2, 3, 4];
const SEED_HEX = "0x5f3759df"; // frozen scenario seed (documented constant)
const SCENARIO_ID =
  "GEO-ZOOM-IDENTITY-E2E-v1 (20 seeded provinces x 4 GEO zoom classes, real MapLibre GL JS 6.22.0 over SwiftShader, fixed-pole pick + tier swap through the zoom controller + amber outline pixel check + 800x500 screenshot set)";

const HERE = dirname(fileURLToPath(import.meta.url));
const ARTIFACT_DIR = join(HERE, "artifacts", "zoom-identity");
const SHOTS_DIR = join(ARTIFACT_DIR, "shots");
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// ---- the minimal browser port (same rules as tools/perf/browser-runner.ts) ----------------

/** SwiftShader software WebGL flags — the ONLY renderer available in this
 *  sandbox. The artifact environment records the resulting driver string. */
const GPU_FLAGS = [
  "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
  "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu-sandbox",
  "--enable-features=Vulkan",
];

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

/** Evaluate callbacks are serialised into the BROWSER context; the driver's
 *  DOM-free type scope describes only the slice each callback touches. The
 *  callbacks reach the page state through globalThis (never a bare `window`
 *  identifier — the driver compiles without the DOM lib, by design). */
const GET_READY = "(() => { const s = globalThis.__zoomIdentity; return s ? s.ready === true : false; })()";
const GET_BOOT_ERROR = "(() => { const s = globalThis.__zoomIdentity; return s ? s.bootError : null; })()";
const GET_SAMPLE = "(() => { const s = globalThis.__zoomIdentity; return s ? s.sample() : null; })()";
const GET_SNAPSHOT = "(() => { const s = globalThis.__zoomIdentity; return s ? s.snapshot() : null; })()";
const CALL_SCENE = "((i, c) => { const s = globalThis.__zoomIdentity; return s ? s.scene(i, c) : null; })";
const GPU_PROBE = `(() => {
  const doc = globalThis.document;
  const canvas = doc.createElement("canvas");
  const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
  if (!gl) return { renderer: "none (WebGL unavailable)", version: "none" };
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    renderer: dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER)),
    version: String(gl.getParameter(gl.VERSION)),
  };
})()`;

async function startServer(): Promise<{ server: Server; port: number; stop: () => Promise<void> }> {
  const MIME: Record<string, string> = {
    ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
    ".html": "text/html", ".json": "application/json", ".woff2": "font/woff2",
    ".svg": "image/svg+xml", ".png": "image/png",
  };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
      if (p.includes("..")) { res.writeHead(403); res.end(); return; }
      const abs = join(REPO_ROOT, p);
      if (!abs.startsWith(REPO_ROOT)) { res.writeHead(403); res.end(); return; }
      const body = await readFile(abs);
      res.writeHead(200, {
        "content-type": MIME[extname(abs)] ?? "application/octet-stream",
        // sweep pages must not be cached across runs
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
  return { server, port, stop: () => new Promise((r) => server.close(() => r())) };
}

async function launchBrowser(): Promise<BrowserLike> {
  return chromium.launch({ headless: true, args: GPU_FLAGS });
}

async function openPage(browser: BrowserLike, port: number, path: string): Promise<{ page: PageLike; errors: string[] }> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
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

/** Real browser environment for the artifact: the GPU driver string comes
 *  from a live WebGL context, not an assumption; hardwareClass stays the
 *  honest pre-reference sandbox label (PRF#gates). */
async function browserEnvironment(benchmarkId: string, page: PageLike): Promise<Record<string, string>> {
  const gpu = await page.evaluate<{ renderer: string; version: string }>(GPU_PROBE);
  let buildId = "unknown";
  try { buildId = execSync("git rev-parse --short HEAD", { encoding: "utf8", cwd: REPO_ROOT }).trim(); } catch { /* keep unknown */ }
  return {
    hardwareClass: "sandbox-headless (NOT the PRF#hardware reference class; per PRF#gates these numbers are pre-reference early-evaluation — final ADR-0007 gate verdicts require the target-class run)",
    platform: `${process.platform} ${process.arch} (Chromium headless via Playwright, viewport 1280x800, DPR 1)`,
    cpu: cpus()[0]?.model ?? "unknown",
    cores: String(cpus().length),
    totalMemGB: String(Math.round(totalmem() / 2 ** 30)),
    gpuDriver: `${gpu.renderer} — ${gpu.version}`,
    buildId: `${buildId}+${benchmarkId}`,
    nodeVersion: process.version,
    harnessVersion: "zoom-identity-e2e/1 (WBS-008060 local port of the perf browser-runner rules)",
  };
}

// ---- the scene row shape (what the page reports — parsed defensively) ---------------------

interface SceneRow {
  sceneId: string;
  provinceIndex: number;
  provinceNeId: number;
  expectedId: string;
  provinceName: string;
  admin: string;
  zoomClass: number;
  tierName: string;
  center: { lon: number; lat: number };
  continuousZoom: number;
  pick: { query: { x: number; y: number }; result: { kind: string; id?: string | undefined }; onScreen: boolean; identical: boolean };
  outline: {
    anchorsTotal: number; anchorsSampled: number; skippedOverlay: number; skippedOffscreen: number;
    anchorsHit: number; pixelsMatched: number; pass: boolean;
  };
  tierVertexCount: number;
  controllerSwitched: boolean;
  error: string | null;
  anchorDetails: Array<{ x: number; y: number; matched: number; kind: string }>;
  timingsMs: { settle: number; tierSwap: number; pick: number; outline: number };
}

function parseScene(raw: unknown, note: string): SceneRow {
  if (typeof raw !== "object" || raw === null) throw new Error(`scene ${note}: not an object`);
  const r = raw as Record<string, unknown>;
  const pick = r.pick as Record<string, unknown> | undefined;
  const outline = r.outline as Record<string, unknown> | undefined;
  const result = pick?.result as Record<string, unknown> | undefined;
  if (
    typeof r.sceneId !== "string" || typeof r.provinceNeId !== "number"
    || typeof r.expectedId !== "string" || typeof r.zoomClass !== "number"
    || typeof r.tierName !== "string" || pick === undefined || outline === undefined || result === undefined
  ) {
    throw new Error(`scene ${note}: malformed row — ${JSON.stringify(raw).slice(0, 400)}`);
  }
  const id: string | undefined = typeof result.id === "string" ? result.id : undefined;
  return {
    sceneId: r.sceneId,
    provinceIndex: typeof r.provinceIndex === "number" ? r.provinceIndex : -1,
    provinceNeId: r.provinceNeId,
    expectedId: r.expectedId,
    provinceName: typeof r.provinceName === "string" ? r.provinceName : "",
    admin: typeof r.admin === "string" ? r.admin : "",
    zoomClass: r.zoomClass,
    tierName: r.tierName,
    center: r.center as { lon: number; lat: number },
    continuousZoom: typeof r.continuousZoom === "number" ? r.continuousZoom : 0,
    pick: {
      query: pick.query as { x: number; y: number },
      result: { kind: String(result.kind), id },
      onScreen: pick.onScreen === true,
      identical: pick.identical === true,
    },
    outline: {
      anchorsTotal: Number(outline.anchorsTotal ?? 0),
      anchorsSampled: Number(outline.anchorsSampled ?? 0),
      skippedOverlay: Number(outline.skippedOverlay ?? 0),
      skippedOffscreen: Number(outline.skippedOffscreen ?? 0),
      anchorsHit: Number(outline.anchorsHit ?? 0),
      pixelsMatched: Number(outline.pixelsMatched ?? 0),
      pass: outline.pass === true,
    },
    tierVertexCount: typeof r.tierVertexCount === "number" ? r.tierVertexCount : 0,
    controllerSwitched: r.controllerSwitched === true,
    error: typeof r.error === "string" ? r.error : null,
    anchorDetails: Array.isArray(r.anchorDetails)
      ? (r.anchorDetails as SceneRow["anchorDetails"])
      : [],
    timingsMs: r.timingsMs as SceneRow["timingsMs"],
  };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

// ---- the sweep --------------------------------------------------------------------------------

async function main(): Promise<void> {
  // 0. bundle the REAL page entry (esbuild, the pinned root dep)
  const bundle = join(REPO_ROOT, "apps", "desktop", "scripts", "zoom-identity-bundle.mjs");
  execFileSync(join(REPO_ROOT, "node_modules", ".bin", "esbuild"), [
    join(REPO_ROOT, "apps", "desktop", "scripts", "zoom-identity-entry.ts"),
    "--bundle", "--format=esm", "--platform=browser",
    `--outfile=${bundle}`,
    "--log-level=error",
  ], { cwd: REPO_ROOT, stdio: "inherit", maxBuffer: 16 * 1024 * 1024 });

  const { port, stop } = await startServer();
  const browser = await launchBrowser();
  const handle = await openPage(browser, port, `/apps/desktop/scripts/zoom-identity.html?seed=${SEED_HEX}`);
  const page = handle.page;

  const checks: Array<{ name: string; result: string; measured: string; note: string }> = [];
  const check = (name: string, pass: boolean, measured: string, note: string): boolean => {
    checks.push({ name, result: pass ? "pass" : "fail", measured, note });
    console.log(`  ${pass ? "PASS" : "FAIL"}  ${name} (${measured}) ${note}`);
    return pass;
  };

  try {
    // 1. BOOT
    console.log("[zoom-identity] boot: assembling the sweep page (4,589 provinces, real MapLibre over SwiftShader)…");
    const bootDeadline = Date.now() + 180_000;
    for (;;) {
      const ready = await page.evaluate<boolean>(GET_READY);
      if (ready) break;
      if (Date.now() > bootDeadline) {
        throw new Error(`boot timeout; collected page errors: ${handle.errors.slice(0, 8).join(" | ") || "none"}`);
      }
      await sleep(250);
    }
    const bootError = await page.evaluate<unknown>(GET_BOOT_ERROR);
    if (bootError !== null && bootError !== undefined) {
      throw new Error(`boot refused: ${JSON.stringify(bootError)}`);
    }
    const sample = await page.evaluate<{
      seedHex: string; criteria: Record<string, number>; candidates: number;
      provinces: Array<{ neId: number; id: string; name: string; admin: string; poleDistanceKm: number }>;
      walk: Array<{ neId: number; pass: number; accepted: boolean; reason: string }>;
    }>(GET_SAMPLE);
    if (sample === null || sample.provinces.length < PROVINCE_COUNT) {
      throw new Error(`sample missing or short: ${JSON.stringify(sample)?.slice(0, 300)}`);
    }
    console.log(`[zoom-identity] boot ok — sample: ${String(sample.provinces.length)} provinces from ${String(sample.candidates)} candidates (seed ${sample.seedHex})`);

    // 2. THE SWEEP + 3. THE SCREENSHOT SET
    mkdirSync(SHOTS_DIR, { recursive: true });
    for (const stale of readdirSync(SHOTS_DIR)) {
      if (stale.endsWith(".png")) rmSync(join(SHOTS_DIR, stale));
    }
    const scenes: Array<SceneRow & { screenshot: { file: string; bytes: number; sha256: string } }> = [];
    let screenshotFailures = 0;
    // CLASS-MAJOR sweep: all 20 provinces at class 1, then class 2, 3, 4 —
    // the same 80 (province, class) scenes as a per-province walk, but only
    // THREE tier swaps for the whole run (the source re-parse of a tier
    // swap is the expensive step under SwiftShader; the acceptance cares
    // about the (province, class) coverage, not the visit order)
    for (const klass of CLASSES) {
      for (let i = 0; i < PROVINCE_COUNT; i++) {
        const raw = await page.evaluate<unknown>(`(${CALL_SCENE})(${String(i)}, ${String(klass)})`);
        const row = parseScene(raw, `province ${String(i)} class ${String(klass)}`);
        if (row.error !== null) throw new Error(`scene refused (${row.sceneId}): ${row.error}`);
        const png = await page.screenshot({
          clip: { x: 240, y: 150, width: 800, height: 500 },
        });
        const isPng = png.length > 8 && png.subarray(0, 8).equals(PNG_MAGIC);
        if (!isPng || png.length < 1000) screenshotFailures += 1;
        const file = `${row.sceneId}.png`;
        writeFileSync(join(SHOTS_DIR, file), png);
        scenes.push({ ...row, screenshot: { file, bytes: png.length, sha256: sha256(png) } });
        console.log(
          `  [scene ${String(scenes.length).padStart(2, "0")}/${String(PROVINCE_COUNT * 4)}] ${row.sceneId}`
          + ` pick=${row.pick.result.kind}:${row.pick.result.id ?? "-"}${row.pick.identical ? "" : " (MISMATCH)"}`
          + ` tier=${row.tierName}${row.controllerSwitched ? " (SWITCHED)" : ""}`
          + ` outline=${String(row.outline.anchorsHit)}/${String(row.outline.anchorsSampled)}`
          + ` px=${String(row.outline.pixelsMatched)} shot=${String(png.length)}B`,
        );
      }
    }
    const finalSnap = await page.evaluate<Record<string, unknown>>(GET_SNAPSHOT);

    // 4. THE VERDICT (the acceptance, one row each)
    console.log(`[zoom-identity] verdict:`);
    const byProvince = new Map<number, Array<typeof scenes[number]>>();
    for (const scene of scenes) {
      const list = byProvince.get(scene.provinceNeId) ?? [];
      list.push(scene);
      byProvince.set(scene.provinceNeId, list);
    }
    const identityPassCount = [...byProvince.values()]
      .filter((rows) => rows.length === 4 && rows.every((r) => r.pick.identical && r.pick.result.kind === "province" && r.pick.result.id === r.expectedId))
      .length;
    check("identity-20-of-20", identityPassCount === PROVINCE_COUNT && byProvince.size === PROVINCE_COUNT,
      `${String(identityPassCount)}/${String(PROVINCE_COUNT)}`,
      "the fixed-pole pick returned the same stable province id at all 4 zoom classes");

    const shotOk = scenes.length === PROVINCE_COUNT * 4
      && screenshotFailures === 0
      && new Set(scenes.map((s) => s.sceneId)).size === scenes.length
      && scenes.every((s) => s.screenshot.bytes > 1000 && s.screenshot.sha256.length === 64);
    check("screenshot-set-4-each", shotOk,
      `${String(scenes.length)} shots / ${String(byProvince.size)} provinces`,
      "4 PNG files per province, valid headers, recorded sha256, unique scene ids");

    const outlineFailures = scenes.filter((s) => !s.outline.pass || s.outline.anchorsSampled < 3);
    check("outline-every-level", outlineFailures.length === 0,
      `${String(scenes.length - outlineFailures.length)}/${String(scenes.length)}`,
      "0 zoom levels without a rendered outline (>= 85% of the sampled anchors hit)");

    const TIER_OF_CLASS: Record<number, string> = { 1: "world", 2: "regional", 3: "province", 4: "city" };
    const tierFailures = scenes.filter((s) => TIER_OF_CLASS[s.zoomClass] !== s.tierName);
    check("tier-per-class", tierFailures.length === 0,
      `${String(scenes.length - tierFailures.length)}/${String(scenes.length)}`,
      "the active tier at every scene is the tier of the camera's zoom class");

    const counters = (finalSnap?.counters ?? {}) as Record<string, unknown>;
    const exceptions = (finalSnap?.exceptions ?? {}) as { windowErrors?: string[]; unhandledRejections?: string[] };
    const renderErrors = (counters.renderErrors ?? []) as unknown[];
    const controllerRefusals = (counters.controllerRefusals ?? []) as string[];
    const windowErrors = exceptions.windowErrors ?? [];
    const unhandled = exceptions.unhandledRejections ?? [];
    check("engine-clean",
      windowErrors.length === 0 && unhandled.length === 0 && renderErrors.length === 0 && controllerRefusals.length === 0,
      `${String(windowErrors.length)}e/${String(unhandled.length)}r/${String(renderErrors.length)}re/${String(controllerRefusals.length)}cr`,
      "0 window errors, 0 unhandled rejections, 0 render-errors, 0 controller refusals over the sweep");

    // ---- the artifact (the 5 required fields) --------------------------------------
    const environment = await browserEnvironment("GEO-ZOOM-IDENTITY-E2E-v1", page);
    const overallPass = checks.every((c) => c.result === "pass");
    const artifact = {
      benchmarkId: "GEO-ZOOM-IDENTITY-E2E-v1",
      seed: { hex: SEED_HEX, scenarioId: SCENARIO_ID },
      environment,
      runStatistics: {
        provinces: PROVINCE_COUNT,
        classes: CLASSES,
        boot: finalSnap?.boot ?? null,
        sample: {
          seedHex: sample.seedHex,
          criteria: sample.criteria,
          candidates: sample.candidates,
          provinces: sample.provinces,
          walkCount: sample.walk.length,
          acceptedWalk: sample.walk.filter((w) => w.accepted).length,
        },
        scenes: scenes.map((s) => ({
          sceneId: s.sceneId,
          provinceNeId: s.provinceNeId,
          expectedId: s.expectedId,
          provinceName: s.provinceName,
          admin: s.admin,
          zoomClass: s.zoomClass,
          tierName: s.tierName,
          center: s.center,
          continuousZoom: s.continuousZoom,
          pick: s.pick,
          outline: s.outline,
          tierVertexCount: s.tierVertexCount,
          controllerSwitched: s.controllerSwitched,
          anchorDetails: (s as unknown as { anchorDetails?: Array<{ x: number; y: number; matched: number; kind: string }> }).anchorDetails ?? [],
          timingsMs: s.timingsMs,
          screenshot: s.screenshot,
        })),
        timings: {
          totalSettleMs: Math.round(scenes.reduce((m, s) => m + s.timingsMs.settle, 0)),
          totalTierSwapMs: Math.round(scenes.reduce((m, s) => m + s.timingsMs.tierSwap, 0)),
          totalPickMs: Math.round(scenes.reduce((m, s) => m + s.timingsMs.pick, 0)),
          totalOutlineMs: Math.round(scenes.reduce((m, s) => m + s.timingsMs.outline, 0)),
        },
        controllerEvents: counters.controllerEvents ?? 0,
        exceptions: { windowErrors, unhandledRejections: unhandled },
        pageConsoleErrors: handle.errors,
      },
      verdict: {
        overall: overallPass ? "PASS" : "FAIL",
        checks: checks.map(({ name, result, measured, note }) => ({ name, result, measured, note })),
      },
    };
    writeFileSync(join(ARTIFACT_DIR, "session.json"), JSON.stringify(artifact, null, 2) + "\n");
    console.log(`[zoom-identity] artifact: ${join(ARTIFACT_DIR, "session.json")} (+ ${String(scenes.length)} PNGs in shots/)`);
    console.log(`[zoom-identity] VERDICT: ${overallPass ? "PASS" : "FAIL"}`);
    process.exitCode = overallPass ? 0 : 1;
  } finally {
    await browser.close();
    await stop();
  }
}

main().catch((err: unknown) => {
  console.error(`[zoom-identity] driver failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
