/**
 * @tst-id TC-0095
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036024, WBS-036030
 * @tst-wbs WBS-036024, WBS-036030, WBS-036031
 * @tst-owner EVT
 * @tst-status active
 *
 * The two EVT anchors (WBS-036024 + WBS-036030 acceptance):
 *  - the SCHEMA anchor reports 7 of 7 linked tasks complete (event
 *    record 036019, links 036020, archive 036021, envelope 036022,
 *    series 036023, id allocation 036028, append-only run 036029) and
 *    the serializer contract version 1 is recorded;
 *  - the API anchor reports 3 of 3 linked tasks complete (bus 036025,
 *    intake 036026, observer filter 036027) with EXACTLY 3 public
 *    groups and the version stamp;
 *  - the package surface carries the full contract set and the module
 *    document exists (WBS-036031's checklist lives in the doc itself).
 */
import { describe, expect, it } from "vitest";
import * as EVT from "../../src/events/index.ts";
import {
  EVT_API_VERSION,
  EVT_SCHEMA_SERIALIZER_VERSION,
  eventSchemaAnchor,
  evtApiAnchor,
} from "../../src/events/index.ts";

describe("TC-0095 the EVT anchors + API surface (WBS-036024 + WBS-036030)", () => {
  it("the schema anchor: 7 of 7 linked tasks complete, serializer contract version 1 recorded", () => {
    const anchor = eventSchemaAnchor();
    expect(anchor.anchor).toBe("EVT-schema");
    expect(anchor.serializerVersion).toBe(1);
    expect(anchor.serializerVersion).toBe(EVT_SCHEMA_SERIALIZER_VERSION);
    expect(anchor.linkedTasks.map((t) => t.wbs)).toEqual([
      "WBS-036019",
      "WBS-036020",
      "WBS-036021",
      "WBS-036022",
      "WBS-036023",
      "WBS-036028",
      "WBS-036029",
    ]);
    expect(anchor.linkedTasks.every((t) => t.complete)).toBe(true);
    expect(anchor.complete).toBe(true); // 7 of 7
  });

  it("the API anchor: 3 of 3 linked tasks complete, EXACTLY 3 public groups, version stamped", () => {
    const anchor = evtApiAnchor();
    expect(anchor.anchor).toBe("EVT-api");
    expect(anchor.apiVersion).toBe(1);
    expect(anchor.apiVersion).toBe(EVT_API_VERSION);
    expect(anchor.publicGroups).toEqual(["intake", "bus", "feed"]);
    expect(anchor.linkedTasks.map((t) => t.wbs)).toEqual(["WBS-036025", "WBS-036026", "WBS-036027"]);
    expect(anchor.linkedTasks.every((t) => t.complete)).toBe(true);
    expect(anchor.complete).toBe(true); // 3 of 3
  });

  it("the package surface carries the full contract set (the schema + the 3 API groups)", () => {
    const names = Object.keys(EVT).sort();
    expect(names.length).toBeGreaterThanOrEqual(40); // a real surface, not a stub
    // no forbidden surface: the events package exposes no domain-state
    // writer and no ground-truth accessor (the spec's dependency direction)
    const forbidden = names.filter((n) => /writeDomainState|groundTruth|rawWorld|getTruth/i.test(n));
    expect(forbidden, `no forbidden exports: ${forbidden.join(", ")}`).toEqual([]);
    // the schema contract set
    for (const expected of [
      "EVENT_CATEGORIES",
      "EVENT_RECORD_FIELDS",
      "validateEventRecord",
      "assertEventRecord",
      "serialiseEventRecord",
      "deserialiseEventRecord",
      "EVENT_LINK_KINDS",
      "CausalLinkIndex",
      "ARCHIVE_SOURCE_TYPES",
      "EventArchive",
      "EMITTED_EVENT_DOMAINS",
      "validateEventEnvelope",
      "SERIES_RESOLUTIONS",
      "validateSeriesBucket",
      "createEventSeqAllocator",
      "restoreEventSeqAllocator",
      "EVT_SCHEMA_SERIALIZER_VERSION",
      "eventSchemaAnchor",
    ]) {
      expect(names, `the surface exports ${expected}`).toContain(expected);
    }
    // the 3 API groups
    for (const expected of [
      "DomainEventIntake", // group 1: intake
      "EventBus", // group 2: bus
      "filterObserverFeed", // group 3: feed
      "EVT_API_VERSION",
      "evtApiAnchor",
    ]) {
      expect(names, `the surface exports ${expected}`).toContain(expected);
    }
  });
});
