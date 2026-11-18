// The pages whose active time is recorded for usage reporting.
export const TRACKED_PAGES = ["edit", "preview"] as const;

export type TrackedPage = (typeof TRACKED_PAGES)[number];
