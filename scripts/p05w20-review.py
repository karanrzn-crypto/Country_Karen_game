#!/usr/bin/env python3
"""
p05w20-review.py — the INDEPENDENT review of the P05 wave 20 navigation
chain (P05-RV-20): the navigation router (WBS-038041), the stale-snapshot
detection + resync (WBS-038045), the Command Bus client (WBS-038046) and
the map pan/zoom/keyboard navigation (WBS-038049). Oracles are rebuilt
from the committed sources with independent code — never from the suite's
own verdicts alone.

R-groups (each an independent numeric cross-check):
  R1  the router LIVE in node on FRESH seeds: 20 fresh scripted sequences
      against an INDEPENDENT journal reference (array + cursor, no stack
      pops) compared after every step; the refusal codes by name.
  R2  the router catalogue census recomputed IN PYTHON over the
      source-extracted SCREEN_GROUPS: 17 groups, unique ids, owners,
      depths 1..3, parent chains terminating at map/top-bar (0
      unreachable, 0 cyclic, 0 too deep).
  R3  the resync controller LIVE: 20 fresh seeded gap episodes (gap ->
      stale + EXACTLY one request -> recovery) with the request message
      shape cross-checked in python; the Worker-restart semantics
      re-driven live (reset + replacement + one request per signal).
  R4  the Command Bus client LIVE: 30 fuzz cases generated IN PYTHON
      (independent mutation generator) all refused with the wire empty;
      the 10-field envelope census + ascending ids; the exactly-one-result
      lifecycle re-driven live.
  R5  the map navigation: the pan arithmetic recomputed INDEPENDENTLY in
      python on 40 fresh seeded inputs and compared to the LIVE node
      state; the keyboard ladder walk live; the <= 100 ms budget
      re-measured on fresh inputs.
  R6  the suite census: the four vitest files carry the numbered case
      counts (6 + 6 + 6 + 5) and run green LIVE (23/23).
  R7  the registrations: TC-0457..TC-0460 rows in 10_TEST_CATALOG, the 4
      flipped rows in 02_WBS_MASTER, and the CHG-047 changelog row; the
      two new label keys in the EN base.

Usage: python3 p05w20-review.py   (run AFTER wave20_close.py)
"""
import json
import re
import subprocess
import sys

GAME = "/home/z/my-project/game-v2"
ROUTER = f"{GAME}/packages/ui/src/nav/router.ts"
RESYNC = f"{GAME}/packages/ui/src/state/resync.ts"
CLIENT = f"{GAME}/packages/ui/src/commands/client.ts"
NAV = f"{GAME}/packages/ui/src/map/navigation.ts"
CATALOG = f"{GAME}/packages/ui/src/i18n/catalog.ts"
SHEETS = f"{GAME}/docs/plan/workbook_sheets.json"
WBS_ALL = f"{GAME}/docs/plan/wbs_all.json"

passes = []
failures = []


def check(group, name, ok, measured=""):
    tag = f"{group} {name}"
    if ok:
        passes.append(tag)
        print(f"  PASS  {tag} ({measured})")
    else:
        failures.append(tag)
        print(f"  FAIL  {tag} ({measured})")


def node_eval(script, timeout=240):
    proc = subprocess.run(
        ["node", "--experimental-strip-types", "-e", script],
        capture_output=True, text=True, timeout=timeout, cwd=GAME,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"node failed: {proc.stderr[:800]}")
    return proc.stdout.strip()


# ---- R1: the router LIVE on fresh seeds ---------------------------------------

