import type { TrackedPage } from "../types.js";

/** No input for this long and the author is considered away. */
export const IDLE_MS = 2 * 60_000;

/**
 * An open segment is closed and sent at least this often, so a crashed or
 * killed tab loses at most this much time. Must stay well under the server's
 * MAX_SEGMENT_MS (60 s) once the tick granularity is added.
 */
export const FLUSH_MS = 30_000;

/** The server accepts at most this many segments per request. */
export const MAX_SEGMENTS_PER_SEND = 50;

/** How often the browser binding calls `tick()`. */
export const TICK_MS = 5_000;

export type PageActivitySegmentPayload = {
  seq: number;
  startedAt: string;
  endedAt: string;
};

export type PageActivityPayload = {
  page: TrackedPage;
  tabId: string;
  segments: PageActivitySegmentPayload[];
};

export type PageActivityTrackerDeps = {
  page: TrackedPage;
  tabId: string;
  /** Milliseconds since the epoch. */
  now: () => number;
  isVisible: () => boolean;
  /** Returns false if the payload could not be queued for sending. */
  send: (payload: PageActivityPayload) => boolean;
  idleMs?: number;
  flushMs?: number;
};

export type PageActivityTracker = Readonly<{
  /** The author used the pointer, keyboard, wheel or touch. */
  activity: () => void;
  /** The tab became visible or hidden. */
  visibilityChanged: () => void;
  /** The page is going away (pagehide); close and send everything. */
  pageHidden: () => void;
  /** Periodic housekeeping: idle cut-off and regular flushes. */
  tick: () => void;
}>;

/**
 * Measures *segments* of active time on one page in one tab.
 *
 * Active = the tab is visible AND there has been input within `idleMs`. A
 * segment opens when the page becomes active and closes when the tab is
 * hidden, the page goes away, or the author goes idle — in which case it ends
 * `idleMs` after their last input, i.e. time counts until the idle cut-off.
 * Long segments are split every `flushMs` so they reach the server promptly;
 * the report treats adjacent same-page segments as continuous.
 *
 * Deliberately free of DOM access so it can be unit tested with a fake clock;
 * see `trackPageActivity` for the browser binding.
 */
export default function createPageActivityTracker({
  page,
  tabId,
  now,
  isVisible,
  send,
  idleMs = IDLE_MS,
  flushMs = FLUSH_MS,
}: PageActivityTrackerDeps): PageActivityTracker {
  let seq = 0;
  let openedAt: number | null = null;
  // loading (or showing) the page counts as activity
  let lastActivityAt = now();
  // closed segments that haven't been successfully queued for sending yet
  let pending: PageActivitySegmentPayload[] = [];

  const isIdle = (at: number) => at - lastActivityAt >= idleMs;

  const open = (at: number) => {
    if (openedAt === null) {
      openedAt = at;
    }
  };

  const close = (at: number) => {
    if (openedAt === null) {
      return;
    }

    // Never emit a segment longer than flushMs, even if ticks were delayed
    // (e.g. the machine slept with the tab visible): the server drops
    // over-long segments, and we'd lose time that genuinely counts.
    for (let from = openedAt; from < at; from += flushMs) {
      pending.push({
        seq: seq++,
        startedAt: new Date(from).toISOString(),
        endedAt: new Date(Math.min(from + flushMs, at)).toISOString(),
      });
    }

    openedAt = null;
  };

  const flush = () => {
    while (pending.length > 0) {
      const batch = pending.slice(0, MAX_SEGMENTS_PER_SEND);

      // a beacon that can't be queued keeps its segments for the next attempt
      if (!send({ page, tabId, segments: batch })) {
        return;
      }

      pending = pending.slice(batch.length);
    }
  };

  // the page may well be visible already when tracking starts
  if (isVisible()) {
    open(now());
  }

  return Object.freeze({
    activity() {
      const at = now();
      lastActivityAt = at;

      if (isVisible()) {
        open(at);
      }
    },

    visibilityChanged() {
      const at = now();

      if (isVisible()) {
        lastActivityAt = at;
        open(at);
      } else {
        close(at);
        flush();
      }
    },

    pageHidden() {
      close(now());
      flush();
    },

    tick() {
      const at = now();

      if (openedAt !== null && isIdle(at)) {
        // time counts until the idle cut-off, not until we noticed it
        close(Math.max(openedAt, lastActivityAt + idleMs));
      } else if (openedAt !== null && at - openedAt >= flushMs) {
        close(at);
        open(at);
      }

      flush();
    },
  });
}
