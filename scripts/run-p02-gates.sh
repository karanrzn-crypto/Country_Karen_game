#!/bin/bash
# scripts/run-p02-gates.sh — run the full P02 browser-gate suite sequentially
# (exclusive CPU per benchmark: no parallel browser runs, per PRF#hardware
# "no background load" rule). Logs to /tmp/p02-gates/gate-suite.log and
# copies the log to packages/tools/perf/artifacts/gate-suite.log.
#
# A gate exiting 1 (a recorded FAIL verdict) does NOT stop the suite: every
# spike must rewrite its artifact in the same reference run. Only a crash
# (exit 2) is reported per-gate; the suite itself always runs to completion.
set -u
cd "$(dirname "$0")/.."
mkdir -p /tmp/p02-gates
LOG=/tmp/p02-gates/gate-suite.log
: > "$LOG"

run() {
  local name="$1"; shift
  echo "=== [$(date +%H:%M:%S)] START $name ===" | tee -a "$LOG"
  if "$@" >> "$LOG" 2>&1; then
    echo "=== [$(date +%H:%M:%S)] PASS  $name ===" | tee -a "$LOG"
  else
    echo "=== [$(date +%H:%M:%S)] FAIL($?) $name ===" | tee -a "$LOG"
  fi
}

run "charts (WBS-038034/035)"    node packages/ui/spikes/charts/run-all.ts
run "city-zoom (WBS-008046)"     node packages/render-map/spikes/city-zoom/city-gates.ts
run "pixijs-world (WBS-008045)"  node packages/render-map/spikes/pixijs/world-gates.ts
run "maplibre-world (WBS-008009)" node packages/render-map/spikes/maplibre/world-gates.ts
run "maplibre-uix (WBS-038031/038032)" node packages/render-map/spikes/maplibre/uix-gates.ts
run "symbols-stub (WBS-005011)"  node packages/tools/perf/spikes/map-symbols/symbols-bench.ts
run "shell (WBS-038030)"         node packages/ui/spikes/shell/shell-spike.ts

mkdir -p packages/tools/perf/artifacts
cp "$LOG" packages/tools/perf/artifacts/gate-suite.log
echo "=== [$(date +%H:%M:%S)] SUITE COMPLETE (log: packages/tools/perf/artifacts/gate-suite.log) ===" | tee -a "$LOG"