R1_SCRIPT = r"""
// INDEPENDENT journal reference: array + moving cursor (no stack pops)
const mod = await import('./packages/ui/src/nav/router.ts');
const { initialRouterState, routerReducer, screen, panel } = mod;
class Journal {
  constructor() { this.j = [initialRouterState().location]; this.c = 0; }
  same(a, b) {
    if (a.kind !== b.kind) return false;
    if (a.kind === 'screen') return a.group === b.group;
    if (a.kind === 'panel') return a.panelType === b.panelType && a.entityId === b.entityId;
    return true;
  }
  nav(t) { if (this.same(this.j[this.c], t)) return; this.j = this.j.slice(0, this.c + 1); this.j.push(t); this.c++; }
  back() { this.c--; }
  fwd() { this.c++; }
  state() { return { location: this.j[this.c], back: this.j.slice(0, this.c), forward: this.j.slice(this.c + 1) }; }
}
let s = 0x1234567;
const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s; return ((s ^ (s >>> 14)) >>> 0) / 4294967296; };
const targets = [...mod.SCREEN_GROUPS.map(g => screen(g.id)), ...mod.PANEL_TYPES.map((t, i) => panel(t, 'e-' + i)), { kind: 'map' }];
let mismatches = 0, steps = 0;
for (let run = 0; run < 20; run++) {
  let st = initialRouterState();
  const jr = new Journal();
  const len = 15 + Math.floor(rnd() * 30);
  for (let k = 0; k < len; k++) {
    const roll = rnd();
    if (roll < 0.55) {
      const t = targets[Math.floor(rnd() * targets.length)];
      st = routerReducer(st, { kind: 'navigate', to: t });
      jr.nav(t);
    } else if (roll < 0.8) {
      if (st.back.length === 0) continue;
      st = routerReducer(st, { kind: 'back' }); jr.back();
    } else {
      if (st.forward.length === 0) continue;
      st = routerReducer(st, { kind: 'forward' }); jr.fwd();
    }
    steps++;
    const ref = jr.state();
    if (JSON.stringify(st.location) !== JSON.stringify(ref.location)) mismatches++;
    if (JSON.stringify([...st.back]) !== JSON.stringify(ref.back)) mismatches++;
    if (JSON.stringify([...st.forward]) !== JSON.stringify(ref.forward)) mismatches++;
  }
}
// refusal codes by name
const codeOf = (fn) => { try { fn(); } catch (e) { return e.code; } return 'NONE'; };
const codes = [
  codeOf(() => screen('atlantis')), codeOf(() => panel('planet', 'x')),
  codeOf(() => panel('country', '')), codeOf(() => mod.checkLocation({ kind: 'warp' })),
  codeOf(() => routerReducer(initialRouterState(), { kind: 'back' })),
];
console.log(JSON.stringify({ mismatches, steps, codes }));
"""
out = node_eval(R1_SCRIPT)
r1 = json.loads(out)
check("R1", "20 fresh scripted sequences agree with the independent journal after every step",
      r1["mismatches"] == 0, f"steps={r1['steps']}, mismatches={r1['mismatches']}")
expected_codes = ["UIX-NAV-GROUP", "UIX-NAV-PANEL-TYPE", "UIX-NAV-ENTITY-ID", "UIX-NAV-LOCATION", "UIX-NAV-EMPTY"]
check("R1", "the five refusal codes by name", r1["codes"] == expected_codes, str(r1["codes"]))

# ---- R2: the catalogue census recomputed in python ----------------------------

source = open(ROUTER, encoding="utf-8").read()
rows = re.findall(
    r'\{ id: "([a-z-]+)", parent: "([a-z-]+)", clicksFromMap: (\d+), ownerDomain: "([A-Z]+)" \}',
    source,
)
ids = [r[0] for r in rows]
check("R2", "the catalogue carries 17 groups (>= the required 12)", len(rows) == 17 and len(rows) >= 12,
      f"{len(rows)} groups")
check("R2", "every id unique", len(set(ids)) == 17, f"{len(set(ids))} unique")
check("R2", "every owner non-empty and every depth within 1..3",
      all(r[3] and 1 <= int(r[2]) <= 3 for r in rows), "owners+depths ok")
idset = set(ids)
roots = {"map", "top-bar"}
unreachable = cyclic = 0
for gid, parent, _, _ in rows:
    seen = set()
    cursor = parent
    terminated = False
    for _hop in range(len(rows) + 2):
        if cursor in roots:
            terminated = True
            break
        if cursor in seen or cursor not in idset:
            break
        seen.add(cursor)
        cursor = next(r[1] for r in rows if r[0] == cursor)
    if not terminated:
        if cursor not in roots and cursor not in idset:
            unreachable += 1
        else:
            cyclic += 1
check("R2", "0 unreachable, 0 cyclic (python parent-chain walk)", unreachable == 0 and cyclic == 0,
      f"unreachable={unreachable}, cyclic={cyclic}")

# ---- R3: the resync controller LIVE -------------------------------------------

