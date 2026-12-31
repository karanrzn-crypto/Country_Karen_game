#!/bin/bash
# Parallel ETOPO download v4 — SMALL chunks (32 MB) so a stalled/short curl
# never discards more than a few minutes of progress; 4 parallel channels,
# each resuming its own part file by byte offset.
set -u
cd /home/z/my-project/game-v2/data/geo/raw/etopo
URL="https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif"
WANT="8630abc401cc6bdd30b507a68d3eb9eda5b65f5636f7199e4b1eefd476b5a9e2"
T=1585813987
Q=396453496
CHUNK=33554432   # 32 MB
F="ETOPO_2022_v1_30s_N90W180_surface.tif"

fetch_range () {  # $1=file $2=start $3=end_inclusive
  local f="$1" start="$2" end="$3" have want from to tag
  tag="$f"
  want=$((end - start + 1))
  while :; do
    have=0
    [ -f "$f" ] && have=$(stat -c %s "$f")
    if [ "$have" -ge "$want" ]; then break; fi
    from=$((start + have))
    to=$((from + CHUNK - 1))
    [ $to -gt "$end" ] && to=$end
    echo "  $f: have $have/$want, chunk $from-$to ($(date -u +%H:%M:%S))"
    rm -f "chunk.$tag"
    if curl -sfL --max-time 600 --speed-time 45 --speed-limit 20000 \
         -r "$from-$to" -o "chunk.$tag" "$URL"; then
      [ -f "chunk.$tag" ] && cat "chunk.$tag" >> "$f"
    fi
    rm -f "chunk.$tag"
  done
  echo "  $f: COMPLETE ($want bytes, $(date -u +%H:%M:%S))"
}

echo "[etopo4v4] start $(date -u)"
rm -f chunk.*
fetch_range "$F"  0          $((Q-1)) &
fetch_range part2 "$Q"        $((2*Q-1)) &
fetch_range part3 "$((2*Q))"  $((3*Q-1)) &
fetch_range part4 "$((3*Q))"  $((T-1)) &
fail=0
for p in $(jobs -p); do wait $p || fail=1; done
if [ $fail -ne 0 ]; then echo "[etopo4v4] a channel failed"; exit 1; fi

S1=$(stat -c %s "$F"); S2=$(stat -c %s part2); S3=$(stat -c %s part3); S4=$(stat -c %s part4)
echo "[etopo4v4] parts: $S1 $S2 $S3 $S4 (want $Q $Q $Q $((T-3*Q)))"
if [ "$S1" -ne "$Q" ] || [ "$S2" -ne "$Q" ] || [ "$S3" -ne "$Q" ] || [ "$S4" -ne "$((T-3*Q))" ]; then
  echo "[etopo4v4] size mismatch"; exit 1
fi
cat part2 part3 part4 >> "$F"
rm -f part2 part3 part4
FS=$(stat -c %s "$F")
echo "[etopo4v4] assembled $FS bytes (want $T)"
if [ "$FS" -ne "$T" ]; then echo "[etopo4v4] assembled size mismatch"; exit 1; fi
GOT=$(sha256sum "$F" | cut -d' ' -f1)
echo "[etopo4v4] sha256 $GOT"
if [ "$GOT" = "$WANT" ]; then echo "[etopo4v4] PIN OK"; else echo "[etopo4v4] PIN MISMATCH"; exit 1; fi
echo "[etopo4v4] done $(date -u)"
