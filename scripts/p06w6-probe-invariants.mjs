/**
 * probe-invariants-timing.mjs — P05 wave 6 pre-implementation probe.
 * Feasibility of the 10,000-case geometry-invariants property test
 * (WBS-008037): measure the per-case cost of
 *   subset -> simplify -> (closed rings / no overlap / symmetric adjacency)
 * over a pool of one country's provinces.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const V2 = "/home/z/my-project/game-v2";
const geo = await import(join(V2, "packages/sim-data/geo/src/index.ts"));

const provDoc = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
);

// pool candidates: a few admins with modest province counts/geometry
for (const admin of ["Iran", "Italy", "Turkey", "France"]) {
  const feats = provDoc.features.filter(
    (f) => f.geometry && f.properties.admin === admin,
  );
  const verts = feats.reduce(
    (s, f) =>
      s +
      (f.geometry.type === "Polygon"
        ? [f.geometry.coordinates]
        : f.geometry.coordinates
      ).reduce(
        (s2, part) => s2 + part.reduce((s3, r) => s3 + r.length, 0),
        0,
      ),
    0,
  );
  console.log(
    `${admin}: ${feats.length} provinces, ${verts} ring vertices total, avg ${Math.round(verts / feats.length)}`,
  );
}

// timing: Iran pool, k=2..6 subsets, simplify at 10 km, then the 3 checks
const pool = provDoc.features
  .filter((f) => f.geometry && f.properties.admin === "Iran")
  .map((f) => ({ provinceId: f.properties.neId, geometry: f.geometry }));
console.log("pool size:", pool.length);

const CASES = 300;
const t0 = Date.now();
let totalTopologyIssues = 0;
for (let c = 0; c < CASES; c++) {
  // crude deterministic subset (no rng here — timing only)
  const k = 2 + (c % 5);
  const subset = [];
  for (let i = 0; i < k; i++) subset.push(pool[(c * 7 + i * 13) % pool.length]);
  const simp = geo.simplifyFeatures(subset, { toleranceKm: 10 });
  if (!simp.ok) throw new Error(simp.error.detail);
  const simpFeatures = simp.features.map((f, i) => ({
    provinceId: subset[i].provinceId,
    geometry: f.geometry,
  }));
  const topo = geo.validateTopology(
    simpFeatures.map((f, i) => ({ name: "f" + i, geometry: f.geometry })),
  );
  totalTopologyIssues += topo.issues.filter((i) =>
    i.code === "GEO-TOPO-FEATURES-OVERLAP").length;
  const adj = geo.buildAdjacencyGraph(simpFeatures);
  if (!adj.ok) throw new Error(adj.error.detail);
  if (!adj.report.symmetric) throw new Error("asymmetric");
}
const ms = Date.now() - t0;
console.log(
  `${CASES} cases in ${ms} ms => ${(ms / CASES).toFixed(2)} ms/case; 10,000 cases ~ ${((ms / CASES) * 10000 / 1000).toFixed(1)} s; overlap issues seen: ${totalTopologyIssues}`,
);