R3_SCRIPT = r"""
const vm = await import('./packages/ui/src/state/viewModel.ts');
const rs = await import('./packages/ui/src/state/resync.ts');
let s = 0xABCDEF;
const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s; return ((s ^ (s >>> 14)) >>> 0) / 4294967296; };
const snap = (seq, day) => ({ kind: 'snapshot', seq, snapshot: { version: 1, day, tables: { t: [{ id: 1, fields: { v: 1 } }] } } });
const delta = (seq, day) => ({ kind: 'delta', seq, delta: { version: 1, day, ops: [{ op: 'patch', table: 't', patches: [{ id: 1, fields: { v: 2 } }] }] } });
let badOpen = 0, badShape = 0, badRecover = 0, badIndicator = 0;
const shapes = [];
for (let run = 0; run < 20; run++) {
  const store = vm.createViewModelStore();
  const sent = [];
  const ctrl = rs.createResyncController(store, { postMessage: (m) => sent.push(m) });
  const day = Math.floor(rnd() * 5000);
  store.getState().applySnapshot(snap(1, day));
  store.getState().applyDelta(delta(2, day + 1));
  try { store.getState().applyDelta(delta(4 + Math.floor(rnd() * 5), day + 2)); } catch (e) {}
  const st = ctrl.getStaleness();
  if (!(st.stale === true && st.reason === 'seq-gap' && sent.length === 1)) badOpen++;
  if (JSON.stringify(Object.keys(sent[0]).sort()) !== '["kind","lastSeq","reason"]') badShape++;
  if (!(st.stale === true)) badIndicator++;      // indicator visible DURING the window
  store.getState().applySnapshot(snap(9, day + 2));  // the fresh snapshot closes it
  if (ctrl.getStaleness().stale !== false) badRecover++;  // 0 stale panels after
  shapes.push(sent[0]);
}
// the restart semantics: reset + replacement + one request per signal
const store2 = vm.createViewModelStore();
const sent2 = [];
const ctrl2 = rs.createResyncController(store2, { postMessage: (m) => sent2.push(m) });
store2.getState().applySnapshot(snap(1, 100));
store2.getState().applyDelta(delta(2, 101));
try { store2.getState().applyDelta(delta(4, 102)); } catch (e) {}
ctrl2.onWorkerRestart();                 // supersedes the open gap episode
const afterRestart = { sent: sent2.length, seeded: store2.getState().seeded, reason: ctrl2.getStaleness().reason };
ctrl2.onWorkerRestart();                 // a second signal: its own request
const afterSecond = { sent: sent2.length, requests: ctrl2.getStaleness().requestsSent };
store2.getState().applySnapshot(snap(1, 1));
const recovered = { stale: ctrl2.getStaleness().stale, requests: ctrl2.getStaleness().requestsSent };
console.log(JSON.stringify({ badOpen, badShape, badRecover, badIndicator, afterRestart, afterSecond, recovered }));
"""
out = node_eval(R3_SCRIPT)
r3 = json.loads(out)
check("R3", "20 fresh gap episodes: stale + EXACTLY one request each, then recovery",
      r3["badOpen"] == 0 and r3["badRecover"] == 0, f"badOpen={r3['badOpen']}, badRecover={r3['badRecover']}")
check("R3", "the request message carries exactly kind/reason/lastSeq", r3["badShape"] == 0, f"badShape={r3['badShape']}")
check("R3", "the indicator visible during 100% of the windows", r3["badIndicator"] == 0, f"bad={r3['badIndicator']}")
ar = r3["afterRestart"]
check("R3", "a restart supersedes an open gap episode: store reset + replacement request",
      ar["sent"] == 2 and ar["seeded"] is False and ar["reason"] == "worker-restart", str(ar))
a2 = r3["afterSecond"]
check("R3", "one request per restart signal (the counter equals the send count)",
      a2["sent"] == 3 and a2["requests"] == 3, str(a2))
rec = r3["recovered"]
check("R3", "recovery after the fresh snapshot, requests carried", rec["stale"] is False and rec["requests"] == 3, str(rec))

# ---- R4: the Command Bus client LIVE (python-generated fuzz) ------------------

