/**
 * packages/ui/spikes/charts/charts-bench.page.js — chart-library spikes,
 * browser side (WBS-038034 lightweight-charts + WBS-038035 uPlot).
 *
 * lightweight-charts phase (WBS-038034):
 *   - 50 synthetic markets x 20 years of weekly candles (1040 candles each:
 *     OHLC + volume), rendered as 50 chart views;
 *   - gate: all 50 render in <= 500 ms total (proposed);
 *   - attribution text visible in 100% of chart views (AUTO-055, RISK-053)
 *     — checked programmatically per view;
 *   - licence note recorded in the artifact (Apache-2.0 + attribution rule).
 *
 * uPlot phase (WBS-038035):
 *   - 200 synthetic series x 2000 points each in one chart;
 *   - gate A: render in <= 200 ms (proposed);
 *   - gate B: hover response p95 <= 16 ms over 200 deterministic hovers.
 */
const qs = new URLSearchParams(location.search);
const SEED = BigInt(qs.get("seed") ?? "1");
const QUICK = qs.get("quick") === "1";

const log = (...a) => console.log("[spike]", ...a);
const post = (obj) => { window.__spikeResult = obj; window.__spikeDone = true; };
const fail = (phase, err) => {
  window.__spikeError = { phase, message: String(err?.stack ?? err) };
  window.__spikeDone = true;
};

// deterministic splitmix64 (same rule as the node harness; browser-side copy)
const MASK64 = (1n << 64n) - 1n;
function splitmix64(s) { let z = (s + 0x9e3779b97f4a7c15n) & MASK64; z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64; z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64; return (z ^ (z >> 31n)) & MASK64; }
class Rng {
  constructor(seed) { this.state = seed & MASK64; }
  nextU64() { this.state = splitmix64(this.state); return this.state; }
  nextFloat() { return Number(this.nextU64() >> 11n) / Number(1n << 53n); }
}

