#!/bin/bash
# Download ETOPO 2022 v1 30s surface GeoTIFF (pinned LA-2026-006) and verify sha256.
set -e
mkdir -p /home/z/my-project/game-v2/data/geo/raw/etopo
cd /home/z/my-project/game-v2/data/geo/raw/etopo
URL="https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif"
WANT="8630abc401cc6bdd30b507a68d3eb9eda5b65f5636f7199e4b1eefd476b5a9e2"
F="ETOPO_2022_v1_30s_N90W180_surface.tif"
echo "[etopo] start $(date -u)"
for attempt in 1 2 3; do
  echo "[etopo] attempt $attempt"
  curl -fL --retry 5 --retry-delay 10 -C - -o "$F" "$URL" && break
  echo "[etopo] curl exited $? — retrying in 15s"
  sleep 15
done
echo "[etopo] download done $(date -u), size: $(stat -c %s "$F")"
GOT=$(sha256sum "$F" | cut -d' ' -f1)
echo "[etopo] sha256 $GOT"
if [ "$GOT" = "$WANT" ]; then echo "[etopo] PIN OK"; else echo "[etopo] PIN MISMATCH"; exit 1; fi