R4_FUZZ = r"""
const cl = await import('./packages/ui/src/commands/client.ts');
const REG = [
  { type: 'war/move', minTargets: 1, maxTargets: 1, payload: { destinationProvince: { kind: 'entity-id', required: true }, speed: { kind: 'string', required: false, maxLength: 16 } } },
  { type: 'inf/project/commission', minTargets: 1, maxTargets: 8, payload: { projectKind: { kind: 'string', required: true, maxLength: 32 }, budgetGau: { kind: 'number', required: true, min: 0 } } },
];
const cases = CASES_PLACEHOLDER;  // python-generated malformed drafts
const sent = [];
const client = cl.createCommandBusClient(REG, { postMessage: (m) => sent.push(m) });
const codes = [];
for (const c of cases) { try { client.submit(c); codes.push('SENT'); } catch (e) { codes.push(e.code); } }
console.log(JSON.stringify({ codes, sentCount: sent.length, submitted: client.sentCount }));
"""
# python-side mutation generator (independent of the TS suite's fuzzer)
import random

random.seed(20270102)
cases = []
for i in range(30):
    base = {
        "type": "war/move", "issuerKind": "player", "issuerEntityId": 440,
        "issuedDay": 1200, "scheduledDay": 1200, "priority": 0,
        "targets": [8102], "payload": {"destinationProvince": 9155}, "causeRef": "r",
    }
    m = random.randint(0, 8)
    if m == 0:
        base["type"] = "nope/nope"
    elif m == 1:
        base["issuerKind"] = "senate"
    elif m == 2:
        base["scheduledDay"] = 1000
    elif m == 3:
        base["targets"] = [1, 2, 3]
    elif m == 4:
        base["payload"] = {"destinationProvince": "west"}
    elif m == 5:
        base["payload"] = {"destinationProvince": 5, "extra": 1}
    elif m == 6:
        base["payload"] = {}
    elif m == 7:
        base["priority"] = "high"
    else:
        base["issuerEntityId"] = -1
    cases.append(base)
script = R4_FUZZ.replace("CASES_PLACEHOLDER", json.dumps(cases))
out = node_eval(script)
r4 = json.loads(out)
check("R4", "30 python-generated fuzz cases ALL refused (nothing on the wire, no id consumed)",
      "SENT" not in r4["codes"] and r4["sentCount"] == 0 and r4["submitted"] == 0,
      f"codes={sorted(set(r4['codes']))}, sent={r4['sentCount']}")

R4_LIFE = r"""
const cl = await import('./packages/ui/src/commands/client.ts');
const REG = [
  { type: 'war/move', minTargets: 1, maxTargets: 1, payload: { destinationProvince: { kind: 'entity-id', required: true } } },
];
const sent = [];
const client = cl.createCommandBusClient(REG, { postMessage: (m) => sent.push(m) });
void client.submit({ type: 'war/move', issuerKind: 'player', issuerEntityId: 1, issuedDay: 1, scheduledDay: 1, priority: 0, targets: [2], payload: { destinationProvince: 3 } });
void client.submit({ type: 'war/move', issuerKind: 'AI', issuerEntityId: 2, issuedDay: 1, scheduledDay: 2, priority: 1, targets: [4], payload: { destinationProvince: 5 } });
const env1 = sent[0].command, env2 = sent[1].command;
const fields = Object.keys(env1).sort();
const life = { codeOf: (fn) => { try { fn(); return 'OK'; } catch (e) { return e.code; } } };
const first = client.onResult({ commandId: 1, status: 'executed', stage: 5, code: null, effectiveness: 1, explanationRef: '', eventIds: [9], rescheduledDay: null });
const second = life.codeOf(() => client.onResult({ commandId: 1, status: 'rejected', stage: 2, code: 'R-AUTH-OWNER', effectiveness: 0, explanationRef: '', eventIds: [], rescheduledDay: null }));
const unknown = life.codeOf(() => client.onResult({ commandId: 99, status: 'executed', stage: 5, code: null, effectiveness: 1, explanationRef: '', eventIds: [], rescheduledDay: null }));
const badResult = life.codeOf(() => client.onResult({ commandId: 2, status: 'rejected', stage: null, code: 'R-PRE-STATE', effectiveness: 0, explanationRef: '', eventIds: [], rescheduledDay: null }));
console.log(JSON.stringify({ fields, id1: env1.commandId, id2: env2.commandId, status: first.status, second, unknown, badResult }));
"""
out = node_eval(R4_LIFE)
r4b = json.loads(out)
check("R4", "the envelope census: EXACTLY the 10 packet fields",
      r4b["fields"] == ["causeRef", "commandId", "issuedDay", "issuerEntityId", "issuerKind",
                        "payload", "priority", "scheduledDay", "targets", "type"], str(r4b["fields"]))
