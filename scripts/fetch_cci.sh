#!/usr/bin/env bash
# 8-segment parallel download of ESA CCI LC v2.1.1 2020 lccs_class NetCDF (LA-2026-007)
# Zenodo record 21085632, CC-BY-4.0. Expected 337,309,918 B, md5 f163c07e5770d698104bd48232c83567
set -u
URL="https://zenodo.org/records/21085632/files/land_cover_lccs_class_2020_v2_1_1.nc?download=1"
DEST="/home/z/my-project/game-v2/data/geo/raw/cci/land_cover_lccs_class_2020_v2_1_1.nc"
PART_DIR="/home/z/my-project/game-v2/data/geo/raw/cci/.parts"
TOTAL=337309918
SEG=8
SEG_SIZE=$(( (TOTAL + SEG - 1) / SEG ))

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
      curl -sSL --fail --retry 3 --retry-delay 2 \
        -r "${START}-${END}" --max-time 2400 \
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

cat part_00 part_01 part_02 part_03 part_04 part_05 part_06 part_07 > "$DEST"
GOT=$(stat -c %s "$DEST")
if [ "$GOT" != "$TOTAL" ]; then echo "SIZE_MISMATCH got=$GOT want=$TOTAL"; exit 1; fi
rm -rf "$PART_DIR"
HASH=$(sha256sum "$DEST" | cut -d' ' -f1)
MD5=$(md5sum "$DEST" | cut -d' ' -f1)
echo "SIZE_OK $GOT"
echo "SHA256 $HASH"
echo "MD5 $MD5"
if [ "$MD5" = "f163c07e5770d698104bd48232c83567" ]; then echo "MD5_VERIFIED"; else echo "MD5_MISMATCH"; exit 1; fi
case "$HASH" in
  c41fddc6*f2ad) echo "SHA256_VERIFIED (prefix c41fddc6, suffix f2ad)";;
  *) echo "SHA256_PREFIX_NOTE (md5 authoritative from Zenodo record)";;
esac
echo "CCI_FETCH_DONE"
