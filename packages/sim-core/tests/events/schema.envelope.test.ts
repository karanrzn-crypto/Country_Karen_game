/**
 * @tst-id TC-0088
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036022
 * @tst-wbs WBS-036022
 * @tst-owner EVT
 * @tst-status active
 *
 * The domain emission envelope (WBS-036022 acceptance): the envelope
 * rejects 100% of 15 fixtures missing sender or day; accepts 100% of 15
 * valid fixtures; the sender domain is restricted to the closed
 * catalogue of the 10 SIGNED spec rows (WAR rejects until its spec
 * freezes) and every catalogue domain is a member of the kernel's
 * 40-code system registry.
 */
import { describe, expect, it } from "vitest";
import { SYSTEM_CODES } from "../../src/kernel/schema.ts";
import {
  EMITTED_EVENT_DOMAINS,
  EVENT_ENVELOPE_FIELDS,
  assertEventEnvelope,
  isEmittedEventDomain,
  validateEventEnvelope,
} from "../../src/events/schema/envelope.ts";
import type { EventEnvelope } from "../../src/events/schema/envelope.ts";

function validEnvelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    senderDomain: "DIP",
    eventId: 1,
    category: "state-change",
    payloadRef: 42,
    emissionDay: 120,
    ...overrides,
  };
}