check("R4", "the commandIds are unique ascending from 1", r4b["id1"] == 1 and r4b["id2"] == 2,
      f"{r4b['id1']}, {r4b['id2']}")
check("R4", "the result lifecycle: one resolves, the second refuses, the unknown refuses",
      r4b["status"] == "executed" and r4b["second"] == "UIX-CMD-DOUBLE-RESULT"
      and r4b["unknown"] == "UIX-CMD-UNKNOWN-RESULT",
      f"second={r4b['second']}, unknown={r4b['unknown']}")
check("R4", "the WBS-002023 lock: a rejected result without a stage refuses",
      r4b["badResult"] == "UIX-CMD-RESULT", r4b["badResult"])

# ---- R5: the map navigation (python oracle + live node) -----------------------

R5_SCRIPT = r"""
const nav = await import('./packages/ui/src/map/navigation.ts');
const cameras = [];
const ctrl = nav.createMapNavigation({ map: { setCamera: (c) => cameras.push(c) }, initialCenter: { lon: 0, lat: 0 }, initialZoom: 1 });
let s = 0x5EED5;
const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s; return ((s ^ (s >>> 14)) >>> 0) / 4294967296; };
// 40 fresh pan inputs: replay the python oracle's chosen inputs
const inputs = INPUTS_PLACEHOLDER;
for (const [dx, dy] of inputs) {
  try { ctrl.panByPixels(dx, dy); } catch (e) {}
}
const finalState = ctrl.getState();
// the ladder walk + the budget re-measure
const cam2 = [];
const c2 = nav.createMapNavigation({ map: { setCamera: (c) => cam2.push(c) }, initialCenter: { lon: 51.4, lat: 35.7 }, initialZoom: 1 });
let within = 0, total = 0;
for (let i = 0; i < 100; i++) {
  const t0 = performance.now();
  if (i % 3 === 0) { try { c2.zoomIn(); } catch (e) {} }
  else if (i % 3 === 1) { try { c2.zoomOut(); } catch (e) {} }
  else { c2.panByPixels((rnd() - 0.5) * 500, (rnd() - 0.5) * 300); }
  if (performance.now() - t0 <= 100) within++;
  total++;
}
const ladderTop = { codeOf: (fn) => { try { fn(); return 'OK'; } catch (e) { return e.code; } } };
// a FRESH controller for the ladder walk (the budget loop above moved c2)
const cam3 = [];
const c3 = nav.createMapNavigation({ map: { setCamera: (c) => cam3.push(c) }, initialCenter: { lon: 51.4, lat: 35.7 }, initialZoom: 1 });
c3.onKey('+'); c3.onKey('+'); c3.onKey('+');
const zoomAfterPlus = c3.getState().zoom;
const topRefusal = ladderTop.codeOf(() => c3.onKey('+'));
c3.onKey('-'); c3.onKey('-'); c3.onKey('-');
const zoomAfterMinus = c3.getState().zoom;
const bottomRefusal = ladderTop.codeOf(() => c3.onKey('-'));
console.log(JSON.stringify({ finalState, dispatches: cameras.length, within, total, zoomAfterPlus, topRefusal, zoomAfterMinus, bottomRefusal }));
"""
random.seed(987654321)
inputs = [[round(random.uniform(-600, 600), 3), round(random.uniform(-400, 400), 3)] for _ in range(40)]
script = R5_SCRIPT.replace("INPUTS_PLACEHOLDER", json.dumps(inputs))
out = node_eval(script)
r5 = json.loads(out)

# the INDEPENDENT python oracle: same 40 inputs, same rules
lon, lat, zoom = 0.0, 0.0, 1
SCALE = {1: 40.0, 2: 12.0, 3: 3.0, 4: 0.8}


def wrap(x):
    while x >= 180:
        x -= 360
    while x < -180:
        x += 360
    return x


def clamp(y):
    return max(-85.0, min(85.0, y))


for dx, dy in inputs:
    scale = SCALE[zoom] / 100.0
    lon = wrap(lon + dx * scale)
    lat = clamp(lat - dy * scale)
py_final = {"lon": round(lon, 9), "lat": round(lat, 9), "zoom": zoom}
js_final = {"lon": round(r5["finalState"]["center"]["lon"], 9), "lat": round(r5["finalState"]["center"]["lat"], 9),
            "zoom": r5["finalState"]["zoom"]}
