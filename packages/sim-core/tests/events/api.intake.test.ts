/**
 * @tst-id TC-0093
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036026
 * @tst-wbs WBS-036026
 * @tst-owner EVT
 * @tst-status active
 *
 * The domain event intake (WBS-036026 acceptance): 30 valid envelopes
 * are accepted (with the deterministic ordinal allocation); 20 invalid
 ones are rejected with NAMED reason codes; 0 silent drops (accepted +
 * rejected === calls, every rejection recorded in the ledger).
 */
import { describe, expect, it } from "vitest";
import { createEventSeqAllocator } from "../../src/events/ids/alloc.ts";
import { DomainEventIntake } from "../../src/events/api/intake.ts";
import type { EventEnvelope } from "../../src/events/schema/envelope.ts";

const SEED = 0x00ff_00ff_00ff_00ffn;

function validEnvelope(seq: number): EventEnvelope {
  const domains = ["DIP", "TER", "POL", "ELE", "ORG", "CTY", "CLM", "HHD", "MKT", "AGR"] as const;
  const categories = ["state-change", "scheduled", "random", "conditional", "emergent"] as const;
  return {
    senderDomain: domains[seq % 10] as (typeof domains)[number],
    eventId: seq % 65536,
    category: categories[seq % 5] as (typeof categories)[number],
    payloadRef: seq,
    emissionDay: seq,
  };
}

describe("TC-0093 the domain event intake (WBS-036026)", () => {
  it("accepts 100% of the 30 valid envelopes with deterministic ordinals", () => {
    const intake = new DomainEventIntake(createEventSeqAllocator(SEED));
    const results = [];
    for (let i = 0; i < 30; i += 1) {
      const result = intake.intake(validEnvelope(i));
      expect(result.accepted, `envelope ${i} accepts`).toBe(true);
      if (result.accepted) {
        expect(result.seq).toBe(BigInt(i + 1)); // the run counter, in intake order
        expect(result.envelope).toEqual(validEnvelope(i));
        results.push(result);
      }
    }
    expect(results.length).toBe(30);
    expect(intake.accepted).toBe(30);
    expect(intake.rejected).toBe(0);
    // the same seed + the same intake sequence reproduces the ordinals exactly
    const replay = new DomainEventIntake(createEventSeqAllocator(SEED));
    for (let i = 0; i < 30; i += 1) {
      const result = replay.intake(validEnvelope(i));
      expect(result.accepted).toBe(true);
      if (result.accepted) {
        expect(result.seq).toBe(BigInt(i + 1));
      }
    }
  });

  it("rejects 100% of the 20 invalid envelopes with named reason codes and records every rejection", () => {
    const intake = new DomainEventIntake(createEventSeqAllocator(SEED));
    intake.intake(validEnvelope(0)); // one accepted first (seq 1)
    const invalid: Array<{ envelope: unknown; code: string; because: string }> = [
      { envelope: null, code: "EVT-INTAKE-NOT-OBJECT", because: "null envelope" },
      { envelope: "DIP", code: "EVT-INTAKE-NOT-OBJECT", because: "string envelope" },
      { envelope: [], code: "EVT-INTAKE-NOT-OBJECT", because: "array envelope" },
      { envelope: { ...validEnvelope(1), senderDomain: undefined }, code: "EVT-INTAKE-MISSING-FIELD", because: "missing sender" },
      { envelope: { ...validEnvelope(2), emissionDay: undefined }, code: "EVT-INTAKE-MISSING-FIELD", because: "missing day" },
      { envelope: { ...validEnvelope(3), senderDomain: "WAR" }, code: "EVT-INTAKE-SENDER-DOMAIN", because: "WAR pending its spec freeze" },
      { envelope: { ...validEnvelope(4), senderDomain: "UIX" }, code: "EVT-INTAKE-SENDER-DOMAIN", because: "UIX is not an emitter" },
      { envelope: { ...validEnvelope(5), category: "miracle" as never }, code: "EVT-INTAKE-CATEGORY", because: "unknown category" },
      { envelope: { ...validEnvelope(6), category: "" as never }, code: "EVT-INTAKE-CATEGORY", because: "empty category" },
      { envelope: { ...validEnvelope(7), category: undefined }, code: "EVT-INTAKE-MISSING-FIELD", because: "category absent" },
      { envelope: { ...validEnvelope(8), eventId: -1 }, code: "EVT-INTAKE-EVENT-ID", because: "negative event id" },
      { envelope: { ...validEnvelope(9), eventId: 1.5 }, code: "EVT-INTAKE-EVENT-ID", because: "fractional event id" },
      { envelope: { ...validEnvelope(10), payloadRef: -3 }, code: "EVT-INTAKE-PAYLOAD-REF", because: "negative payload ref" },
      { envelope: { ...validEnvelope(11), payloadRef: "x" as never }, code: "EVT-INTAKE-PAYLOAD-REF", because: "string payload ref" },
      { envelope: { ...validEnvelope(12), emissionDay: -1 }, code: "EVT-INTAKE-EMISSION-DAY", because: "negative day" },
      { envelope: { ...validEnvelope(13), emissionDay: Number.NaN }, code: "EVT-INTAKE-EMISSION-DAY", because: "NaN day" },
      { envelope: { ...validEnvelope(14), note: "hi" }, code: "EVT-INTAKE-UNKNOWN-FIELD", because: "unknown field" },
      { envelope: { ...validEnvelope(15), eventId: undefined }, code: "EVT-INTAKE-MISSING-FIELD", because: "eventId absent" },
      { envelope: { eventId: 1, category: "state-change", payloadRef: 1, emissionDay: 1 }, code: "EVT-INTAKE-MISSING-FIELD", because: "sender key absent entirely" },
      { envelope: { senderDomain: "DIP", eventId: 1, category: "state-change", payloadRef: 1 }, code: "EVT-INTAKE-MISSING-FIELD", because: "day key absent entirely" },
    ];
    expect(invalid.length).toBe(20);
    for (const { envelope, code, because } of invalid) {
      const result = intake.intake(envelope);
      expect(result.accepted, `the envelope (${because}) rejects`).toBe(false);
      if (!result.accepted) {
        expect(result.code, `${because} reports ${code}`).toBe(code);
        expect(result.message.length).toBeGreaterThan(0);
      }
    }
    // 0 silent drops: accepted + rejected === 1 + 20 calls, and the ledger
    // holds every rejection in order with its code
    expect(intake.accepted).toBe(1);
    expect(intake.rejected).toBe(20);
    expect(intake.accepted + intake.rejected).toBe(21);
    const ledger = intake.rejectionLog();
    expect(ledger.length).toBe(20);
    for (let i = 0; i < ledger.length; i += 1) {
      const expectedCode = (invalid[i] as { code: string }).code;
      expect(ledger[i]?.code, `ledger entry ${i} carries ${expectedCode}`).toBe(expectedCode);
    }
    // the ledger summarises the envelope where readable
    expect(ledger[2]?.senderDomain).toBeUndefined(); // a null envelope has no readable domain
    expect(ledger[5]?.senderDomain).toBe("WAR"); // the WAR rejection keeps the (unsigned) domain in its summary
    expect(ledger[10]?.eventId).toBe(-1);
    // the accepted ordinal sequence continued undisturbed through the rejections
    const after = intake.intake(validEnvelope(99));
    expect(after.accepted).toBe(true);
    if (after.accepted) {
      expect(after.seq).toBe(2n);
    }
  });
});
