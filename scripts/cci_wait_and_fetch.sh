#!/bin/bash
# cci_wait_and_fetch.sh — poll Zenodo until the 403 "unusual traffic" block lifts,
# then download the pinned CCI file (LA-2026-007) and verify the sha256 pin.
URL="https://zenodo.org/records/21085632/files/land_cover_lccs_class_2020_v2_1_1.nc?download=1"
WANT_SHA="c41fddc61da1fc4c5a83f4c57f0dc1c224acc55217da9b33bc5bb3b578fbd2ad"
WANT_MD5="f163c07e5770d698104bd48232c83567"
F="/home/z/my-project/game-v2/data/geo/raw/cci/land_cover_lccs_class_2020_v2_1_1.nc"
LOG=/home/z/my-project/scripts/cci_probe.log
mkdir -p /home/z/my-project/game-v2/data/geo/raw/cci

echo "[probe] start $(date -u)"
n=0
while :; do
  n=$((n+1))
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 30 -r 0-0 "$URL" 2>/dev/null)
  echo "[probe] $n $(date -u '+%F %T') HTTP $code"
  case "$code" in
    206|200|302)
      echo "[probe] UNBLOCKED at $(date -u '+%F %T') — full download starting"
      for attempt in 1 2 3 4 5; do
        curl -fL --retry 5 --retry-delay 10 -C - -o "$F" "$URL" && break
        echo "[probe] curl exited $? (attempt $attempt) — retry in 30s"
        sleep 30
      done
      sz=$(stat -c %s "$F" 2>/dev/null || echo 0)
      got=$(sha256sum "$F" 2>/dev/null | cut -d' ' -f1)
      gotmd5=$(md5sum "$F" 2>/dev/null | cut -d' ' -f1)
      echo "[probe] size $sz (want 337309918)"
      echo "[probe] sha256 $got"
      echo "[probe] md5     $gotmd5"
      if [ "$got" = "$WANT_SHA" ] && [ "$gotmd5" = "$WANT_MD5" ]; then
        echo "CCI PIN OK"
        exit 0
      fi
      echo "CCI PIN MISMATCH — keeping the file for inspection"
      exit 1
      ;;
    *)
      sleep 600
      ;;
  esac
done
