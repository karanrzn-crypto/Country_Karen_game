/**
 * @tst-id TC-0037
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-002033
 * @tst-wbs WBS-002033
 * @tst-owner KRN
 * @tst-status active
 *
 * Typed error taxonomy and fault envelope (WBS-002033 acceptance):
 *  - EXACTLY 4 error classes, each with EXACTLY 1 handling path;
 *  - 100 of 100 injected internal faults leave the last published
 *    snapshot hash unchanged (commit never runs, the envelope halts);
 *  - plain exceptions inside a step wrap as E-FAULT;
 *  - the other kernel error classes propagate to their own path without
 *    commit (fail-closed);
 *  - after a fault no publish and no further step until reload
 *    (resetWithHash), and the reload hook restores a known-good hash.
 */
import { describe, expect, it } from "vitest";
import {
  CommandRejectionError,
  CorruptInputError,
  ERROR_CLASSES,
  ERROR_CLASS_HANDLING,
  FaultEnvelope,
  HANDLING_PATHS,
  InvariantViolationError,
  InternalFaultError,
  KernelError,
  handlingPathFor,
} from "../src/kernel/errors/taxonomy.ts";

describe("TC-0037 error taxonomy (WBS-002033)", () => {
  it("defines EXACTLY 4 error classes, each with EXACTLY 1 handling path", () => {
    expect(ERROR_CLASSES.length).toBe(4);
    expect(new Set(ERROR_CLASSES).size).toBe(4);
    expect(HANDLING_PATHS.length).toBe(4);
    expect(new Set(HANDLING_PATHS).size).toBe(4);
    // one distinct path per class — the 1:1 mapping of the KRN matrix
    const paths = ERROR_CLASSES.map((cls) => ERROR_CLASS_HANDLING[cls]);
    expect(new Set(paths).size).toBe(4);
    for (const cls of ERROR_CLASSES) {
      expect(HANDLING_PATHS).toContain(handlingPathFor(cls));
    }
  });

  it("each typed error carries its class, its single path, a code and a detail", () => {
    const rejection = new CommandRejectionError("R-GATE-BLOCKED", "parliament blocked the appointment");
    expect(rejection).toBeInstanceOf(KernelError);
    expect(rejection.errorClass).toBe("E-REJECT");
    expect(rejection.handlingPath).toBe("record-result");
    expect(rejection.code).toBe("R-GATE-BLOCKED");
    expect(rejection.detail).toContain("parliament");

    const violation = new InvariantViolationError("INV-S1-STOP", "ledger drift beyond 1e-9", 42);
    expect(violation.errorClass).toBe("E-INVARIANT");
    expect(violation.handlingPath).toBe("record-violation");
    expect(violation.day).toBe(42);

    const corrupt = new CorruptInputError("E-REG-CYCLE", "registration closes a cycle");
    expect(corrupt.errorClass).toBe("E-CORRUPT");
    expect(corrupt.handlingPath).toBe("reject-at-boundary");

    const fault = new InternalFaultError("E-FAULT-UNEXPECTED", "null dereference inside a step");
    expect(fault.errorClass).toBe("E-FAULT");
    expect(fault.handlingPath).toBe("fault-envelope");
    expect(fault.message).toContain("E-FAULT E-FAULT-UNEXPECTED");
  });

  it("100 of 100 injected internal faults leave the last published hash unchanged", () => {
    for (let injection = 0; injection < 100; injection++) {
      const envelope = new FaultEnvelope(`hash-day-${injection}`);
      envelope.publish(`published-${injection}`);
      let committed = false;
      const outcome = envelope.runStep(
        () => {
          throw new InternalFaultError("E-FAULT-INJECTED", `injected fault #${injection}`);
        },
        () => {
          committed = true;
        },
      );
      expect(outcome.committed).toBe(false);
      expect(committed).toBe(false);
      expect(outcome.fault?.code).toBe("E-FAULT-INJECTED");
      expect(envelope.lastPublishedHash).toBe(`published-${injection}`);
      expect(envelope.isHalted).toBe(true);
      expect(envelope.faults).toBe(1);
    }
  });

  it("plain exceptions inside a step wrap as E-FAULT (an unexpected exception IS an internal fault)", () => {
    const envelope = new FaultEnvelope("initial");
    const outcome = envelope.runStep(
      () => {
        throw new TypeError("cannot read properties of undefined");
      },
      () => {
        throw new Error("commit must never run");
      },
    );
    expect(outcome.committed).toBe(false);
    expect(outcome.fault).toBeInstanceOf(InternalFaultError);
    expect(outcome.fault?.code).toBe("E-FAULT-UNEXPECTED");
    expect(outcome.fault?.detail).toContain("TypeError");
    expect(envelope.lastPublishedHash).toBe("initial");
    expect(envelope.lastFault).toBe(outcome.fault);
  });

  it("E-REJECT / E-INVARIANT / E-CORRUPT propagate to their own path — still without commit", () => {
    for (const error of [
      new CommandRejectionError("R-PRE-STATE", "target vanished"),
      new InvariantViolationError("INV-S2-FLAG", "soft invariant tripped", 7),
      new CorruptInputError("E-SAV-CHECKSUM", "save header checksum mismatch"),
    ]) {
      const envelope = new FaultEnvelope("keep-me");
      let committed = false;
      expect(() =>
        envelope.runStep(
          () => {
            throw error;
          },
          () => {
            committed = true;
          },
        ),
      ).toThrow(error);
      expect(committed).toBe(false);
      expect(envelope.lastPublishedHash).toBe("keep-me");
      expect(envelope.isHalted).toBe(false); // the fault envelope is for E-FAULT only
    }
  });

  it("a healthy step commits; publish then updates the last published hash", () => {
    const envelope = new FaultEnvelope("day-0");
    let committed = false;
    const outcome = envelope.runStep(
      () => {
        /* mutate the working buffer */
      },
      () => {
        committed = true;
      },
    );
    expect(outcome.committed).toBe(true);
    expect(committed).toBe(true);
    expect(outcome.fault).toBeNull();
    envelope.publish("day-1");
    expect(envelope.lastPublishedHash).toBe("day-1");
    expect(envelope.isHalted).toBe(false);
  });

  it("after a fault: publish and further steps are refused until resetWithHash", () => {
    const envelope = new FaultEnvelope("good");
    envelope.runStep(
      () => {
        throw new Error("boom");
      },
      () => {
        /* never */
      },
    );
    expect(() => envelope.publish("bad")).toThrow(InternalFaultError);
    expect(() =>
      envelope.runStep(
        () => undefined,
        () => undefined,
      ),
    ).toThrow(InternalFaultError);
    // reload hook (AUTO-056): resume from a known-good hash
    envelope.resetWithHash("reloaded");
    expect(envelope.isHalted).toBe(false);
    expect(envelope.lastPublishedHash).toBe("reloaded");
    let committed = false;
    expect(envelope.runStep(() => undefined, () => {
      committed = true;
    }).committed).toBe(true);
    expect(committed).toBe(true);
    expect(envelope.faults).toBe(1); // the fault count survives the reload (diagnostics)
  });

  it("constructor and publish validate their hash inputs (E-CORRUPT at the boundary)", () => {
    expect(() => new FaultEnvelope("")).toThrow(CorruptInputError);
    const envelope = new FaultEnvelope("ok");
    expect(() => envelope.publish("")).toThrow(CorruptInputError);
  });
});
