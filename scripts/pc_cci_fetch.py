#!/usr/bin/env python3
"""pc_cci_fetch.py — parallel range download of the Planetary Computer C3S LC
NetCDF (the original Copernicus product that the GLADE/Zenodo mirror
republishes as land_cover_lccs_class_2020_v2_1_1.nc).

Single preallocated file + os.pwrite at chunk offsets (no double disk usage),
a sidecar JSON chunk ledger for resume, fresh anonymous SAS tokens on 403.
"""
import concurrent.futures
import json
import os
import sys
import time
import urllib.request

URL_BASE = "https://landcoverdata.blob.core.windows.net/esa-cci-lc/netcdf/C3S-LC-L4-LCCS-Map-300m-P1Y-2020-v2.1.1.nc"
TOKEN_URL = "https://planetarycomputer.microsoft.com/api/sas/v1/token/esa-cci-lc-netcdf"
DEST = "/home/z/my-project/game-v2/data/geo/raw/cci/C3S-LC-L4-LCCS-Map-300m-P1Y-2020-v2.1.1.nc"
STATE = DEST + ".chunks.json"
TOTAL = 2343958010
CHUNK = 32 * 1024 * 1024
NWORKERS = 8


def get_token():
    for attempt in range(5):
        try:
            with urllib.request.urlopen(TOKEN_URL, timeout=30) as r:
                return json.load(r)["token"]
        except Exception as e:
            print(f"[pc] token fetch failed ({e}) — retry in 5s", flush=True)
            time.sleep(5)
    raise RuntimeError("cannot obtain SAS token")


def main():
    n_chunks = (TOTAL + CHUNK - 1) // CHUNK
    if os.path.exists(DEST) and os.path.getsize(DEST) != TOTAL:
        os.remove(DEST)
    if not os.path.exists(DEST):
        with open(DEST, "wb") as f:
            f.truncate(TOTAL)
    done = set()
    if os.path.exists(STATE):
        try:
            done = set(json.load(open(STATE))["done"])
        except Exception:
            done = set()
    todo = [i for i in range(n_chunks) if i not in done]
    print(f"[pc] {n_chunks} chunks x {CHUNK >> 20} MB, {len(todo)} to fetch, {len(done)} already done", flush=True)

    token = get_token()
    lock_write = 0.0

    def fetch(i):
        nonlocal token, lock_write
        start = i * CHUNK
        end = min(start + CHUNK, TOTAL) - 1
        want = end - start + 1
        for attempt in range(8):
            try:
                req = urllib.request.Request(f"{URL_BASE}?{token}", headers={"Range": f"bytes={start}-{end}", "x-ms-range": f"bytes={start}-{end}"})
                with urllib.request.urlopen(req, timeout=300) as r:
                    data = r.read()
                if len(data) != want:
                    raise IOError(f"chunk {i}: short read {len(data)}/{want}")
                os.pwrite(fd, data, start)
                with open(STATE + ".lock", "w") as lf:
                    lf.write("x")
                state = json.load(open(STATE)) if os.path.exists(STATE) else {"done": []}
                if i not in state["done"]:
                    state["done"].append(i)
                tmp = STATE + ".tmp"
                with open(tmp, "w") as tf:
                    json.dump(state, tf)
                os.replace(tmp, STATE)
                os.remove(STATE + ".lock")
                return len(data)
            except Exception as e:
                msg = str(e)
                if "403" in msg or "Forbidden" in msg:
                    time.sleep(2)
                    token = get_token()
                print(f"[pc] chunk {i} attempt {attempt + 1} failed: {msg[:120]}", flush=True)
                time.sleep(3 + attempt * 2)
        raise RuntimeError(f"chunk {i} exhausted retries")

    fd = os.open(DEST, os.O_RDWR)
    t0 = time.time()
    got = 0
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=NWORKERS) as ex:
            for n in concurrent.futures.as_completed({ex.submit(fetch, i): i for i in todo}):
                n.result()
                got += 1
                if got % 8 == 0 or got == len(todo):
                    el = time.time() - t0
                    print(f"[pc] {got}/{len(todo)} chunks ({el:.0f}s elapsed)", flush=True)
    finally:
        os.close(fd)

    ok = len(json.load(open(STATE))["done"])
    print(f"[pc] chunk ledger: {ok}/{n_chunks}", flush=True)
    if ok != n_chunks:
        sys.exit("[pc] INCOMPLETE — re-run to resume")
    os.remove(STATE)
    print(f"[pc] COMPLETE {os.path.getsize(DEST)} bytes in {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
