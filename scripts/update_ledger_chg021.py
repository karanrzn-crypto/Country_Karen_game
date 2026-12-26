#!/usr/bin/env python3
"""One-off ledger update for P04 wave 6 (CHG-021) — WBS-004013..004018 and
WBS-004022 -> COMPLETED & VERIFIED, with evidence, review verdicts (P04-RV-6)
and the changelog row. Consistent with the CHG-015..020 practice.
This wave closes the SAV container/serializer block of P04 (7 tasks)."""
import openpyxl

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

EVIDENCE = {
    "WBS-004013": (
        "TC-0048 green in repo suite (7 tests, save.header.test.ts): the "
        "128-byte frozen header layout (magic FARMSAVE, u32 formatVersion, "
        "u64 buildIdHash, scenario id/version, u64 seed, i64 saveDay, "
        "u16+u8+u8 calendar, u64 stateHash, u32 chunkCount, autosave/"
        "quicksave flags, u8 compression code, 29+32 reserved ZERO bytes, "
        "headerChecksum u32 at offset 92 = low-32 FNV-1a-64 over bytes "
        "0..91). 1000 RANDOM headers round-trip with identical fields and "
        "byte-stable writes; the loader refuses a version ONE ABOVE "
        "supported with ERR_FUTURE_VERSION in 100 of 100 seeded cases (no "
        "guessing, no partial open — AUTO-056); reserved bytes and reserved "
        "flag bits refuse (a new field is a version bump, not silent reuse "
        "of reserved space); unknown compression codes and bad magic refuse "
        "with named errors; writer-side field violations never emit a "
        "malformed header.",
        "P04-RV-6 PASS: the version gate runs AFTER the header checksum "
        "and structural validation, so a damaged future-version file "
        "reports the damage, not a misleading version refusal; the reader "
        "validates BOTH reserved regions (63..91 and 96..127) as zero.",
        "",
    ),
    "WBS-004014": (
        "TC-0049 green in repo suite (5 tests, save.chunktable.test.ts): "
        "48-byte rows (u32 chunkId, u16 domainCode, u32 schemaVersion, "
        "flags with derived bit 0 / stored bit 1, u64 dataOffset / "
        "compressedSize / uncompressedSize, u32 payloadChecksum slot, 6 "
        "reserved zero bytes) ascending by (domainCode, chunkId); a table "
        "of 200 synthetic chunks round-trips with identical ids, domain "
        "codes, schema versions, flags, offsets and lengths; OVERLAPPING "
        "offsets are rejected in 10 of 10 crafted cases (ERR_CHUNK_OVERLAP "
        "— the payload area is contiguous in table order by contract); "
        "out-of-bounds payloads, reordered tables (writer-side and byte-"
        "level reader-side), non-zero reserved row bytes, reserved flag "
        "bits and trailing bytes all refuse with named errors.",
        "P04-RV-6 PASS: contiguity is enforced in TABLE order, which is "
        "stronger than pairwise disjointness and makes the file layout a "
        "pure function of the chunk set; the reader-side reorder test "
        "swaps ONLY the chunkId fields so the order rule — not the offset "
        "rule — is provably what fires.",
        "",
    ),
    "WBS-004015": (
        "save.container.test.ts (9 tests, TC-0052) green in the SAME "
        "combined CI run as the other five suites (verify 6-stage, 3 "
        "consecutive green runs, 0 failures): pack->read round trip with "
        "the real deflate-6 codec; byte-stable double pack independent of "
        "input order (deterministic (domainCode, chunkId) sort); the chunk "
        "contract — every payload STARTS with a u32 LE stamp equal to the "
        "row's schemaVersion — is enforced by BOTH the packer "
        "(ERR_CHUNK_STAMP) and the reader; the registry is wired into the "
        "reader via the injected resolveChunk resolver (ownership, "
        "checksum scope, derived flag); raw codec-less saves round-trip "
        "with every chunk stored. All 6 listed tasks of the anchor "
        "(004013/004014/004016/004017/004018/004022) report 0 failures in "
        "the one combined run.",
        "P04-RV-6 PASS: the anchor's scope (container + framing + typed-"
        "array serializer + checksum + registry contract so domains can "
        "register state) is fully covered; persisting domain-specific "
        "fields is correctly NOT included (that is P06+ domain work).",
        "",
    ),
    "WBS-004016": (
        "TC-0050 green in repo suite (14 tests, save.soa.test.ts): the "
        "column-major canonical format (u32 schema stamp, column-count + "
        "per-column name/kind declaration, ascending u32 ids, per-column "
        "values at the declared width in the same id order) with the state-"
        "hash canonical float64 encoding (-0 -> +0, NaN -> canonical quiet "
        "NaN). 4500 provinces x 20 float64 columns serialise and read back "
        "BITWISE identical in 10 of 10 seeded runs; two saves of the same "
        "state are byte-identical; save->load->save is byte-identical; "
        "every integer kind (u8/i8/u16/i16/u32/i32 incl. -2147483648 and "
        "4294967295) round-trips exactly; non-ascending or duplicate ids "
        "refuse on BOTH sides (ERR_SOA_IDS); layout drift against the "
        "registered declaration refuses (ERR_SOA_SCHEMA); truncated/"
        "trailing bytes refuse; non-ASCII column names round-trip through "
        "the UTF-8 codec; soaChunkFromEntityStore gathers live rows in "
        "ascending stable-ID order with ONE dense-index pass despite "
        "swap-remove shuffling (and supports column subsets).",
        "P04-RV-6 PASS (risk C, determinism-critical): the serializer "
        "reuses canonicalFloat64Bytes from the state-hash module — one "
        "canonical table, not a near-copy; the dense gather widens integer "
        "columns through Float64Array (exact to 2^53) and the integer "
        "writers mask via ToUint32 semantics, verified at the extremes by "
        "tests; ids are validated STRICTLY ascending on both write and "
        "read.",
        "",
    ),
    "WBS-004017": (
        "TC-0051 green in repo suite (6 tests, save.compression.test.ts): "
        "the method is the spike-recorded deflate-6 (zlib wrapper) — NOT "
        "re-decided; the concrete codec is INJECTED by the host (tests "
        "inject node:zlib exactly as the spike measured it; sim-core stays "
        "platform-pure with zero node: imports); 500 random payloads "
        "(structured float64 columns + uniform random bytes) compress and "
        "decompress to identical bytes in 500 of 500 cases; stored-flag "
        "chunks are read WITHOUT decompression in 100% of cases — proven "
        "with a TRIPWIRE codec whose decompress throws if ever called; "
        "payloads that do not shrink (random bytes) are stored raw via the "
        "CHUNK_FLAG_STORED flag so the file never grows; empty payloads "
        "and raw saves never touch the codec; decompressed-size "
        "contradictions refuse (ERR_CHUNK_SIZE), a compressed chunk with "
        "no codec refuses (ERR_UNSUPPORTED_COMPRESSION) and a codec "
        "exception is wrapped as a named boundary error (ERR_DECOMPRESS), "
        "never leaked raw.",
        "P04-RV-6 PASS: the stored decision uses >= (not >) so a "
        "'compressed' payload of identical size is stored raw — no "
        "ambiguity between the flag and the sizes; the header's method "
        "code and the per-chunk stored flag compose into exactly four "
        "coherent states, all exercised.",
        "",
    ),
    "WBS-004018": (
        "TC-0052 green in repo suite (save.container.test.ts) + the "
        "exhaustive review sweep scripts/save-integrity-sweep.mjs with the "
        "committed artifact tests/artifacts/save-integrity-sweep.json: "
        "checksums over the header (bytes 0..91), every chunk payload over "
        "its registry-declared scope (default uncompressed-payload; "
        "compressed-payload covers the very file bytes) and the schema-"
        "stamp cross-check; the reader stops at the FIRST failing chunk "
        "and the named error carries its id. Acceptance: a single-bit flip "
        "at each of 1000 seeded byte positions is detected in 1000 of 1000 "
        "cases with the reported chunk id matching the damaged chunk "
        "(strict per-flip attribution). STRONGER review evidence: the "
        "exhaustive sweep (every byte x every bit = 12,912 flips) reports "
        "ZERO undetected. Two real holes were found by this review and "
        "CLOSED: deflate final-byte padding bits (decompress identically "
        "but change the file — closed via the compressed-payload checksum "
        "scope of SAV#registry field 6) and the derived flag bit in table "
        "rows (closed via the registry cross-check ERR_CHUNK_FLAGS).",
        "P04-RV-6 PASS (risk C): the padding-bit hole was found "
        "empirically (byte 923: seven bits that decompress identically), "
        "root-caused (deflate pads the final block to the byte boundary) "
        "and closed with a spec-legal mechanism rather than a custom "
        "invention; the compressed-payload scope is the FROZEN registry "
        "field-6 option, and the default scope stays uncompressed-payload "
        "per spec/ADR-0006.",
        "",
    ),
    "WBS-004022": (
        "TC-0053 green in repo suite (6 tests, save.registry.test.ts): "
        "registrations carry EXACTLY the 6 mandatory SAV#registry fields "
        "(domainCode from the 40-code table, chunkId matching "
        "^[A-Z]{3}/[a-z0-9-]+$ and living in the owner's namespace, u32 "
        "schemaVersion >= 1, owner '<domainCode>/<module path>', pure "
        "one-step migrate hook, checksum scope uncompressed/compressed) "
        "plus the execution appendix (serialize/reconstruct callbacks, "
        "optional SoA layout) and the content-inventory derived flag; 200 "
        "registrations with unique ids succeed in 200 of 200 cases with "
        "sequential never-reused numeric ids; 10 duplicate-id and 10 "
        "missing-field registrations are rejected in 20 of 20 cases "
        "(ERR_DUPLICATE_CHUNK_ID — even from another domain, fired as the "
        "FIRST gate — and ERR_MISSING_FIELD naming the field); the listing "
        "is ascending by chunk id regardless of registration order; "
        "malformed patterns, foreign namespaces, unknown domains, bad "
        "owners, bad scopes and non-callable hooks all refuse at "
        "registration time — fail-fast before any save or load; "
        "resolveChunk feeds the container reader (ownership + scope + "
        "derived).",
        "P04-RV-6 PASS: the duplicate gate runs BEFORE field validation "
        "so the spec's 're-registering an existing id — even from another "
        "domain — rejects with ERR_DUPLICATE_CHUNK_ID' holds even when the "
        "duplicate registration also carries other defects; point lookups "
        "only (no Map/Set iteration — LINT-DET-ORDER) with the listing "
        "maintained as a sorted array.",
        "",
    ),
}

