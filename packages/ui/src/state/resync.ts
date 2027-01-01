/**
 * packages/ui/src/state/resync.ts — the stale-snapshot detection and the
 * resync flow after a sequence gap or a Worker restart (WBS-038045,
 * UIX#Data-flow rule 4, AUTO-048/AUTO-055).
 *
 * THE RULE (the spec's own words): "a sequence gap or a Worker restart
 * ⇒ request a full snapshot + show the stale-data indicator until the
 * resync completes; no panel is reported as current after a resync"
 * — i.e. while the resync window is open EVERY panel renders the stale
 * indicator, and the window closes only when a fresh snapshot has
 * successfully seeded the view-model store.
 *
 * THE TRIGGERS:
 *   1. SEQUENCE GAP — the view-model store itself flags `needsResync`
 *      when a delta jumps over a sequence number (WBS-038043's
 *      UIX-VM-SEQ-GAP). This controller WATCHES the store (a Zustand
 *      subscription) and opens a resync episode.
 *   2. WORKER RESTART — the host (the Worker wiring layer) calls
 *      `onWorkerRestart()` when it learns the simulation Worker was
 *      restarted. The store is RESET: the fresh Worker publishes a NEW
 *      sequence starting over, and the old store would refuse its first
 *      snapshot as a stale replay (seq <= lastSeq) — the lineage is
 *      broken, so the tables must be reseeded, not patched.
 *
 * THE REQUEST (exactly one per episode): opening an episode sends ONE
 * `{ kind: "snapshot-request", reason, lastSeq }` message on the injected
 * channel (a structural mirror of the Worker message contract — the
 * Worker side is KRN wiring, later waves). The one refinement: a Worker
 * restart SUPERSEDES an open episode (the outstanding request was
 * addressed to a dead process), so each restart signal sends its own
 * request after resetting the store. A sequence gap NEVER duplicates a
 * request while an episode is open (the store refuses every delta until
 * the snapshot arrives, so at most one gap can be observed per episode).
 *
 * THE STALE INDICATOR: `getStaleness()` is the single source panels read
 * — `{ stale, reason, lastSeq, requestsSent }`. While an episode is open
 * `stale` is true for 100% of the window (from the trigger instant to the
 * snapshot apply); after the resync completes it is false and every panel
 * reports current again. The indicator LABEL is an externalized catalogue
 * key (UIX#I18n — RESYNC_LABEL_KEYS below; the component wave renders it,
 * this module stays DOM-free).
 *
 * DETERMINISM: the controller is a pure observer of the store — no clock,
 * no randomness; episode transitions are synchronous store-subscription
 * callbacks. The controller state is a frozen record replaced atomically
 * (never mutated in place).
 */

import type { StoreApi } from "zustand/vanilla";
import type { ViewModelState } from "./viewModel.ts";

/** The typed refusal (CS-09) — the controller's own rejections. */
export type ResyncRefusalCode =
  | "UIX-RS-CHANNEL" // the injected channel is not a postMessage-capable object
  | "UIX-RS-STORE"; // the injected store does not carry the view-model fields

export class ResyncRefusal extends Error {
  readonly code: ResyncRefusalCode;
  constructor(code: ResyncRefusalCode, message: string) {
    super(message);
    this.name = "ResyncRefusal";
    this.code = code;
  }
}

/** Why a resync episode opened (UIX#Data-flow rule 4 — the two causes). */
export type StaleReason = "seq-gap" | "worker-restart";

/**
 * The Worker message port — a structural mirror of the channel the host
 * owns (postMessage only; the Worker side is KRN wiring of later waves).
 */
export interface SnapshotRequestChannel {
  postMessage(message: unknown): void;
}

/** The snapshot request message this controller emits (frozen shape). */
export interface SnapshotRequestMessage {
  readonly kind: "snapshot-request";
  readonly reason: StaleReason;
  /** The last sequence number the UI consumed (0 when never seeded). */
  readonly lastSeq: number;
}

/**
 * The externalized stale-indicator labels (UIX#I18n — 100% of interface
 * strings externalized; the base banner key exists since the shell wave
 * and the two reason variants join it as the 4th state segment).
 */
export const RESYNC_LABEL_KEYS = [
  "uix.shell.stale-data",
  "uix.shell.stale-data.seq-gap",
  "uix.shell.stale-data.worker-restart",
] as const;
export type ResyncLabelKey = (typeof RESYNC_LABEL_KEYS)[number];

