#!/usr/bin/env bash
# 16-segment parallel download of ETOPO 2022 v1 30s surface elevation GeoTIFF (LA-2026-006)
# Expected: 1,585,813,987 bytes, sha256 prefix 8630abc4 / suffix 5a9e2 (recorded in register)
set -u
URL="https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif"
DEST="/home/z/my-project/game-v2/data/geo/raw/etopo/ETOPO_2022_v1_30s_N90W180_surface.tif"
PART_DIR="/home/z/my-project/game-v2/data/geo/raw/etopo/.parts"
TOTAL=1585813987
SEG=16
SEG_SIZE=$(( (TOTAL + SEG - 1) / SEG ))  # 99,113,375

mkdir -p "$PART_DIR"
cd "$PART_DIR" || exit 1

pids=()
for i in $(seq 0 $((SEG-1))); do
  START=$(( i * SEG_SIZE ))
  END=$(( START + SEG_SIZE - 1 ))
  if [ $END -ge $TOTAL ]; then END=$(( TOTAL - 1 )); fi
  EXPECT=$(( END - START + 1 ))
  P=part_$(printf '%02d' $i)
  # resume support: skip segments already fully on disk
  GOT0=$(stat -c %s "$P" 2>/dev/null || echo 0)
  if [ "$GOT0" = "$EXPECT" ]; then continue; fi
  (
    for attempt in 1 2 3 4 5; do
      curl -sS --fail --retry 3 --retry-delay 2 \
        -r "${START}-${END}" --max-time 3600 \
        -o "$P" "$URL" || continue
      GOT=$(stat -c %s "$P" 2>/dev/null || echo 0)
      if [ "$GOT" = "$EXPECT" ]; then exit 0; fi
      sleep 3
    done
    exit 1
  ) &
  pids+=($!)
done

FAIL=0
for p in "${pids[@]}"; do
  wait "$p" || FAIL=1
done
if [ "$FAIL" = "1" ]; then echo "SEGMENT_DOWNLOAD_FAILED"; exit 1; fi

cat part_00 part_01 part_02 part_03 part_04 part_05 part_06 part_07 \
    part_08 part_09 part_10 part_11 part_12 part_13 part_14 part_15 > "$DEST"
GOT=$(stat -c %s "$DEST")
if [ "$GOT" != "$TOTAL" ]; then echo "SIZE_MISMATCH got=$GOT want=$TOTAL"; exit 1; fi
rm -rf "$PART_DIR"
HASH=$(sha256sum "$DEST" | cut -d' ' -f1)
echo "SIZE_OK $GOT"
echo "SHA256 $HASH"
case "$HASH" in
  8630abc4*5a9e2) echo "SHA256_VERIFIED (prefix 8630abc4, suffix 5a9e2)";;
  *) echo "SHA256_PREFIX_MISMATCH"; exit 1;;
esac
echo "ETOOPO_FETCH_DONE"
