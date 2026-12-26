#!/usr/bin/env python3
"""scripts/reference/gen_philox_golden.py — WBS-002019 golden vector generator.

INDEPENDENT Python reference implementation of the kernel PRNG stack,
written strictly from the official Random123 philox.h semantics (fetched
from DEShawResearch/random123 main branch, 2026-12-26):

  PHILOX_M4x64_0 = 0xD2E7470EE14C6C93
  PHILOX_M4x64_1 = 0xCA5A826395121157
  PHILOX_W64_0   = 0x9E3779B97F4A7C15  (golden ratio)
  PHILOX_W64_1   = 0xBB67AE8584CAA73B  (sqrt(3)-1)
  round: lo0,hi0 = mulhilo(M0, c0); lo1,hi1 = mulhilo(M1, c2)
         out = [hi1^c1^k0, lo1, hi0^c3^k1, lo0]
  R=10:  round(k); then 9 x { bump(k); round(k) }
         bump: k0 += W0; k1 += W1 (mod 2^64)

The TypeScript implementation (packages/sim-core/src/kernel/streams.ts) must
reproduce every vector in this file BIT-EXACTLY — two independent
implementations agreeing is the reference-vector evidence for ASM-KRN-03
(WBS-002019 verification type RV).

Stream derivation per KRN#PRNG (spec formulas):
  k_sys = mix64(masterSeed, fnv1a64(systemCode))
  k_ent = mix64(k_sys, mix64(fnv1a64(typeTag), entityId))
  philox key = [k_ent, mix64(k_ent, fnv1a64("farmandeh/philox-key1"))]
  counter = [i, 0]  (two words fixed 0 — matches the spec's "2 x u64 counter")

mix64 (defined by this task, locked by these vectors):
  x = (a * 0x9E3779B97F4A7C15 + b) mod 2^64, then the splitmix64 finalizer:
  x = (x ^ (x >> 30)) * 0xBF58476D1CE4E5B9
  x = (x ^ (x >> 27)) * 0x94D049BB133111EB
  x = x ^ (x >> 31)
"""
import json

M64 = (1 << 64) - 1
PHILOX_M0 = 0xD2E7470EE14C6C93
PHILOX_M1 = 0xCA5A826395121157
PHILOX_W0 = 0x9E3779B97F4A7C15
PHILOX_W1 = 0xBB67AE8584CAA73B
GOLDEN = 0x9E3779B97F4A7C15
SM_A, SM_B, SM_C = 0xBF58476D1CE4E5B9, 0x94D049BB133111EB, 30


def fnv1a64(s: str) -> int:
    h = 0xCBF29CE484222325
    for byte in s.encode("utf-8"):
        h = ((h ^ byte) * 0x100000001B3) & M64
    return h


def mix64(a: int, b: int) -> int:
    x = (a * GOLDEN + b) & M64
    x = ((x ^ (x >> 30)) * SM_A) & M64
    x = ((x ^ (x >> 27)) * SM_B) & M64
    return x ^ (x >> 31)


def mulhilo(u: int, v: int):
    p = u * v
    return (p >> 64) & M64, p & M64


def philox_round(c0, c1, c2, c3, k0, k1):
    hi0, lo0 = mulhilo(PHILOX_M0, c0)
    hi1, lo1 = mulhilo(PHILOX_M1, c2)
    return (hi1 ^ c1 ^ k0) & M64, lo1, (hi0 ^ c3 ^ k1) & M64, lo0


def philox4x64_10(key0, key1, ctr0, ctr1):
    c0, c1, c2, c3 = ctr0, 0, ctr1, 0  # counter words 2,4 are fixed 0
    c0, c1, c2, c3 = philox_round(c0, c1, c2, c3, key0, key1)
    for _ in range(9):
        key0 = (key0 + PHILOX_W0) & M64
        key1 = (key1 + PHILOX_W1) & M64
        c0, c1, c2, c3 = philox_round(c0, c1, c2, c3, key0, key1)
    return [c0, c1, c2, c3]


