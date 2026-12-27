/**
 * packages/sim-core/src/events/bus/bus.ts — the event bus with routing
 * by category and scope (WBS-036025, EVT#outputs, AUTO-041, RISK-046).
 *
 * Publish/subscribe routing between registered events and subscribers:
 * a subscription matches a published record when
 *   1. the record's category is in the subscription's category list
 *      (an EMPTY list is the explicit wildcard — all 5 categories);
 *   2. the record's scope level is in the subscription's scope-level
 *      list (an EMPTY list is the wildcard — all 4 levels);
 *   3. when the subscription pins scope ids, AT LEAST ONE of the
 *      record's scope entity ids is pinned (an EMPTY pin list matches
 *      any ids; a pinned subscription never matches a zero-id scope —
 *      there is nothing to intersect).
 * A non-matching subscriber receives NOTHING (the acceptance's "0
 * deliveries to non-matching scope").
 *
 * ORDERED DELIVERY PER DAY: publish() validates the record (ONE code
 * path — validateEventRecord, WBS-036019) and queues it; dispatch()
 * flushes the pending queue and returns the deliveries in the canonical
 * order — publication order first (the callers emit in ascending
 * stable-id order per ADR-0004, which the deterministic counter turns
 * into the ordinal order), then ascending subscriberId within one
 * event, with same-subscriber subscriptions in subscription order.
 * The order is a pure function of the (publish, subscribe) sequence:
 * 20 rebuilt buses with the same sequence produce identical delivery
 * arrays (the acceptance's order check). The subscriptions live in a
 * SORTED array keyed by subscriberId — iteration is over insertion-
 * ordered arrays only, never an unordered container (the same
 * discipline as the kernel's ordered module).
 *
 * Consumers' business logic, notification priorities and suppression
 * windows are EXCLUDED per the task boundary (the P25/P26 news layers,
 * WBS-036053/036054/036060).
 *
 * Determinism: pure data structure — no clock, no randomness.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { isEventCategory, isEventScopeLevel, stringifyUnknown, validateEventRecord } from "../schema/event.ts";
import type { EventCategory, EventRecord, EventScopeLevel } from "../schema/event.ts";

const MAX_U32 = 0xffff_ffff;

/** One subscription — the 3-part filter of the routing rules. */
export interface EventSubscription {
  /** The stable u32 subscriber id (the delivery-order key). */
  readonly subscriberId: number;
  /** The category filter — EMPTY means all 5 categories (wildcard). */
  readonly categories: readonly EventCategory[];
  /** The scope-level filter — EMPTY means all 4 levels (wildcard). */
  readonly scopeLevels: readonly EventScopeLevel[];
  /** The pinned scope ids — EMPTY means any ids (wildcard). */
  readonly scopeIds: readonly number[];
}

/** One delivery — which subscriber received which record ordinal. */
export interface EventDelivery {
  /** The delivered record's ordinal (publication order). */
  readonly seq: bigint;
  /** The receiving subscriber's id (ascending within one record). */
  readonly subscriberId: number;
}

interface StoredSubscription {
  readonly sub: EventSubscription;
  /** The subscription sequence — the stable tiebreak of one subscriber. */
  readonly order: number;
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_U32;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Does one subscription match one published record? (the 3 rules) */
function matches(sub: EventSubscription, record: EventRecord): boolean {
  if (sub.categories.length > 0 && !sub.categories.includes(record.category)) {
    return false;
  }
  if (sub.scopeLevels.length > 0 && !sub.scopeLevels.includes(record.scope.level)) {
    return false;
  }
  if (sub.scopeIds.length > 0) {
    let hit = false;
    for (const id of record.scope.entityIds) {
      if (sub.scopeIds.includes(id)) {
        hit = true;
        break;
      }
    }
    if (!hit) {
      return false;
    }
  }
  return true;
}

/**
 * The event bus. Writes: subscribe/unsubscribe/publish; the ONLY flush
 * is dispatch() (which clears the pending queue — a delivery happens
 * exactly once per publication).
 */
export class EventBus {
  /** Subscriptions sorted by (subscriberId, order) — the delivery order. */
  private readonly subs: StoredSubscription[] = [];
  /** Subscription id membership: "subscriberId:order" (point lookups). */
  private readonly subIds = new Set<string>();
  /** The pending publications, in publish order. */
  private readonly pending: EventRecord[] = [];
  private nextOrder = 0;

