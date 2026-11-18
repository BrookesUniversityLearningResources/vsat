import type { TrackedPage } from "../types.js";
import createPageActivityTracker, {
  type PageActivityPayload,
  TICK_MS,
} from "./createPageActivityTracker.js";

const ACTIVITY_EVENTS = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "touchstart",
  "scroll",
] as const;

/**
 * Start recording active time on this page; see `createPageActivityTracker`
 * for what "active" means. Segments go to the server with `sendBeacon`, which
 * survives the page unloading.
 */
export default function trackPageActivity(
  page: TrackedPage,
  storyId: number,
): void {
  // randomUUID needs a secure context (https or localhost); without it, skip
  if (
    typeof navigator.sendBeacon !== "function" ||
    typeof crypto?.randomUUID !== "function"
  ) {
    return;
  }

  const url = `/api/story/${storyId}/activity`;

  const send = (payload: PageActivityPayload) =>
    navigator.sendBeacon(
      url,
      new Blob([JSON.stringify(payload)], { type: "application/json" }),
    );

  const tracker = createPageActivityTracker({
    page,
    tabId: crypto.randomUUID(),
    now: () => Date.now(),
    isVisible: () => document.visibilityState === "visible",
    send,
  });

  for (const type of ACTIVITY_EVENTS) {
    // capture: A-Frame's canvas and other widgets may stop propagation
    window.addEventListener(type, tracker.activity, {
      capture: true,
      passive: true,
    });
  }

  document.addEventListener("visibilitychange", tracker.visibilityChanged);
  window.addEventListener("pagehide", tracker.pageHidden);
  // coming back from the back/forward cache
  window.addEventListener("pageshow", tracker.visibilityChanged);

  window.setInterval(tracker.tick, TICK_MS);
}
