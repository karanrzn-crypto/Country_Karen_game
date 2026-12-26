#!/usr/bin/env python3
"""scripts/reference/gen_detmath_golden.py — WBS-002020 golden reference generator.

Produces the mpmath (50-digit) reference values for detExp/detLog/detPow/
lerp test points. The Node companion (scripts/gen_detmath_exact.mjs) adds
the implementation's exact output bits, and the merged table becomes
packages/sim-core/tests/fixtures/detmath.golden.json.

Deterministic: fixed point lists, no randomness.
"""
import json
import mpmath as mp

mp.mp.dps = 50

# --- test points (fixed; edges first, then a seeded grid via mp's rand-free lcg) ---
exp_points = [
    -800.0, -745.2, -745.0, -744.0, -700.0, -100.0, -20.5, -3.25, -1.0,
    -0.6931471805599453, -0.5, -0.34657359027997264, -0.1, -1e-8, -1e-15,
    0.0, 1e-15, 1e-8, 0.1, 0.25, 0.34657359027997264, 0.5, 0.6931471805599453,
    1.0, 1.5, 2.5, 5.0, 10.0, 20.0, 100.0, 500.0, 709.0, 709.7, 709.78,
    709.79, 710.0, 800.0,
]
# seeded grid: LCG (deterministic, no random module state issues)
_lcg = 20261226
def lcg():
    global _lcg
    _lcg = (1103515245 * _lcg + 12345) % (1 << 31)
    return _lcg / (1 << 31)
for _ in range(40):
    exp_points.append(round(-20 + 40 * lcg(), 9))

log_points = [
    5e-324, 1e-300, 2.2e-308, 1e-10, 0.001, 0.1, 0.5, 0.9, 0.999, 1.0,
    1.0000001, 1.001, 1.1, 1.5, 1.9999999, 2.0, 2.718281828459045, 3.0,
    10.0, 1000.0, 1e10, 1e100, 1e300, 1.7e308,
]
for _ in range(40):
    log_points.append(round(10 ** (-3 + 6 * lcg()), 12))

pow_points = [
    (2.0, 10.0), (2.0, 0.5), (2.0, -3.0), (10.0, 3.7), (0.5, 0.25),
    (1.05, 365.0), (0.97, 50.0), (3.0, 0.3333333333333333), (7.0, 13.0),
    (1.5, -8.0), (123.456, 7.89), (0.001, 0.02), (2.5, 100.5),
]
for _ in range(20):
    b = round(0.05 + 12 * lcg(), 6)
    e = round(-6 + 12 * lcg(), 6)
    pow_points.append((b, e))

lerp_points = [
    (0.0, 1.0, 0.0), (0.0, 1.0, 0.5), (0.0, 1.0, 1.0),
    (-5.0, 5.0, 0.25), (1e10, -1e10, 0.75), (0.1, 0.2, 0.123456789),
]


MAX_DBL = mp.mpf('1.7976931348623157e308')
MIN_NORMAL = mp.mpf('2.2250738585072014e-308')


def ref_row(value, **coords):
    """One golden row: 50-digit reference TEXT plus a domain label so the
    consumer never has to guess from a float()-truncated value.
    domain: 'overflow' | 'subnormal' | None"""
    if abs(value) > MAX_DBL:
        domain = "overflow"
    elif value != 0 and abs(value) < MIN_NORMAL:
        domain = "subnormal"
    else:
        domain = None
    return {**coords, "ref": mp.nstr(value, 50), "domain": domain}


table = {
    "generator": "mpmath 1.3.0 at 50 decimal digits (independent reference); exact bits by Node implementation",
    "toleranceRelativeExpLog": 1e-13,
    "toleranceRelativePow": 1e-12,
    "exp": [],
    "log": [],
    "pow": [],
    "lerp": [],
}

for x in exp_points:
    ref = mp.exp(mp.mpf(x))
    table["exp"].append(ref_row(ref, x=x))

for x in log_points:
    ref = mp.log(mp.mpf(x))
    table["log"].append(ref_row(ref, x=x))

for b, e in pow_points:
    ref = mp.power(mp.mpf(b), mp.mpf(e))
    table["pow"].append(ref_row(ref, b=b, e=e))

for a, b, t in lerp_points:
    ref = mp.mpf(a) + (mp.mpf(b) - mp.mpf(a)) * mp.mpf(t)
    table["lerp"].append(ref_row(ref, a=a, b=b, t=t))

out = "tests-artifacts-detmath-ref.json"
with open(out, "w") as f:
    json.dump(table, f, indent=1)
print(f"wrote {out}: exp={len(table['exp'])} log={len(table['log'])} pow={len(table['pow'])} lerp={len(table['lerp'])}")
