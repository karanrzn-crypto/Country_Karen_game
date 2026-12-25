#!/usr/bin/env python3
"""spikes/determinism/cross_check.py (WBS-002052).

Cross-runtime libm divergence check: recomputes the sin probe emitted by
bench.ts (V8 libm) with CPython's glibc libm and reports the max relative
error. This quantifies cross-platform float divergence for the determinism
report; a nonzero error means state hashes WILL diverge across runtimes if
libm transcendentals are used in sim logic (hence ADR-0004 DET-R4).
"""
import json, math, platform, sys

OUT = "/home/z/my-project/game-v2/spikes/determinism/"

probe = json.load(open(OUT + "probe.json"))
max_rel = 0.0
max_abs = 0.0
n_diff = 0
for x, v8 in zip(probe["xs"], probe["sin"]):
    g = math.sin(x)
    denom = max(abs(g), abs(v8), 1e-300)
    rel = abs(g - v8) / denom
    if rel > 0:
        n_diff += 1
    max_rel = max(max_rel, rel)
    max_abs = max(max_abs, abs(g - v8))

report = {
    "benchmarkId": "KRN-DETERMINISM-CROSS",
    "runtimeA": probe["runtime"],
    "runtimeB": f"CPython-{platform.python_version()} glibc libm on {platform.system()} {platform.machine()}",
    "samples": len(probe["xs"]),
    "samplesDiffering": n_diff,
    "maxRelativeError": max_rel,
    "maxAbsoluteError": max_abs,
    "conclusion": (
        "V8 and glibc libm sin() diverge on real bit patterns (maxRelErr=%.3e). "
        "State hashes that fold transcendental results WILL differ across "
        "runtimes/platforms; custom deterministic exp/log/pow (ADR-0004 DET-R4) "
        "is REQUIRED for cross-platform replay." % max_rel
    ) if n_diff > 0 else (
        "No divergence detected in this sample set; the requirement for custom "
        "deterministic math remains as a precaution (libm precision is "
        "implementation-defined, not guaranteed)."
    ),
}
json.dump(report, open(OUT + "cross-report.json", "w"), indent=2)
print(f"samples={report['samples']} differing={n_diff} maxRelErr={max_rel:.3e} maxAbsErr={max_abs:.3e}")
print(report["conclusion"])
sys.exit(0)
