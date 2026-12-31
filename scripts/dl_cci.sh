#!/bin/bash
# Download ESA CCI land cover lccs_class 2020 v2.1.1 (pinned LA-2026-007) from the
# Zenodo mirror and verify sha256 + md5.
set -e
mkdir -p /home/z/my-project/game-v2/data/geo/raw/cci
cd /home/z/my-project/game-v2/data/geo/raw/cci
URL="https://zenodo.org/records/21085632/files/land_cover_lccs_class_2020_v2_1_1.nc?download=1"
WANT="c41fddc61da1fc4c5a83f4c57f0dc1c224acc55217da9b33bc5bb3b578fbd2ad"
MD5="f163c07e5770d698104bd48232c83567"
F="land_cover_lccs_class_2020_v2_1_1.nc"
echo "[cci] start $(date -u)"
for attempt in 1 2 3; do
  echo "[cci] attempt $attempt"
  curl -fL --retry 5 --retry-delay 10 -C - -o "$F" "$URL" && break
  echo "[cci] curl exited $? — retrying in 15s"
  sleep 15
done
echo "[cci] download done $(date -u), size: $(stat -c %s "$F")"
GOT=$(sha256sum "$F" | cut -d' ' -f1)
GOTMD5=$(md5sum "$F" | cut -d' ' -f1)
echo "[cci] sha256 $GOT"
echo "[cci] md5     $GOTMD5"
if [ "$GOT" = "$WANT" ] && [ "$GOTMD5" = "$MD5" ]; then echo "[cci] PIN OK"; else echo "[cci] PIN MISMATCH"; exit 1; fi