check("R5", "the python pan oracle (wrap/clamp/scales) equals the live node state after 40 fresh inputs",
      abs(py_final["lon"] - js_final["lon"]) < 1e-9 and abs(py_final["lat"] - js_final["lat"]) < 1e-9
      and py_final["zoom"] == js_final["zoom"], f"python={py_final} node={js_final}")
check("R5", "every pan input dispatched exactly one camera", r5["dispatches"] == 40, f"dispatches={r5['dispatches']}")
check("R5", ">= 95/100 fresh inputs within the 100 ms budget", r5["within"] >= 95 and r5["total"] == 100,
      f"{r5['within']}/{r5['total']}")
check("R5", "the keyboard ladder: + reaches city (4) and refuses at the top, - returns to world (1) and refuses at the bottom",
      r5["zoomAfterPlus"] == 4 and r5["topRefusal"] == "UIX-MAP-NAV-ZOOM-MAX"
      and r5["zoomAfterMinus"] == 1 and r5["bottomRefusal"] == "UIX-MAP-NAV-ZOOM-MIN",
      f"top={r5['zoomAfterPlus']}/{r5['topRefusal']}, bottom={r5['zoomAfterMinus']}/{r5['bottomRefusal']}")

# ---- R6: the suite census LIVE ------------------------------------------------

suite_files = {
    "packages/ui/tests/nav-router.test.ts": 6,
    "packages/ui/tests/resync.test.ts": 6,
    "packages/ui/tests/commands-client.test.ts": 6,
    "packages/ui/tests/map-navigation.test.ts": 5,
}
for path, count in suite_files.items():
    src = open(f"{GAME}/{path}", encoding="utf-8").read()
    found = len(re.findall(r"\bit\(\"case", src))
    check("R6", f"{path.split('/')[-1]} carries its {count} numbered cases", found == count, f"found={found}")
proc = subprocess.run(
    ["npx", "vitest", "run", "--config", "packages/test-utils/vitest.config.ts"] + list(suite_files),
    capture_output=True, text=True, timeout=300, cwd=GAME,
)
green = "Tests  23 passed (23)" in proc.stdout or ("23 passed" in proc.stdout and "failed" not in proc.stdout)
check("R6", "the four files run green LIVE (23/23)", green and proc.returncode == 0,
      proc.stdout.strip().split("\n")[-1] if proc.stdout else proc.stderr[:200])

# ---- R7: the registrations ----------------------------------------------------

sheets = json.load(open(SHEETS, encoding="utf-8"))
catalog = sheets["10_TEST_CATALOG"]
for tc_id, wbs in [("TC-0457", "WBS-038041"), ("TC-0458", "WBS-038045"), ("TC-0459", "WBS-038046"), ("TC-0460", "WBS-038049")]:
    row = next((r for r in catalog if r and r[0] == tc_id), None)
    check("R7", f"{tc_id} registered against {wbs}",
          row is not None and row[1] == wbs and row[2] == "UIX" and row[3] == "P05" and row[9] == "PASS",
          "present" if row else "MISSING")
chg = sheets["12_CHANGELOG"]
row = next((r for r in chg if r and r[0] == "CHG-047"), None)
check("R7", "CHG-047 in the changelog with the 4 affected ids",
      row is not None and "WBS-038041" in row[5] and "WBS-038049" in row[5], "present" if row else "MISSING")
tasks = json.load(open(WBS_ALL, encoding="utf-8"))
for wbs in ["WBS-038041", "WBS-038045", "WBS-038046", "WBS-038049"]:
    t = next(x for x in tasks if x["WBS"] == wbs)
    check("R7", f"{wbs} flipped COMPLETED & VERIFIED",
          "COMPLETED" in t["Status"] and "P05-RV-20" in t.get("Independent", ""), t["Status"][:40])
cat_src = open(CATALOG, encoding="utf-8").read()
check("R7", "the two new stale-data reason keys in the EN base",
      '"uix.shell.stale-data.seq-gap"' in cat_src and '"uix.shell.stale-data.worker-restart"' in cat_src,
      "both present")

# ---- verdict ------------------------------------------------------------------

print()
print(f"P05-RV-20: {len(passes)} passes, {len(failures)} failures")
if failures:
    print("FAILED:")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print("VERDICT: PASS — the P05 wave 20 navigation chain is verified independently.")