CHANGELOG = (
    "CHG-021",
    "2026-12-27",
    "v1.11",
    "Wave completion",
    "P04 wave 6 complete — the SAV container/serializer block CLOSES at 7/7 "
    "(WBS-004013, 004014, 004015, 004016, 004017, 004018, WBS-004022, all "
    "COMPLETED & VERIFIED): the frozen 128-byte FARMSAVE header with the "
    "forward-incompatibility refusal (ERR_FUTURE_VERSION in 100/100), the "
    "48-byte chunk table with contiguous-payload framing (overlaps rejected "
    "10/10), the generic column-major SoA chunk serializer in ascending "
    "stable-ID order (4500x20 float64 bitwise round-trip 10/10; byte-stable "
    "double saves), per-chunk deflate-6 compression with the stored-"
    "uncompressed flag (500/500 lossless round trips; stored chunks read "
    "with ZERO codec calls — tripwire-proven), the three-layer integrity "
    "checksums with first-failing-chunk reporting (1000/1000 seeded flips; "
    "exhaustive sweep 12,912/12,912 with ZERO undetected — the review found "
    "and closed two real holes: deflate padding bits via the compressed-"
    "payload scope, and the derived flag bit via the registry cross-check), "
    "and the fail-fast domain-chunk registry (200/200 registrations, 20/20 "
    "rejections, ascending listing) wired into the reader via resolveChunk. "
    "The anchor (WBS-004015) marks the complete container + serializer + "
    "checksum + registry CONTRACT so domains can register state. 46 new "
    "tests in 6 suites (sim-core total 212), verify 6-stage green in 3 "
    "consecutive runs, sim-core coverage 89.9 lines / 80.3 branches (gate "
    "80/70). P04 now stands at 37/83; the SAV migration/corruption block "
    "(WBS-004019..004021) and the commands/atomic-write block "
    "(WBS-004023..004025) are next.",
    "WBS-004013, WBS-004014, WBS-004015, WBS-004016, WBS-004017, WBS-004018, WBS-004022",
    "P04/SAV container closure: the load path of P27 (slots, validation, "
    "repair policy) and the domain systems of P06+ now build against a "
    "frozen, version-gated, checksummed container and registry contract "
    "instead of ad-hoc formats; the integrity net is proven complete by an "
    "exhaustive sweep artifact. The 2 remaining P02 tasks still need the "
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
    assert updated == 7, f"expected 7 task rows updated, got {updated}"

    cl = wb["12_CHANGELOG"]
    cl.append(list(CHANGELOG))
    wb.save(WB)
    print(f"ledger updated: {updated} tasks -> COMPLETED & VERIFIED; CHG-021 appended")


if __name__ == "__main__":
    main()