/** The public staleness snapshot panels read (frozen; replaced atomically). */
export interface StalenessStatus {
  /** True while the resync window is open — the stale-data indicator. */
  readonly stale: boolean;
  /** The episode cause (null while current). */
  readonly reason: StaleReason | null;
  /** The store's consumed sequence at the episode trigger (0 = unseeded). */
  readonly lastSeq: number;
  /** How many snapshot requests this controller has sent (diagnostics). */
  readonly requestsSent: number;
}

/** The controller handle. */
export interface ResyncController {
  /** The single source of staleness truth for panels. */
  getStaleness(): StalenessStatus;
  /** The host calls this when it learns the Worker restarted. */
  onWorkerRestart(): void;
  /** Subscribe to staleness changes (synchronous; returns unsubscribe). */
  subscribe(listener: (status: StalenessStatus) => void): () => void;
  /** Test/teardown path: drop the store subscription. */
  destroy(): void;
}

const CURRENT_STATUS: StalenessStatus = Object.freeze({
  stale: false,
  reason: null,
  lastSeq: 0,
  requestsSent: 0,
});

function isViewModelStore(store: unknown): store is StoreApi<ViewModelState> {
  if (typeof store !== "object" || store === null) return false;
  const s = store as Record<string, unknown>;
  return typeof s.getState === "function" && typeof s.subscribe === "function";
}

/**
 * Create the resync controller over a view-model store and a Worker
 * message channel. Throws a typed ResyncRefusal on bad wiring; from then
 * on the controller never throws (a postMessage transport error is the
 * host's own failure domain and propagates as-is).
 */
export function createResyncController(
  store: StoreApi<ViewModelState>,
  channel: SnapshotRequestChannel,
): ResyncController {
  if (!isViewModelStore(store)) {
    throw new ResyncRefusal("UIX-RS-STORE", "the resync controller needs a view-model store (getState/subscribe)");
  }
  if (typeof channel !== "object" || channel === null || typeof channel.postMessage !== "function") {
    throw new ResyncRefusal("UIX-RS-CHANNEL", "the resync controller needs a channel with postMessage(message)");
  }

  let status: StalenessStatus = CURRENT_STATUS;
  const listeners = new Set<(status: StalenessStatus) => void>();

  function commit(next: StalenessStatus): void {
    status = Object.freeze(next);
    for (const listener of [...listeners]) {
      listener(status);
    }
  }

  function sendRequest(reason: StaleReason, lastSeq: number): void {
    const message: SnapshotRequestMessage = Object.freeze({
      kind: "snapshot-request",
      reason,
      lastSeq,
    });
    channel.postMessage(message);
  }

  function openEpisode(reason: StaleReason, lastSeq: number): void {
    sendRequest(reason, lastSeq);
    commit({
      stale: true,
      reason,
      lastSeq,
      requestsSent: status.requestsSent + 1,
    });
  }

  function onStoreChange(): void {
    const state = store.getState();
    if (status.stale) {
      if (state.seeded && !state.needsResync) {
        // The fresh snapshot applied — the window closes, panels go current.
        commit({ ...CURRENT_STATUS, requestsSent: status.requestsSent });
      }
      return;
    }
    if (state.needsResync) {
      openEpisode("seq-gap", state.seq);
    }
  }

  const unsubscribe = store.subscribe(onStoreChange);

  return {
    getStaleness() {
      return status;
    },
    onWorkerRestart() {
      const state = store.getState();
      store.getState().reset(); // the lineage is broken: reseed, never patch
      if (status.stale && status.reason === "worker-restart") {
        // A restart signal per Worker incarnation: one request each.
        sendRequest("worker-restart", state.seq);
        commit({ ...status, lastSeq: state.seq, requestsSent: status.requestsSent + 1 });
        return;
      }
      const superseded = status.stale && status.reason === "seq-gap";
      // A restart supersedes an open seq-gap episode: the outstanding
      // request was addressed to the dead process — send the replacement.
      // (The superseded episode's request stays counted in requestsSent;
      // the counter always equals the postMessage call count.)
      void superseded;
      openEpisode("worker-restart", state.seq);
    },
    subscribe(listener: (status: StalenessStatus) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      unsubscribe();
      listeners.clear();
    },
  };
}
