import assert from "node:assert/strict";
import { describe, test } from "node:test";

import createPageActivityTracker, {
  type PageActivityPayload,
} from "@domain/usage/client/createPageActivityTracker.js";

const T0 = Date.parse("2026-11-13T10:00:00.000Z");
const IDLE_MS = 120_000;
const FLUSH_MS = 30_000;

/** A tracker driven by a fake clock and a fake visibility state. */
const harness = (opts: { visible?: boolean; sendSucceeds?: boolean } = {}) => {
  let clock = T0;
  let visible = opts.visible ?? true;
  let sendSucceeds = opts.sendSucceeds ?? true;
  const sent: PageActivityPayload[] = [];

  const tracker = createPageActivityTracker({
    page: "edit",
    tabId: "tab",
    now: () => clock,
    isVisible: () => visible,
    send: (payload) => {
      if (!sendSucceeds) {
        return false;
      }
      sent.push(structuredClone(payload));
      return true;
    },
    idleMs: IDLE_MS,
    flushMs: FLUSH_MS,
  });

  return {
    tracker,
    sent,
    /** Every segment sent so far, as [startSecond, endSecond] offsets from T0. */
    segments: () =>
      sent
        .flatMap(({ segments }) => segments)
        .map(({ seq, startedAt, endedAt }) => ({
          seq,
          from: (Date.parse(startedAt) - T0) / 1000,
          to: (Date.parse(endedAt) - T0) / 1000,
        })),
    at: (seconds: number) => {
      clock = T0 + seconds * 1000;
    },
    hide: () => {
      visible = false;
      tracker.visibilityChanged();
    },
    show: () => {
      visible = true;
      tracker.visibilityChanged();
    },
    setSendSucceeds: (value: boolean) => {
      sendSucceeds = value;
    },
  };
};

describe("createPageActivityTracker", () => {
  test("a visible page records from load until the tab is hidden", () => {
    const h = harness();

    h.at(10);
    h.tracker.activity();
    h.at(20);
    h.hide();

    assert.deepEqual(h.segments(), [{ seq: 0, from: 0, to: 20 }]);
    assert.equal(h.sent[0]!.page, "edit");
    assert.equal(h.sent[0]!.tabId, "tab");
  });

  test("a page loaded in a background tab records nothing until it is shown", () => {
    const h = harness({ visible: false });

    h.at(50);
    h.tracker.activity();
    h.tracker.tick();
    assert.deepEqual(h.segments(), []);

    h.at(60);
    h.show();
    h.at(75);
    h.tracker.pageHidden();

    assert.deepEqual(h.segments(), [{ seq: 0, from: 60, to: 75 }]);
  });

  test("hiding and showing produces one segment per visible stretch", () => {
    const h = harness();

    h.at(5);
    h.hide();
    h.at(100);
    h.show();
    h.at(110);
    h.hide();

    assert.deepEqual(h.segments(), [
      { seq: 0, from: 0, to: 5 },
      { seq: 1, from: 100, to: 110 },
    ]);
  });

  test("a long active stretch is split and sent every flush interval", () => {
    const h = harness();

    for (let s = 5; s <= 65; s += 5) {
      h.at(s);
      h.tracker.activity();
      h.tracker.tick();
    }

    assert.deepEqual(h.segments(), [
      { seq: 0, from: 0, to: 30 },
      { seq: 1, from: 30, to: 60 },
    ]);
  });

  test("going idle ends the segment at the idle cut-off, not when it was noticed", () => {
    const h = harness();

    // ticking every 5 s, with one input at 20 s and none after
    h.at(20);
    h.tracker.activity();
    for (let s = 5; s <= 150; s += 5) {
      h.at(s);
      h.tracker.tick();
    }

    // the cut-off is 20 + 120 = 140 s; the tick at 140 s notices it
    assert.deepEqual(h.segments(), [
      { seq: 0, from: 0, to: 30 },
      { seq: 1, from: 30, to: 60 },
      { seq: 2, from: 60, to: 90 },
      { seq: 3, from: 90, to: 120 },
      { seq: 4, from: 120, to: 140 },
    ]);
  });

  test("delayed ticks (machine asleep) still never produce an over-long segment", () => {
    const h = harness();

    h.at(20);
    h.tracker.activity();
    // no ticks at all until long after the cut-off at 140 s
    h.at(3600);
    h.tracker.tick();

    assert.deepEqual(h.segments(), [
      { seq: 0, from: 0, to: 30 },
      { seq: 1, from: 30, to: 60 },
      { seq: 2, from: 60, to: 90 },
      { seq: 3, from: 90, to: 120 },
      { seq: 4, from: 120, to: 140 },
    ]);
  });

  test("input after going idle opens a new segment", () => {
    const h = harness();

    h.at(200);
    h.tracker.tick(); // idle since load: closes 0 → 120
    h.at(300);
    h.tracker.activity();
    h.at(310);
    h.hide();

    assert.deepEqual(
      h.segments().map(({ from, to }) => [from, to]),
      [
        [0, 30],
        [30, 60],
        [60, 90],
        [90, 120],
        [300, 310],
      ],
    );
  });

  test("input on a hidden tab doesn't count", () => {
    const h = harness();

    h.at(10);
    h.hide();
    h.at(20);
    h.tracker.activity();
    h.at(30);
    h.tracker.pageHidden();

    assert.deepEqual(h.segments(), [{ seq: 0, from: 0, to: 10 }]);
  });

  test("zero-length segments are never sent", () => {
    const h = harness();

    h.hide(); // at T0, the same instant the page loaded
    h.tracker.pageHidden();

    assert.deepEqual(h.sent, []);
  });

  test("segments that couldn't be sent are retried with the next send", () => {
    const h = harness({ sendSucceeds: false });

    h.at(10);
    h.hide();
    assert.deepEqual(h.sent, []);

    h.setSendSucceeds(true);
    h.at(20);
    h.show();
    h.at(25);
    h.hide();

    assert.equal(h.sent.length, 1);
    assert.deepEqual(h.segments(), [
      { seq: 0, from: 0, to: 10 },
      { seq: 1, from: 20, to: 25 },
    ]);
  });

  test("a large backlog is sent in batches the server will accept", () => {
    const h = harness({ sendSucceeds: false });

    // 60 one-second visible stretches, none of which could be sent
    for (let s = 0; s < 120; s += 2) {
      h.at(s);
      h.show();
      h.at(s + 1);
      h.hide();
    }

    h.setSendSucceeds(true);
    h.at(200);
    h.tracker.tick();

    assert.deepEqual(
      h.sent.map(({ segments }) => segments.length),
      [50, 10],
    );
    assert.deepEqual(
      h.segments().map(({ seq }) => seq),
      Array.from({ length: 60 }, (_, i) => i),
    );
  });

  test("showing an already-visible page (pageshow) doesn't reset the open segment", () => {
    const h = harness();

    h.at(10);
    h.show();
    h.at(20);
    h.hide();

    assert.deepEqual(h.segments(), [{ seq: 0, from: 0, to: 20 }]);
  });
});