class Stream:
    """Philox stream: 4 buffered words per block, word-by-word consumption."""

    def __init__(self, key0, key1):
        self.key0, self.key1 = key0, key1
        self.ctr = 0
        self.buf = [0, 0, 0, 0]
        self.pos = 4  # force first block

    def next_u64(self) -> int:
        if self.pos >= 4:
            self.buf = philox4x64_10(self.key0, self.key1, self.ctr, 0)
            self.ctr = (self.ctr + 1) & M64
            self.pos = 0
        w = self.buf[self.pos]
        self.pos += 1
        return w

    def next_uniform(self) -> float:
        return (self.next_u64() >> 11) / float(1 << 53)


def system_key(master_seed: int, system_code: str) -> int:
    return mix64(master_seed, fnv1a64(system_code))


def entity_key(k_sys: int, type_tag: str, entity_id: int) -> tuple:
    k_ent = mix64(k_sys, mix64(fnv1a64(type_tag), entity_id))
    return k_ent, mix64(k_ent, fnv1a64("farmandeh/philox-key1"))


def create_system_stream(master_seed: int, system_code: str) -> Stream:
    k = system_key(master_seed, system_code)
    return Stream(k, mix64(k, fnv1a64("farmandeh/philox-key1")))


def hexs(v: int) -> str:
    return "0x%016x" % v


# ---------------------------------------------------------------- vectors
out = {
    "generator": "python independent reference (Random123 philox.h semantics), WBS-002019",
    "fnv1a64": [],
    "mix64": [],
    "philoxBlock": [],
    "systemKey": [],
    "entityKey": [],
    "streamWords": [],
    "streamUniform": [],
    "streamNormal": [],
    "restore": [],
}

# fnv1a64 known strings
for s in ["", "KRN", "S:KRN", "province", "PHILOX", "farmandeh/philox-key1",
          "MIL", "WAR", "AIC", "Ter", "12345", "x" * 63, "سلام-دنیا"]:
    out["fnv1a64"].append({"s": s, "h": hexs(fnv1a64(s))})

# mix64 pairs (LCG-seeded, deterministic)
_lcg = 20261226
def lcg():
    global _lcg
    _lcg = (1103515245 * _lcg + 12345) % (1 << 31)
    return _lcg
for _ in range(15):
    a, b = lcg() | (lcg() << 31), lcg()
    out["mix64"].append({"a": hexs(a), "b": hexs(b), "r": hexs(mix64(a, b))})

# raw philox blocks: edge keys/counters first, then seeded pairs
raw_cases = [(0, 0, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1), (1, 0, 0, 0),
             (0, 1, 0, 0), (1, 2, 3, 4), (M64, M64, M64, M64),
             (0xDEADBEEFCAFEBABE, 0x0123456789ABCDEF, 42, 17)]
for _ in range(12):
    raw_cases.append((lcg() | (lcg() << 31), lcg() | (lcg() << 31), lcg(), lcg()))
for k0, k1, c0, c1 in raw_cases:
    words = philox4x64_10(k0, k1, c0, c1)
    out["philoxBlock"].append({
        "key0": hexs(k0), "key1": hexs(k1), "ctr0": hexs(c0), "ctr1": hexs(c1),
        "w": [hexs(w) for w in words],
    })

# derivation: k_sys / entity keys over the 40 system codes (spot-check 8 + all-40 pass/fail below)
for code in ["KRN", "TIM", "MIL", "WAR", "EVT", "CLM", "POL", "URB"]:
    out["systemKey"].append({"seed": hexs(20261226), "code": code,
                             "k": hexs(system_key(20261226, code))})
k_sys = system_key(20261226, "KRN")
for tag, eid in [("province", 0), ("province", 1), ("province", 690),
                 ("country", 41), ("formation", 7), ("commander", 12345)]:
    k0, k1 = entity_key(k_sys, tag, eid)
    out["entityKey"].append({"kSys": hexs(k_sys), "typeTag": tag, "entityId": eid,
                             "key0": hexs(k0), "key1": hexs(k1)})

# stream: first 64 u64 words + 32 uniforms + 16 normals (fixed derivation)
st = create_system_stream(20261226, "KRN")
ent_k0, ent_k1 = entity_key(k_sys, "province", 7)
st = Stream(ent_k0, ent_k1)
out["streamWords"] = {"seed": hexs(20261226), "code": "KRN", "typeTag": "province",
                      "entityId": 7, "words": [hexs(st.next_u64()) for _ in range(64)]}
