#!/usr/bin/env python3
"""One-off ledger update for P04 wave 4 (CHG-019) — WBS-002038, WBS-002040,
WBS-002043 -> COMPLETED & VERIFIED, with evidence, review verdicts (P04-RV-4)
and the changelog row. Consistent with the CHG-015/016/018 practice."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-002043": (
        "TC-0043 green in repo suite: every payload stamps its u32-LE schemaVersion and a "
        "declared/stamped mismatch rejects E-SERDE-VERSION (no partial application); the "
        "same state serialises BYTE-IDENTICALLY across calls and across equal independent "
        "instances; entity-store round-trip with churn (tombstones, swap-removed dense "
        "order, NaN in the nullable column, u32 values above i32 range, negative i16) "
        "reproduces the image, live ids and dense mapping exactly, continues the id "
        "sequence at `allocated` and keeps every tombstone dead; ledger accounts + journal "
        "round-trip with removals, boundary balances, byKey lookups and continuing record "
        "ids; PRNG streams round-trip MID-BLOCK (next 16 words identical per stream); "
        "corrupt payloads reject at the boundary (truncation E-SERDE-TRUNCATED, trailing "
        "bytes E-SERDE-TRAILING, non-ascending tombstones, broken partition, NaN in "
        "non-nullable fields, Infinity, duplicate ids).",
        "P04-RV-4 PASS: the restore path takes a FRESH column('id') lookup per row "
        "(growth reallocates the backing arrays — a cached reference would go stale "
        "mid-loop, the exact hazard the test world triggers); the canonical byte encoding "
        "mirrors stateHash (-0 -> +0, NaN -> the canonical quiet NaN, LE fixed widths, "
        "length-prefixed UTF-8); the section table (krn/store/<typeCode>, krn/ledger/"
        "accounts, krn/ledger/journal, krn/prng/streams) is the frozen kernel surface SAV "
        "consumes — the container layout stays on SAV's side of the boundary.",
        "",
    ),
    "WBS-002040": (
        "TC-0044 green in repo suite: a scheduler-driven world (2 stores with tombstones, "
        "ledger with boundary flows + a removed account, journal, 35 days of per-system "
        "stream draws) serialises through the hooks into a MINIMAL SAV-spec container "
        "(128-byte FARMSAVE header with header checksum over bytes 0..91, 48-byte chunk "
        "rows with per-chunk payload checksums, raw payloads) and reads back: the FIRST "
        "recomputed state hash equals the hash stored in the header of the same day "
        "(KRN#state recovery rule); restored PRNG streams produce identical next outputs "
        "(16 words per stream); store images, account balances and journal records are "
        "exact; save -> load -> save is BYTE-IDENTICAL; corruption rejects with named "
        "errors (flipped payload byte -> ERR_PAYLOAD_CHECKSUM, flipped header byte -> "
        "ERR_HEADER_CHECKSUM, formatVersion 2 -> ERR_FUTURE_VERSION with no guessing and "
        "no partial open, truncation rejected).",
        "P04-RV-4 PASS: the round-trip test FOUND AND FIXED a real wave-2 bug — "
        "AccountStore.internAsset's sorted splice shifted interned indices without "
        "remapping the stored assetIdx column, so an account created before a "
        "lexicographically-smaller asset silently changed family (treasury/GAU read back "
        "as goods/wheat); the fix remaps the column on every insert and the family checks "
        "in the round-trip now lock it. The container here is a test harness implementing "
        "the frozen SAV#Container layout; the production container, compression and the "
        "migration chain stay with the SAV package (out of scope per the task).",
        "",
    ),
    "WBS-002038": (
        "TC-0045 green in repo suite: EXACTLY 60 golden cases (the applyDue-ordering case "
        "carries 3 commands) assert EXACT result records against frozen literals — every "
        "one of the 14 rejection codes fires at least once, every pipeline stage 1..5 "
        "decides at least once plus the queue level (R-QUEUE-FULL at commandQueueCap 1), "
        "AI-issued and player-issued variants produce IDENTICAL records (4 pairs "
        "including an amended outcome), a delayed command re-enters the queue and "
        "executes on its new day, applyDue returns results in the frozen (day, priority, "
        "commandId) order, boundary shapes covered (commandId MAX_SAFE_INTEGER, target id "
        "0, same-day scheduling, minTargets 0, exactly-max targets, causeRef default, "
        "effectiveness 1e-9), every golden record survives the fixed-key-order "
        "serialisation round-trip, and 2 E-FAULT contract cases (gate delay to a "
        "non-later day, capacity effectiveness outside [0,1]) throw with no result.",
        "P04-RV-4 PASS: the golden suite FOUND AND FIXED a real wave-2 round-trip hole — "
        "parseCommandResult rejected commandId 0, but the bus legitimately stamps 0 on "
        "boundary rejections of malformed packets (the envelope id is untrusted there), "
        "so the serialised form of a legal bus output could not be parsed back; commandId "
        "0 is now the documented boundary sentinel. Expected records are built from plain "
        "literals, NOT the module's own result constructors, so field values are actually "
        "pinned by the fixtures.",
        "",
    ),
}

CHANGELOG = (
    "CHG-019",
    "2026-12-27",
    "v1.9",
    "Wave completion",
    "P04 wave 4 complete (WBS-002043, WBS-002040, WBS-002038, 3 tasks COMPLETED & "
    "VERIFIED): the kernel's versioned SERIALIZER HOOKS land in sim-core (per-section "
    "schemaVersion stamped in every payload, canonical byte encoding mirroring the state "
    "hash - -0/+0 and NaN normalisation, LE fixed widths, length-prefixed UTF-8; entity "
    "stores with allocator counts + tombstones + dense rows, the three-family ledger "
    "accounts, the append-only transfer journal, and the master seed + every live PRNG "
    "stream state; E-SERDE-VERSION / E-SERDE-TRUNCATED / E-SERDE-TRAILING named "
    "boundary rejections; save->load->save bit-stable), the STATE ROUND-TRIP integration "
    "through a minimal SAV-spec container (128-byte FARMSAVE header + 48-byte chunk rows "
    "+ per-chunk checksums; first recomputed hash === stored header hash; restored PRNG "
    "next-outputs identical; ERR_FUTURE_VERSION / checksum / truncation all reject), the "
    "60-case COMMAND GOLDEN suite (all 14 rejection codes, all 5 stages + queue level, "
    "AI === player results, delayed re-entry, (day, priority, id) applyDue order, "
    "serialisation round-trip on every golden record), and the DAY-STEPPING SCHEDULER "
    "wired to the registry DAG as P06/TIM groundwork (commands first outside the tick "
    "bracket, due systems in topological order inside ONE beginTick/endTick bracket, "
    "per-system PERSISTENT level-1 streams, day-end invariants, hash-day publish through "
    "the fault envelope, E-FAULT halts the day with the last published hash preserved, "
    "monotonic day cursor). TWO real wave-2 bugs found by the new tests and FIXED: "
    "internAsset's sorted splice corrupted stored asset indices (accounts silently "
    "changed family), and parseCommandResult refused the bus's own commandId-0 boundary "
    "records. 16 new tests (4 suites; sim-core total 156), verify 6 stages green in 3 "
    "consecutive runs, sim-core coverage 88.4 lines / 78.5 branches (gate 80/70).",
    "WBS-002038, WBS-002040, WBS-002043",
    "P04 kernel: the save surface and the scheduler mechanism are in place (unblocks the "
    "SAV container package of P05+, the TIM clock wiring and the domain systems); "
    "remaining P04 KRN tasks: public API anchor (WBS-002044), kernel docs (WBS-002041) "
    "and the system-test anchor (WBS-002045); the P02 remaining 2 tasks still need the "
    "reference machine.",
    "Claude (autonomous, changeable)",
    "Applied",
)


def main():
    wb = openpyxl.load_workbook(WB)
    wm = wb["02_WBS_MASTER"]
    rows = list(wm.iter_rows())
    hdr = [str(c.value or "").split("\n")[0] for c in rows[0]]
    idx_wbs = hdr.index("WBS ID")
    idx_status = hdr.index("Status")
    idx_done = hdr.index("Done")
    idx_evidence = hdr.index("Evidence (yours)")
    idx_review = hdr.index("Independent review")
    idx_problems = hdr.index("Problems (yours)")

    updated = 0
    for r in rows[1:]:
        wbs = str(r[idx_wbs].value or "")
        if wbs in EVIDENCE:
            evidence, review, problems = EVIDENCE[wbs]
            r[idx_status].value = "☑ COMPLETED & VERIFIED"
            r[idx_done].value = "☑"
            r[idx_evidence].value = evidence
            if review:
                r[idx_review].value = f"☑ {review}"
            if problems:
                r[idx_problems].value = problems
            updated += 1
    assert updated == 3, f"expected 3 task rows updated, got {updated}"

    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-019 appended")


if __name__ == "__main__":
    main()
