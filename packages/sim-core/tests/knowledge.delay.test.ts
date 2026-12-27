/**
 * @tst-id TC-0067
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035022
 * @tst-wbs WBS-035022
 * @tst-owner KNW
 * @tst-status active
 *
 * The information delay model (WBS-035022 acceptance):
 *  - the delay is 0 or more game days for 100% of 200 seeded fixture
 *    pairs, and equals base(channel) + distance(class) exactly;
 *  - all 3 channel types each have a configured value in the (proposed)
 *    default config (and every distance class too);
 *  - unknown channels/distance classes reject with typed errors;
 *  - the proposed calibration matches the spec's publication profiles
 *    (news fast, official statistics slow, diplomatic reporting between).
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng } from "@farmandeh/test-utils";
import { INFO_CHANNELS, DISTANCE_CLASSES, informationDelay } from "../src/knowledge/delay.ts";
import { DEFAULT_KNW_CONFIG, validateKnowledgeConfig } from "../src/knowledge/config.ts";

describe("TC-0067 information delay model (WBS-035022)", () => {
  it("computes a non-negative delay for 100% of 200 seeded fixture pairs", () => {
    const rng = createSeededPrng(20261231);
    const model = DEFAULT_KNW_CONFIG.delay;
    let pairs = 0;
    for (let i = 0; i < 200; i++) {
      const channel = INFO_CHANNELS[rng.int(INFO_CHANNELS.length)] as never;
      const distance = DISTANCE_CLASSES[rng.int(DISTANCE_CLASSES.length)] as never;
      const delay = informationDelay(channel, distance, model);
      pairs += 1;
      expect(Number.isInteger(delay)).toBe(true);
      expect(delay).toBeGreaterThanOrEqual(0);
      expect(delay).toBe(model.baseDays[channel] + model.distanceDays[distance]);
    }
    // plus the full 3x3 cross product (9/9, exact)
    for (const channel of INFO_CHANNELS) {
      for (const distance of DISTANCE_CLASSES) {
        expect(informationDelay(channel, distance, model)).toBe(
          model.baseDays[channel] + model.distanceDays[distance],
        );
      }
    }
    expect(pairs).toBe(200);
  });

  it("configures all 3 channels and all 3 distance classes ((proposed) values)", () => {
    expect(INFO_CHANNELS.length).toBe(3);
    expect(new Set(INFO_CHANNELS).size).toBe(3);
    expect(DISTANCE_CLASSES.length).toBe(3);
    expect(new Set(DISTANCE_CLASSES).size).toBe(3);
    const model = DEFAULT_KNW_CONFIG.delay;
    for (const channel of INFO_CHANNELS) {
      expect(Number.isInteger(model.baseDays[channel])).toBe(true);
      expect(model.baseDays[channel]).toBeGreaterThanOrEqual(0);
    }
    for (const cls of DISTANCE_CLASSES) {
      expect(Number.isInteger(model.distanceDays[cls])).toBe(true);
      expect(model.distanceDays[cls]).toBeGreaterThanOrEqual(0);
    }
    // the proposed calibration profile: news fast, official statistics slow,
    // diplomatic reporting between (spec Public information rows 1 & 8)
    expect(model.baseDays.news).toBeLessThan(model.baseDays["diplomatic-report"]);
    expect(model.baseDays["diplomatic-report"]).toBeLessThan(model.baseDays["official-statistics"]);
    // distance adds, never subtracts
    expect(model.distanceDays.near).toBeLessThanOrEqual(model.distanceDays.mid);
    expect(model.distanceDays.mid).toBeLessThanOrEqual(model.distanceDays.far);
    // the whole default config is valid
    expect(validateKnowledgeConfig(DEFAULT_KNW_CONFIG).valid).toBe(true);
  });

  it("rejects unknown channels, distance classes and broken models (typed)", () => {
    const model = DEFAULT_KNW_CONFIG.delay;
    expect(() => informationDelay("espionage" as never, "near", model)).toThrowError(/KNW-DELAY-CHANNEL/);
    expect(() => informationDelay("news", "very-far" as never, model)).toThrowError(/KNW-DELAY-DISTANCE/);
    expect(() => informationDelay("news", "near", { ...model, baseDays: { ...model.baseDays, news: Number.NaN } })).toThrowError(
      /KNW-DELAY-MODEL/,
    );
    expect(() =>
      informationDelay("news", "far", { ...model, distanceDays: { ...model.distanceDays, far: -1 } }),
    ).toThrowError(/KNW-DELAY-MODEL/);
  });
});