  /** Number of active subscriptions. */
  get subscriptionCount(): number {
    return this.subs.length;
  }

  /** Number of pending (published, not yet dispatched) records. */
  get pendingCount(): number {
    return this.pending.length;
  }

  /**
   * Validate and register one subscription. Rejections are NAMED:
   * EVT-SUB-NOT-OBJECT / EVT-SUB-UNKNOWN-FIELD / EVT-SUB-MISSING-FIELD /
   * EVT-SUB-SUBSCRIBER-ID (u32) / EVT-SUB-FILTER-INVALID (a category or
   * level outside its closed table, a non-u32 or duplicate pinned id) /
   * EVT-SUB-DUPLICATE (the exact same filter is already registered).
   */
  subscribe(subscription: unknown): EventSubscription {
    if (!isPlainObject(subscription)) {
      throw new CorruptInputError(
        "EVT-SUB-NOT-OBJECT",
        `a subscription must be a plain object with exactly 4 fields, got ${typeof subscription}`,
      );
    }
    // exact shape, order-independent: unknown fields reject, missing
    // fields reject (the set-based sweep, like the record validator)
    const known = new Set<string>(["subscriberId", "categories", "scopeLevels", "scopeIds"]);
    for (const key of Object.keys(subscription)) {
      if (!known.has(key)) {
        throw new CorruptInputError(
          "EVT-SUB-UNKNOWN-FIELD",
          `unknown field "${key}" — a subscription carries exactly the 4 fields subscriberId, categories, scopeLevels, scopeIds`,
        );
      }
    }
    const { subscriberId, categories, scopeLevels, scopeIds } = subscription as Record<string, unknown>;
    if (subscriberId === undefined || categories === undefined || scopeLevels === undefined || scopeIds === undefined) {
      throw new CorruptInputError(
        "EVT-SUB-MISSING-FIELD",
        "a subscription carries all 4 fields — an empty filter list is the wildcard, an absent one is malformed",
      );
    }
    if (!isU32(subscriberId)) {
      throw new CorruptInputError(
        "EVT-SUB-SUBSCRIBER-ID",
        `the subscriber id must be a stable u32, got ${String(subscriberId)}`,
      );
    }
    const checkList = (value: unknown, name: string, guard: (v: unknown) => boolean, table: readonly string[]): readonly string[] => {
      if (!Array.isArray(value)) {
        throw new CorruptInputError(
          "EVT-SUB-FILTER-INVALID",
          `the ${name} filter must be an array (EMPTY = wildcard), got ${typeof value}`,
        );
      }
      const seen = new Set<string>();
      for (const entry of value) {
        if (!guard(entry)) {
          throw new CorruptInputError(
            "EVT-SUB-FILTER-INVALID",
            `every ${name} filter entry must be one of the closed table (${table.join(", ")}), got ${stringifyUnknown(entry)}`,
          );
        }
        if (seen.has(entry as string)) {
          throw new CorruptInputError(
            "EVT-SUB-FILTER-INVALID",
            `duplicate ${name} filter entry ${stringifyUnknown(entry)} — a filter is a set`,
          );
        }
        seen.add(entry as string);
      }
      return value as readonly string[];
    };
    const cats = checkList(categories, "categories", isEventCategory, ["state-change", "scheduled", "random", "conditional", "emergent"]) as readonly EventCategory[];
    const levels = checkList(scopeLevels, "scopeLevels", isEventScopeLevel, ["province", "country", "region", "global"]) as readonly EventScopeLevel[];
    if (!Array.isArray(scopeIds)) {
      throw new CorruptInputError(
        "EVT-SUB-FILTER-INVALID",
        `the scopeIds filter must be an array of pinned u32 ids (EMPTY = wildcard), got ${typeof scopeIds}`,
      );
    }
    const pinned = new Set<number>();
    for (const id of scopeIds) {
      if (!isU32(id)) {
        throw new CorruptInputError(
          "EVT-SUB-FILTER-INVALID",
          `every pinned scope id must be a u32, got ${String(id)}`,
        );
      }
      if (pinned.has(id)) {
        throw new CorruptInputError(
          "EVT-SUB-FILTER-INVALID",
          `duplicate pinned scope id ${String(id)} — a pin list is a set`,
        );
      }
      pinned.add(id);
    }
    const typed: EventSubscription = Object.freeze({
      subscriberId,
      categories: Object.freeze([...cats]),
      scopeLevels: Object.freeze([...levels]),
      scopeIds: Object.freeze([...scopeIds]),
    });
    const order = this.nextOrder;
    const id = `${String(subscriberId)}:${String(order)}`;
    // duplicate: the EXACT same filter for the same subscriber
    for (const stored of this.subs) {
      if (
        stored.sub.subscriberId === typed.subscriberId &&
        stored.sub.categories.length === typed.categories.length &&
        stored.sub.categories.every((c) => typed.categories.includes(c)) &&
        stored.sub.scopeLevels.length === typed.scopeLevels.length &&
        stored.sub.scopeLevels.every((l) => typed.scopeLevels.includes(l)) &&
        stored.sub.scopeIds.length === typed.scopeIds.length &&
        stored.sub.scopeIds.every((i) => typed.scopeIds.includes(i))
      ) {
        throw new CorruptInputError(
          "EVT-SUB-DUPLICATE",
          `the subscriber ${String(typed.subscriberId)} already registered this exact filter — a duplicate subscription would double-deliver`,
        );
      }
    }
    // validated — insert SORTED by (subscriberId, order): binary search
    let lo = 0;
    let hi = this.subs.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const stored = this.subs[mid] as StoredSubscription;
      if (
        stored.sub.subscriberId < typed.subscriberId ||
        (stored.sub.subscriberId === typed.subscriberId && stored.order < order)
      ) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    this.subs.splice(lo, 0, { sub: typed, order });
    this.subIds.add(id);
    this.nextOrder += 1;
    return typed;
  }

