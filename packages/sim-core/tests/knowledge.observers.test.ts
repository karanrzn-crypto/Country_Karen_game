/**
 * @tst-id TC-0061
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035015
 * @tst-wbs WBS-035015
 * @tst-owner KNW
 * @tst-status active
 *
 * Observer classes and visibility levels (WBS-035015 acceptance):
 *  - the observer enum has EXACTLY 3 classes (own government, foreign
 *    government, player);
 *  - the visibility enum has 6 levels (the spec's minimum is 5);
 *  - 20 of 20 unknown values are rejected with typed boundary errors
 *    (10 observer + 10 level) — never a silent default;
 *  - the ceiling helper: own subject -> L5 (owner truth), foreign subject
 *    -> the config ceiling (the player has no channel beyond their
 *    state's AI — AUTO-042).
 */
import { describe, expect, it } from "vitest";
import {
  OBSERVER_CLASSES,
  VISIBILITY_LEVELS,
  parseObserverClass,
  parseVisibilityLevel,
  visibilityRank,
  maxVisibilityFor,
} from "../src/knowledge/observers.ts";

describe("TC-0061 observer classes + visibility levels (WBS-035015)", () => {
  it("freezes the tables: exactly 3 observer classes, 6 visibility levels", () => {
    expect(OBSERVER_CLASSES.length).toBe(3);
    expect(new Set(OBSERVER_CLASSES).size).toBe(3);
    expect(OBSERVER_CLASSES).toEqual(["own-government", "foreign-government", "player"]);
    expect(VISIBILITY_LEVELS.length).toBeGreaterThanOrEqual(5); // spec minimum 5
    expect(VISIBILITY_LEVELS.length).toBe(6);
    expect(new Set(VISIBILITY_LEVELS).size).toBe(6);
    // ranks ascend L0..L5 exactly as the table order
    for (let i = 0; i < VISIBILITY_LEVELS.length; i++) {
      expect(visibilityRank(VISIBILITY_LEVELS[i] as never)).toBe(i);
    }
  });

  it("rejects 20 of 20 unknown values with typed errors (no silent defaults)", () => {
    const badObservers: unknown[] = [
      "", "observer", "government", "player-class", "ai", "ai-government",
      "Player", "PLAYER", null, 3,
    ];
    const badLevels: unknown[] = [
      "", "L0", "unknown", "level0", "L6-direct", "L99",
      "l1-rumor", "rumor", null, 7,
    ];
    expect(badObservers.length + badLevels.length).toBe(20);
    for (const value of badObservers) {
      expect(() => parseObserverClass(value), `${String(value)} is not an observer class`).toThrowError(
        /KNW-OBSERVER-CLASS/,
      );
    }
    for (const value of badLevels) {
      expect(() => parseVisibilityLevel(value), `${String(value)} is not a visibility level`).toThrowError(
        /KNW-VISIBILITY-LEVEL/,
      );
    }
    // the closed tables accept their own members
    for (const cls of OBSERVER_CLASSES) expect(parseObserverClass(cls)).toBe(cls);
    for (const level of VISIBILITY_LEVELS) expect(parseVisibilityLevel(level)).toBe(level);
  });

  it("maxVisibilityFor: own subject is L5 truth, foreign subject is the ceiling", () => {
    // own data is owner truth (class 1) — for every observer class
    for (const cls of OBSERVER_CLASSES) {
      expect(maxVisibilityFor(cls, true, "L4-official")).toBe("L5-direct");
    }
    // foreign subjects share one ceiling (player parity — AUTO-042)
    for (const cls of OBSERVER_CLASSES) {
      expect(maxVisibilityFor(cls, false, "L4-official")).toBe("L4-official");
      expect(maxVisibilityFor(cls, false, "L3-report-based")).toBe("L3-report-based");
    }
    // the ceiling itself must be a valid level
    expect(() => maxVisibilityFor("player", false, "L9" as never)).toThrowError(/KNW-VISIBILITY-LEVEL/);
    expect(() => maxVisibilityFor("ai" as never, false, "L4-official")).toThrowError(/KNW-OBSERVER-CLASS/);
  });
});