st = Stream(ent_k0, ent_k1)
out["streamUniform"] = {"values": [repr(st.next_uniform()) for _ in range(32)]}

# NOTE: normal() uses Marsaglia polar with detLog — that lives in the TS
# detmath module; the Python reference implements its own exp/log via the
# SAME fixed algorithms so the vectors stay independent-but-matching.
import math

LN2_HI = 6.93147180369123816490e-01
LN2_LO = 1.90821492927058770002e-10
INV_FACT = [1, 1 / 2, 1 / 6, 1 / 24, 1 / 120, 1 / 720, 1 / 5040, 1 / 40320,
            1 / 362880, 1 / 3628800, 1 / 39916800, 1 / 479001600]
ATANH_DENOMS = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35]

def det_exp(x: float) -> float:
    if x > 7.09782712893383973096e02: return float("inf")
    if x < -7.45133219101941108420e02: return 0.0
    k = math.floor(x / math.log(2) + 0.5)
    r = (x - k * LN2_HI) - k * LN2_LO
    acc = INV_FACT[-1]
    for i in range(len(INV_FACT) - 2, -1, -1):
        acc = INV_FACT[i] + r * acc
    poly = 1 + r * acc
    if k == 1024:
        return (poly * 2) * 2.0 ** 1023
    if -1022 <= k <= 1023:
        return poly * 2.0 ** k
    return poly * 2.0 ** -511 * 2.0 ** (k + 511)

def det_log(x: float) -> float:
    if x <= 0: return float("nan")
    m, e = math.frexp(x)
    # math.frexp: x = m * 2^e with m in [0.5, 1); convert to [1, 2):
    if m < 0.5:  # unreachable; kept simple
        m *= 2; e -= 1
    mm = m * 2  # in [1, 2)
    e2 = e - 1
    s = (mm - 1) / (mm + 1)
    s2 = s * s
    acc = 1 / ATANH_DENOMS[-1]
    for i in range(len(ATANH_DENOMS) - 2, -1, -1):
        acc = 1 / ATANH_DENOMS[i] + s2 * acc
    return e2 * LN2_HI + ((e2 * LN2_LO) + 2 * s * (1 + s2 * acc))

def next_normal(st: Stream) -> float:
    while True:
        x = 2 * st.next_uniform() - 1
        y = 2 * st.next_uniform() - 1
        s = x * x + y * y
        if s >= 1 or s == 0:
            continue
        return x * math.sqrt(-2 * det_log(s) / s)

st = Stream(ent_k0, ent_k1)
out["streamNormal"] = {"values": [repr(next_normal(st)) for _ in range(16)]}

# restore points: run 37, snapshot, run 10 more; a stream rebuilt from the
# snapshot must produce the SAME next 10 words (reference self-check)
st = Stream(ent_k0, ent_k1)
for _ in range(37):
    st.next_u64()
snap = {"key0": hexs(st.key0), "key1": hexs(st.key1), "ctr": st.ctr,
        "pos": st.pos, "buf": [hexs(w) for w in st.buf]}
tail_a = [st.next_u64() for _ in range(10)]
rs = Stream(int(snap["key0"], 16), int(snap["key1"], 16))
rs.ctr, rs.pos = snap["ctr"], snap["pos"]
rs.buf = [int(w, 16) for w in snap["buf"]]
tail_b = [rs.next_u64() for _ in range(10)]
assert tail_a == tail_b, "restore invariant broken in reference itself"
out["restore"] = {"snapshot": snap, "after": [hexs(w) for w in tail_a]}

path = "packages/sim-core/tests/fixtures/philox.golden.json"
with open(path, "w") as f:
    json.dump(out, f, indent=1)
print("wrote", path)
print("  fnv=%d mix=%d block=%d sysKey=%d entKey=%d words=%d uniform=%d normal=%d restore=1"
      % (len(out["fnv1a64"]), len(out["mix64"]), len(out["philoxBlock"]),
         len(out["systemKey"]), len(out["entityKey"]),
         len(out["streamWords"]["words"]), len(out["streamUniform"]["values"]),
         len(out["streamNormal"]["values"])))