describe("TC-0088 the domain emission envelope (WBS-036022)", () => {
  it("the sender catalogue is exactly the 10 signed spec rows and every member is a registered system code", () => {
    expect(EMITTED_EVENT_DOMAINS).toEqual(["DIP", "TER", "POL", "ELE", "ORG", "CTY", "CLM", "HHD", "MKT", "AGR"]);
    expect(EMITTED_EVENT_DOMAINS.length).toBe(10);
    expect(EMITTED_EVENT_DOMAINS.includes("WAR" as never)).toBe(false); // pending its spec freeze (RV-8 clause 4)
    for (const domain of EMITTED_EVENT_DOMAINS) {
      expect((SYSTEM_CODES as readonly string[]).includes(domain), `${domain} is in the 40-code registry`).toBe(true);
      expect(isEmittedEventDomain(domain)).toBe(true);
    }
    expect(isEmittedEventDomain("WAR")).toBe(false);
    expect(isEmittedEventDomain("KRN")).toBe(false); // a kernel code is not an emitter
    expect(EVENT_ENVELOPE_FIELDS).toEqual(["senderDomain", "eventId", "category", "payloadRef", "emissionDay"]);
  });

  it("accepts 100% of the 15 valid fixtures (every catalogue domain exercised)", () => {
    const fixtures: EventEnvelope[] = [
      validEnvelope(), // DIP WarDeclared-shaped
      validEnvelope({ senderDomain: "DIP", eventId: 2, category: "scheduled" }),
      validEnvelope({ senderDomain: "TER", eventId: 3, payloadRef: 0 }),
      validEnvelope({ senderDomain: "POL", eventId: 4, category: "emergent", emissionDay: 0 }),
      validEnvelope({ senderDomain: "ELE", eventId: 5, category: "scheduled" }),
      validEnvelope({ senderDomain: "ORG", eventId: 6, category: "conditional" }),
      validEnvelope({ senderDomain: "CTY", eventId: 7, category: "state-change" }),
      validEnvelope({ senderDomain: "CLM", eventId: 8, category: "random" }),
      validEnvelope({ senderDomain: "HHD", eventId: 9, category: "state-change" }),
      validEnvelope({ senderDomain: "MKT", eventId: 10, category: "state-change", payloadRef: 0xffff_ffff }),
      validEnvelope({ senderDomain: "AGR", eventId: 11, category: "conditional", emissionDay: 36_500 }),
      validEnvelope({ eventId: 0, payloadRef: 0 }), // boundary zeros
      validEnvelope({ emissionDay: 0 }), // day 0 is a legal game day
      validEnvelope({ category: "random" }),
      validEnvelope({ eventId: 0xffff_ffff }), // u32 ceiling
    ];
    expect(fixtures.length).toBe(15);
    for (const fixture of fixtures) {
      const report = validateEventEnvelope(fixture);
      expect(report.valid, `fixture ${JSON.stringify(fixture)} must be valid`).toBe(true);
      expect(assertEventEnvelope(fixture)).toBe(fixture);
    }
  });

  it("rejects 100% of the 15 fixtures missing sender or day with the named field errors", () => {
    const bothMissing: Record<string, unknown> = { ...validEnvelope() };
    delete bothMissing.senderDomain;
    delete bothMissing.emissionDay;
    const missing: Array<{ fixture: unknown; code: string; because: string }> = [
      { fixture: { ...validEnvelope(), senderDomain: undefined }, code: "EVT-ENVELOPE-MISSING-FIELD", because: "missing sender" },
      { fixture: { ...validEnvelope(), emissionDay: undefined }, code: "EVT-ENVELOPE-MISSING-FIELD", because: "missing day" },
      { fixture: bothMissing, code: "EVT-ENVELOPE-MISSING-FIELD", because: "missing both (constructed by key deletion)" },
      { fixture: { eventId: 1, category: "state-change", payloadRef: 1, emissionDay: 2 }, code: "EVT-ENVELOPE-MISSING-FIELD", because: "no sender key at all" },
      { fixture: { senderDomain: "DIP", eventId: 1, category: "state-change", payloadRef: 1 }, code: "EVT-ENVELOPE-MISSING-FIELD", because: "no day key at all" },
      { fixture: { ...validEnvelope(), senderDomain: null }, code: "EVT-ENVELOPE-SENDER-DOMAIN", because: "null sender" },
      { fixture: { ...validEnvelope(), emissionDay: null }, code: "EVT-ENVELOPE-EMISSION-DAY", because: "null day" },
      { fixture: { ...validEnvelope(), emissionDay: -1 }, code: "EVT-ENVELOPE-EMISSION-DAY", because: "negative day" },
      { fixture: { ...validEnvelope(), emissionDay: 1.5 }, code: "EVT-ENVELOPE-EMISSION-DAY", because: "fractional day" },
      { fixture: { ...validEnvelope(), emissionDay: Number.NaN }, code: "EVT-ENVELOPE-EMISSION-DAY", because: "NaN day" },
      { fixture: { ...validEnvelope(), senderDomain: "war" }, code: "EVT-ENVELOPE-SENDER-DOMAIN", because: "case-mangled domain" },
      { fixture: { ...validEnvelope(), senderDomain: "WAR" }, code: "EVT-ENVELOPE-SENDER-DOMAIN", because: "WAR is pending its spec freeze" },
      { fixture: { ...validEnvelope(), senderDomain: "EVT" }, code: "EVT-ENVELOPE-SENDER-DOMAIN", because: "EVT is not an emitter (self-emission refused)" },
      { fixture: { ...validEnvelope(), senderDomain: "" }, code: "EVT-ENVELOPE-SENDER-DOMAIN", because: "empty sender" },
      { fixture: null, code: "EVT-ENVELOPE-NOT-OBJECT", because: "null envelope" },
    ];
    expect(missing.length).toBe(15);
    for (const { fixture, code, because } of missing) {
      const report = validateEventEnvelope(fixture);
      expect(report.valid, `the fixture (${because}) must be invalid`).toBe(false);
      expect(
        report.issues.some((issue) => issue.code === code),
        `the fixture (${because}) reports ${code} (got ${JSON.stringify(report.issues.map((i) => i.code))})`,
      ).toBe(true);
      expect(() => assertEventEnvelope(fixture)).toThrow();
    }
  });

  it("rejects the remaining field families with named errors (unknown field, unknown category, bad ids)", () => {
    expect(validateEventEnvelope({ ...validEnvelope(), note: "x" }).issues.map((i) => i.code)).toContain("EVT-ENVELOPE-UNKNOWN-FIELD");
    expect(validateEventEnvelope({ ...validEnvelope(), category: "miracle" as never }).issues.map((i) => i.code)).toContain("EVT-ENVELOPE-CATEGORY");
    expect(validateEventEnvelope({ ...validEnvelope(), category: undefined }).issues.map((i) => i.code)).toContain("EVT-ENVELOPE-MISSING-FIELD");
    expect(validateEventEnvelope({ ...validEnvelope(), eventId: -1 }).issues.map((i) => i.code)).toContain("EVT-ENVELOPE-EVENT-ID");
    expect(validateEventEnvelope({ ...validEnvelope(), eventId: 1.5 }).issues.map((i) => i.code)).toContain("EVT-ENVELOPE-EVENT-ID");
    expect(validateEventEnvelope({ ...validEnvelope(), payloadRef: -1 }).issues.map((i) => i.code)).toContain("EVT-ENVELOPE-PAYLOAD-REF");
    // every problem is reported together, not just the first (a full valid
    // envelope with exactly TWO defects: a bad sender and a bad event id)
    const report = validateEventEnvelope({ ...validEnvelope(), eventId: -1, senderDomain: "WAR" });
    expect(report.issues.length).toBe(2);
    expect(report.issues.map((i) => i.code).sort()).toEqual(["EVT-ENVELOPE-EVENT-ID", "EVT-ENVELOPE-SENDER-DOMAIN"]);
  });
});
