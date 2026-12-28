#!/usr/bin/env bash
# Fetch Wikidata entity snapshots for 14 chokepoints via curl with pacing.
set -u
RAW="/home/z/my-project/game-v2/data/geo/raw/wikidata"
mkdir -p "$RAW"
UA="farmandeh-geo-build/1.0 (data pipeline)"
declare -a ITEMS=(
  "strait-of-hormuz Q79883"
  "strait-of-malacca Q48359"
  "suez-canal Q899"
  "panama-canal Q7350"
  "bab-el-mandeb Q83318"
  "bosporus Q35958"
  "bering-strait Q11769"
  "strait-of-gibraltar Q36124"
  "strait-of-magellan Q48365"
  "taiwan-strait Q127031"
  "mozambique-channel Q165100"
  "great-belt Q204715"
  "strait-of-dover Q159898"
  "singapore-strait Q205655"
)
ok=0; fail=0
for item in "${ITEMS[@]}"; do
  slug="${item%% *}"; qid="${item##* }"
  out="$RAW/$slug-$qid.json"
  if [ -s "$out" ]; then echo "SKIP $qid (exists)"; ok=$((ok+1)); continue; fi
  url="https://www.wikidata.org/w/api.php?action=wbgetentities&ids=$qid&props=labels%7Cdescriptions%7Cclaims%7Cinfo&languages=en&format=json"
  got=""
  for attempt in 1 2 3 4 5; do
    body=$(curl -s --max-time 20 -H "User-Agent: $UA" "$url")
    if echo "$body" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['entities']['$qid']" 2>/dev/null; then
      got="$body"; break
    fi
    echo "  retry $attempt for $qid after failure"; sleep $((attempt*4))
  done
  if [ -n "$got" ]; then
    echo "$got" | python3 -c "
import json,sys
d=json.load(sys.stdin)
json.dump(d, open('$out','w',encoding='utf-8'), ensure_ascii=False, sort_keys=True, indent=1)
ent=d['entities']['$qid']
c=ent.get('claims',{}).get('P625',[])
v=c[0]['mainsnak']['datavalue']['value'] if c else {}
print(f\"OK   $qid rev={ent.get('lastrevid')} lat={v.get('latitude')} lon={v.get('longitude')}\")"
    ok=$((ok+1))
  else
    echo "FAIL $qid"
    fail=$((fail+1))
  fi
  sleep 3
done
echo "done: $ok ok, $fail failed"
