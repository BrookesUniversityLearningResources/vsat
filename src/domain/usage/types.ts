// The pages whose active time is recorded for usage reporting.
export const TRACKED_PAGES = ["edit", "preview"] as const;

export type TrackedPage = (typeof TRACKED_PAGES)[number];

/**
 * A gap of at least this long with no recorded activity ends a session; the
 * next activity starts a new one. Overridable per report.
 */
export const DEFAULT_SESSION_GAP_MINUTES = 15;

/** The largest session gap a report may ask for: one week. */
export const MAX_SESSION_GAP_MINUTES = 7 * 24 * 60;
