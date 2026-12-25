/**
 * packages/tools/perf/browser-runner.ts — shared driver for the P02 browser
 * spikes (render gates WBS-008009/008045/008046, symbol stub WBS-005011,
 * chart spikes WBS-038034/038035, shell spike WBS-038030).
 *
 * Rules honoured here (PRF#harness-spike):
 *  - JSON artifacts carry exactly the 5 required fields via harness.buildReport
 *    (benchmarkId, seed, environment, runStatistics, verdict);
 *  - the environment field records the REAL browser GPU driver string
 *    (SwiftShader software renderer in this sandbox) — never "reference",
 *    which is reserved for target-class runs (PRF#hardware / PRF#gates);
 *  - geometry and workloads are generated deterministically from
 *    seedFor(scenarioId) streams (no Math.random in measured paths);
 *  - FPS is measured from requestAnimationFrame on the render thread (the
 *    `render` timing hook), never from inside the simulation.
 *
 * This module runs in Node (driver side). Browser-side page code lives next to
 * each spike as plain ESM .js served by the static server below.
 */
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { cpus, totalmem } from "node:os";
import { execSync } from "node:child_process";
// playwright is a global tool (not a project dependency): resolve from the
// global npm root so the pinned project deps stay exactly the decision set.
import { createRequire } from "node:module";
const requireG = createRequire(import.meta.url);
const { chromium } = requireG("/home/z/.npm-global/lib/node_modules/playwright/index.js");
import { HARNESS_VERSION, type Environment } from "./harness.ts";

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
function dirname(p: string) { return p.slice(0, p.lastIndexOf("/")); }

export { chromium };

// ------------------------------------------------------------ static server
const MIME: Record<string, string> = {
  ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".html": "text/html", ".json": "application/json", ".woff2": "font/woff2",
  ".svg": "image/svg+xml", ".png": "image/png",
};

export async function startServer(): Promise<{ server: Server; port: number; stop: () => Promise<void> }> {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
      if (p.includes("..")) { res.writeHead(403); res.end(); return; }
      const abs = join(REPO_ROOT, p);
      if (!abs.startsWith(REPO_ROOT)) { res.writeHead(403); res.end(); return; }
      const body = await readFile(abs);
      res.writeHead(200, {
        "content-type": MIME[extname(abs)] ?? "application/octet-stream",
        // spike pages must not be cached across gate runs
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
  const addr = server.address()!;
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return { server, port, stop: () => new Promise((r) => server.close(() => r())) };
}

// ------------------------------------------------------------ browser launch
/** SwiftShader software WebGL flags — the ONLY renderer available in this
 *  sandbox. The artifact environment records the resulting driver string. */
export const GPU_FLAGS = [
  "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
  "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu-sandbox",
  "--enable-features=Vulkan",
];

export async function launchBrowser() {
  return chromium.launch({ headless: true, args: GPU_FLAGS });
}

export interface PageHandle {
  // any is deliberate here: the Playwright Page type is resolved from the
  // global tool install, not from a project dependency (spike harness only)
  page: any;
  errors: string[];
}

export async function openPage(browser: any, port: number, path: string): Promise<PageHandle> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(`pageerror: ${e.message}`));
  page.on("crash", () => errors.push("pageerror: PAGE CRASHED (renderer oom?)"));
  page.on("console", (m: any) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
    if (process.env.SPIKE_DEBUG === "1" && m.type() !== "error") console.log(`[page] ${m.text()}`);
  });
  await page.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: "load", timeout: 60_000 });
  return { page, errors };
}

/** Wait until the page sets window.__spikeDone = true, return __spikeResult.
 *  Fails fast if the page reports __spikeError before finishing. */
export async function waitForResult(handle: PageHandle, timeoutMs = 600_000): Promise<unknown> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let state: { done: boolean; error: unknown };
    try {
      state = await handle.page.evaluate(() => ({
        done: (window as any).__spikeDone === true,
        error: (window as any).__spikeError ?? null,
      }));
    } catch (e) {
      // page crashed or was closed — surface collected console/page errors
      throw new Error(
        `page evaluate failed (${(e as Error).message.split("\n")[0]}); ` +
        `collected errors: ${handle.errors.slice(0, 8).join(" | ") || "none"}`,
        { cause: e },
      );
    }
    if (state.error) throw new Error(`page spike error: ${JSON.stringify(state.error)}`);
    if (state.done) return await handle.page.evaluate(() => (window as any).__spikeResult);
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`waitForResult timeout after ${timeoutMs} ms; collected errors: ${handle.errors.slice(0, 8).join(" | ") || "none"}`);
}

// ------------------------------------------------------------ environment
/** Real browser environment for the artifact: GPU driver string comes from a
 *  live WebGL context, not from an assumption. hardwareClass stays sandbox. */
export async function browserEnvironment(benchmarkId: string, page: any): Promise<Environment> {
  const gpu = await page.evaluate(() => {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") ?? c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return { renderer: "none (WebGL unavailable)", version: "none" };
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      renderer: dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER)),
      version: String(gl.getParameter(gl.VERSION)),
    };
  });
  let buildId = "unknown";
  try { buildId = execSync("git rev-parse --short HEAD", { encoding: "utf8", cwd: REPO_ROOT }).trim(); } catch { /* keep unknown */ }
  return {
    hardwareClass: "sandbox-headless (NOT the PRF#hardware reference class; per PRF#gates these numbers are pre-reference early-evaluation — final ADR-0007 gate verdicts require the target-class run)",
    platform: `${process.platform} ${process.arch} (Chromium headless via Playwright 1.57.0, viewport 1280x800, DPR 1)`,
    cpu: cpus()[0]?.model ?? "unknown",
    cores: cpus().length,
    totalMemGB: Math.round(totalmem() / 2 ** 30),
    gpuDriver: `${gpu.renderer} — ${gpu.version}`,
    buildId: `${buildId}+${benchmarkId}`,
    nodeVersion: process.version,
    harnessVersion: HARNESS_VERSION,
  };
}

// ------------------------------------------------------------ helpers
export function median(v: number[]): number { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.5 * (s.length - 1))]; }
export function p5(v: number[]): number { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.05 * (s.length - 1))]; }
export function p95(v: number[]): number { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.95 * (s.length - 1))]; }
export function fmt(n: number, digits = 1): string { return Number(n.toFixed(digits)).toString(); }
