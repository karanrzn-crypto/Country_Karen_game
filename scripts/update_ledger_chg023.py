#!/usr/bin/env python3
"""One-off ledger update for P04 wave 8 (CHG-023) — WBS-004023, WBS-004024
and WBS-004025 -> COMPLETED & VERIFIED, with evidence, review verdicts
(P04-RV-8) and the changelog row. Consistent with the CHG-015..022
practice. This wave closes the SAV commands/atomic-write block of P04 —
the final SAV block of the phase."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-004023": (
        "TC-0057 green in repo suite (18 tests, tests/save.commands.test.ts) "
        "+ src/save/commands.ts: the three SAV command types (SAV.save / "
        "SAV.load / SAV.validate — a frozen, duplicate-free catalog) "
        "registered on a REAL kernel CommandBus. Acceptance locked: EACH "
        "command rejects 10/10 malformed payloads ({slot} missing / number "
        "/ null / boolean / empty / length-65 / '/' separator / '\\\\' "
        "separator / leading dot / space) at stage 1 with the TYPED result "
        "code R-SCHEMA-FIELD and records NO status view model; 6 extra "
        "malformed shapes (control char, leading dash, unknown field, "
        "array, object, inner space) reject on the same typed path; EACH "
        "command accepts 20/20 valid slot names (pattern-diverse, 1..64 "
        "chars) recording exactly one frozen status view model "
        "(outcome saved/loaded/validated, chunkCount, formatVersion). The "
        "frozen slot pattern ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ forbids "
        "path traversal BY CONSTRUCTION. Load/validate on a missing or "
        "corrupt slot file reject at stage 3 with R-PRE-STATE and the "
        "live-state sink is NEVER called (the task's planned risk — "
        "unvalidated loads overwriting live state — is closed: the sink "
        "runs only after full verification inside the same pipeline run). "
        "The scheduled (player) path behaves identically to runImmediate; "
        "unknown type codes reject R-SCHEMA-TYPE; duplicate registration "
        "rejects at the bus level; status view models are Object.frozen "
        "snapshots.",
        "P04-RV-8 PASS after one fix: the stage-3 verify hook originally "
        "caught ALL errors — an internal TypeError (E-FAULT class) was "
        "silently downgraded to a 'the file is bad' rejection. The catch "
        "now accepts ONLY CorruptInputError; every other error propagates "
        "as E-FAULT. Locked by a new regression test (a TypeError from "
        "verifySlot escapes, no status recorded).",
        "",
    ),
    "WBS-004024": (
        "TC-0058 green in repo suite (10 tests, tests/save.atomic-write."
        "ts) + src/save/atomic-write.ts: the atomic writer stages the "
        "data at target+'.tmp-sav' — a FIXED suffix in the SAME directory "
        "(same filesystem, so rename(2) is atomic; the cross-filesystem "
        "planned-risk is closed by construction; no clocks, no randomness "
        "— the temp name is a pure function of the target path), removes "
        "a stale temp from a previous crash BEFORE writing, then write -> "
        "flush -> rename (the single commit). Acceptance locked with a "
        "fault-injected in-memory adapter: a simulated crash at EACH of "
        "the 4 interruption points (mid-write with a half-written temp / "
        "write-complete / mid-flush / before-rename) leaves the PREVIOUS "
        "save readable and byte-identical — 4/4, and the new data never "
        "partially reaches the target; a successful write leaves 0 temp "
        "files — 20/20 seeded runs; retry after a crash succeeds and ends "
        "with 0 temps (stale debris removed first, <=1 temp ever exists); "
        "an OLD stale temp never survives a successful write; the "
        "operation order is frozen (unlink-stale -> write -> flush -> "
        "rename) and asserted on the call ledger; boundary typing: empty "
        "and NUL target paths reject ERR_WRITE_PATH, non-Uint8Array data "
        "rejects before any IO; a first save to a fresh target either "
        "fully lands or does not exist at all. Injected faults propagate "
        "untouched — the writer never swallows an error and never fakes "
        "post-crash cleanup (a real crash cannot run cleanup code).",
        "P04-RV-8 PASS: reviewed against the AUTO-056 fault envelope and "
        "the RISK-016 cross-filesystem note — the same-directory rule, "
        "the stale-temp removal and the no-swallow policy were each "
        "pinned to a dedicated assertion. Directory-fsync after rename is "
        "documented as the host adapter's responsibility inside "
        "flush/rename (POSIX rename durability), out of sim-core scope.",
        "",
    ),
    "WBS-004025": (
        "TC-0059 green in repo suite (8 tests, tests/save.api.test.ts) + "
        "src/save/index.ts: the STABLE PUBLIC API anchor SAVE_API_VERSION=1 "
        "(createSaveApi) wires the container packer/reader, the migration "
        "gate, the registry resolver (saveRegistryResolver), the atomic "
        "writer and the three commands into ONE surface. The COMBINED "
        "acceptance run proves all three dependencies green together: "
        "save -> validate -> load round trip through the anchor with a "
        "REAL deflate-6 codec — the loaded image is byte-identical to the "
        "saved chunks and the header fields survive (seed/saveDay/"
        "scenario); two saves of the same state are byte-identical files "
        "(deterministic pack + atomic writer); a single-bit flip deep "
        "inside a payload rejects at the boundary and the sink NEVER "
        "runs; a missing slot is the typed ERR_SLOT_MISSING, never a "
        "silent default; the COMMAND BUS drives the same code path "
        "(SAV.save writes the file, SAV.validate records status without "
        "state change, SAV.load applies the verified image; malformed "
        "payload -> stage-1 R-SCHEMA-FIELD; missing slot -> stage-3 "
        "R-PRE-STATE; sink call count unchanged by every rejection); API "
        "boundary typing (ERR_SLOT_NAME / E-API-DEPS); the registry "
        "resolver is wired, not bypassable (an unregistered chunk id "
        "refuses ERR_CHUNK_DOMAIN).",
        "P04-RV-8 PASS: the anchor exposes no re-exports (every public "
        "symbol defined in the file; the module symbols stay public via "
        "their own modules) — reviewed to prevent silent duplicate-export "
        "drops under `export *` semantics. registerCommands takes the "
        "host wiring {imageSource, sink} explicitly — the commands cannot "
        "run without the host hooks, closing the 'API changes during P04' "
        "planned risk for this surface.",
        "",
    ),
}

CHANGELOG = (
    "CHG-023",
    "2026-12-27",
    "v1.13",
    "Wave completion",
    "P04 wave 8 complete — the SAV commands/atomic-write block CLOSES at "
    "3/3 (WBS-004023, WBS-004024, WBS-004025, all COMPLETED & VERIFIED): "
    "the save/load/validate commands with validated payloads (frozen "
    "{slot} contract with a path-traversal-proof pattern; 10/10 malformed "
    "payloads rejected per command with the typed stage-1 R-SCHEMA-FIELD; "
    "20/20 valid accepted with frozen status view models; stage-3 "
    "R-PRE-STATE on missing/corrupt files with the live-state sink "
    "provably never called — the UI sends commands and receives only "
    "status, AUTO-048); the atomic writer (temp file in the SAME "
    "directory with a fixed deterministic suffix, stale-temp removal, "
    "write->flush->rename commit; crash at each of the 4 interruption "
    "points leaves the previous save byte-identical 4/4; 0 temp files "
    "after 20/20 successful runs; faults propagate, never swallowed); and "
    "the SAVE_API_VERSION=1 public anchor (createSaveApi wiring container "
    "+ migrations + registry + writer + commands into one surface; "
    "round-trip golden with a real deflate-6 codec; bit-flip never "
    "reaches the sink; the command bus drives the identical code path). "
    "36 new tests in 3 suites (sim-core total 266 in 39 files), verify "
    "6-stage green in 3 consecutive runs, sim-core coverage 90.6 lines / "
    "81.4 branches (gate 80/70). Review P04-RV-8 found and closed one "
    "real defect (the catch-all in the stage-3 verify hook downgraded "
    "E-FAULT-class internal errors to rejections — now only "
    "CorruptInputError maps to R-PRE-STATE, everything else propagates, "
    "locked by a regression test). P04 now stands at 43/83; the SAV "
    "domain of P04 is complete — the phase's remaining blocks are the "
    "integration and domain-system tasks.",
    "WBS-004023, WBS-004024, WBS-004025",
    "P04/SAV: the save/load surface is now a frozen public API — every "
    "consumer (autosave policy, P27 backup rotation, the P06+ domain "
    "saves, the Worker host) codes against SAVE_API_VERSION=1 with the "
    "atomicity and verification guarantees property-locked. P04's "
    "remaining 40 tasks are integration/domain work on a now-complete "
    "kernel+SAV foundation. The 2 remaining P02 tasks still need the "
    "reference Windows machine.",
    "Z.ai agent (autonomous, changeable)",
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
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-023 appended")


if __name__ == "__main__":
    main()
