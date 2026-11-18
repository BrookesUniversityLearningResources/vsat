import type { Logger } from "pino";

import type {
  GetDatabase,
  RecordPageActivityInDatabase,
} from "../../database/schema.js";

export default function recordPageActivityInDatabase(
  log: Logger,
  db: GetDatabase,
): RecordPageActivityInDatabase {
  return async ({ authorId, storyId, page, tabId, segments }) => {
    log.trace(
      { authorId, storyId, page, tabId, segments: segments.length },
      "Recording page activity",
    );

    return (
      db()
        .insertInto("pageActivity")
        .values(
          segments.map(({ seq, startedAt, endedAt }) => ({
            authorId,
            storyId,
            page,
            tabId,
            seq,
            startedAt,
            endedAt,
          })),
        )
        // a beacon re-sent after a flaky network is stored only once
        .onConflict((oc) => oc.columns(["tabId", "seq"]).doNothing())
        .execute()
    );
  };
}