  /**
   * Remove the EXACT subscription (the same 4 fields) — returns true when
   * a subscription was removed, false when it is not registered.
   */
  unsubscribe(subscription: EventSubscription): boolean {
    for (let i = 0; i < this.subs.length; i += 1) {
      const stored = this.subs[i] as StoredSubscription;
      if (
        stored.sub.subscriberId === subscription.subscriberId &&
        stored.sub.categories.length === subscription.categories.length &&
        stored.sub.categories.every((c) => subscription.categories.includes(c)) &&
        stored.sub.scopeLevels.length === subscription.scopeLevels.length &&
        stored.sub.scopeLevels.every((l) => subscription.scopeLevels.includes(l)) &&
        stored.sub.scopeIds.length === subscription.scopeIds.length &&
        stored.sub.scopeIds.every((id) => subscription.scopeIds.includes(id))
      ) {
        this.subIds.delete(`${String(stored.sub.subscriberId)}:${String(stored.order)}`);
        this.subs.splice(i, 1);
        return true;
      }
    }
    return false;
  }

  /**
   * Validate and queue one record for delivery (ONE validation path —
   * the record validator of WBS-036019; a rejection throws the record's
   * own named error and NOTHING is queued).
   */
  publish(record: unknown): bigint {
    const typed = validateEventRecord(record);
    if (!typed.valid) {
      const first = typed.issues[0];
      throw new CorruptInputError(
        (first as { code: string }).code,
        `publish refused — the record is invalid (${(first as { code: string }).code} at ${(first as { path: string }).path})`,
      );
    }
    this.pending.push(record as EventRecord);
    return (record as EventRecord).seq;
  }

  /**
   * Flush the pending queue in the canonical delivery order and CLEAR it
   * (every publication delivers exactly once). The order: publication
   * order first, then ascending (subscriberId, subscription order).
   */
  dispatch(): readonly EventDelivery[] {
    const deliveries: EventDelivery[] = [];
    for (const record of this.pending) {
      for (const stored of this.subs) {
        if (matches(stored.sub, record)) {
          deliveries.push(Object.freeze({ seq: record.seq, subscriberId: stored.sub.subscriberId }));
        }
      }
    }
    this.pending.length = 0;
    return deliveries;
  }
}