try {
  const result = { phases: {} };

  // ==================================================== uPlot (WBS-038035)
  {
    const link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "/node_modules/uplot/dist/uplot.min.css";
    document.head.appendChild(link);
    await new Promise((r) => { link.onload = r; link.onerror = r; });
    const uPlot = (await import("/node_modules/uplot/dist/uPlot.esm.js")).default;

    const rng = new Rng(SEED);
    const N_SERIES = 200, N_POINTS = 2000;
    // deterministic synthetic series (random-walk per series, seeded)
    const data = [Array.from({ length: N_POINTS }, (_, i) => i)];
    for (let s = 0; s < N_SERIES; s++) {
      const y = new Array(N_POINTS);
      let v = 50 + rng.nextFloat() * 100;
      for (let i = 0; i < N_POINTS; i++) { v += (rng.nextFloat() - 0.5) * 4; y[i] = v; }
      data.push(y);
    }
    const series = [{}];
    for (let s = 0; s < N_SERIES; s++) {
      series.push({ label: `S${s}`, stroke: `hsl(${(s * 137) % 360},60%,55%)`, width: 1, points: { show: false } });
    }
    const div = document.createElement("div");
    div.id = "uplot";
    document.body.appendChild(div);
    const t0 = performance.now();
    const u = new uPlot({
      width: 1200, height: 700, series,
      scales: { x: {}, y: {} },
      cursor: { drag: { x: false, y: false } },
      legend: { show: false },
    }, data, div);
    const renderMs = performance.now() - t0;
    await new Promise((r) => requestAnimationFrame(r));   // settle one frame
    const renderSettledMs = performance.now() - t0;

    // hover response: 200 deterministic mousemove events over the canvas
    const hoverMs = [];
    const canvasRect = u.ctx.canvas.getBoundingClientRect();
    for (let h = 0; h < 200; h++) {
      const x = canvasRect.left + ((h * 37) % Math.max(1, canvasRect.width - 2)) + 1;
      const y = canvasRect.top + ((h * 53) % Math.max(1, canvasRect.height - 2)) + 1;
      const ev = new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true });
      const t1 = performance.now();
      u.over.dispatchEvent(ev);          // uPlot cursor handling runs synchronously
      hoverMs.push(performance.now() - t1);
    }
    hoverMs.sort((a, b) => a - b);
    const hoverP95 = hoverMs[Math.floor(0.95 * (hoverMs.length - 1))];
    log(`uPlot: render ${renderMs.toFixed(1)} ms (settled ${renderSettledMs.toFixed(1)}), hover p95 ${hoverP95.toFixed(2)} ms`);

    result.phases.uplot = {
      engine: "uplot", version: uPlot.version,
      protocol: { series: N_SERIES, pointsPerSeries: N_POINTS, hovers: 200, size: "1200x700" },
      renderMs, renderSettledMs, hoverP95,
      determinism: { seriesCount: N_SERIES, pointCount: N_SERIES * N_POINTS },
      licence: "MIT (uplot 1.6.32) — no attribution obligation; recorded per WBS-038038 pinning",
    };
    u.destroy(); div.remove();
  }

  // ============================================ lightweight-charts (038034)
  {
    const lwc = await import("/node_modules/lightweight-charts/dist/lightweight-charts.production.mjs");
    const { createChart, CandlestickSeries, HistogramSeries, version: lwcVersion } = lwc;
    const rng = new Rng(SEED + 1n);
    const N_MARKETS = 50, N_CANDLES = 1040;        // 20 years x 52 weekly candles
    const container = document.createElement("div");
    container.id = "lwc";
    document.body.appendChild(container);

    // 50 market chart views (grid), each with OHLC candles + volume histogram
    const views = [];
    const t0 = performance.now();
    for (let m = 0; m < N_MARKETS; m++) {
      const wrap = document.createElement("div");
      wrap.style.cssText = "position:relative;width:600px;height:300px;margin:4px;";
      container.appendChild(wrap);
      const chart = createChart(wrap, { width: 600, height: 300, rightPriceScale: { visible: true }, timeScale: { timeVisible: false, borderVisible: false }, grid: { visible: false }, layout: { textColor: "#333" } });
      const candles = chart.addSeries(CandlestickSeries, { upColor: "#26a69a", downColor: "#ef5350" });
      const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "vol" });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      const candleData = [], volData = [];
      let price = 50 + rng.nextFloat() * 200;
      // weekly time keys over 20 years from 2005-01-03 (deterministic walk)
      let week = Math.floor(Date.UTC(2005, 0, 3) / 1000 / 604800);
      for (let i = 0; i < N_CANDLES; i++) {
        const open = price;
        const close = open + (rng.nextFloat() - 0.5) * 8;
        const high = Math.max(open, close) + rng.nextFloat() * 4;
        const low = Math.min(open, close) - rng.nextFloat() * 4;
        const t = (week + i) * 604800;
        candleData.push({ time: t, open, high, low, close });
        volData.push({ time: t, value: Math.round(rng.nextFloat() * 1_000_000), color: close >= open ? "#26a69a80" : "#ef535080" });
        price = close;
      }
      candles.setData(candleData);
      volume.setData(volData);
      // attribution — MANDATORY in 100% of chart views (AUTO-055, RISK-053)
      const attr = document.createElement("div");
      attr.className = "lwc-attribution";
      attr.textContent = "Charts by TradingView (lightweight-charts, Apache-2.0)";
      attr.style.cssText = "position:absolute;bottom:2px;left:8px;font:10px sans-serif;color:#888;z-index:10;pointer-events:none;";
      wrap.appendChild(attr);
      views.push({ wrap, chart, attr });
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const totalRenderMs = performance.now() - t0;

    // verify attribution visible in 100% of chart views
    let attributionVisible = 0;
    for (const v of views) {
      const rect = v.attr.getBoundingClientRect();
      const hasText = (v.attr.textContent ?? "").trim().length > 0;
      if (hasText && rect.width > 0 && rect.height > 0) attributionVisible++;
    }
    log(`lightweight-charts: 50 markets in ${totalRenderMs.toFixed(1)} ms, attribution visible ${attributionVisible}/${views.length}`);

    result.phases.lightweightCharts = {
      engine: "lightweight-charts", version: lwcVersion ?? "5.4.0 (package.json pinned)",
      protocol: { markets: N_MARKETS, candlesPerMarket: N_CANDLES, series: "OHLC candlestick + volume histogram per view", viewSize: "600x300" },
      totalRenderMs, attributionVisible, attributionViews: views.length,
      determinism: { marketCount: N_MARKETS, candleCount: N_MARKETS * N_CANDLES },
      licence: "Apache-2.0 (lightweight-charts 5.4.0) — TradingView attribution shown in 100% of chart views per AUTO-055/RISK-053",
    };
    for (const v of views) v.chart.remove();
    container.remove();
  }

  post(result);
} catch (err) {
  fail("charts-bench", err);
}
