import express, { type RequestHandler, Router } from "express";
import type { Logger } from "pino";
import { z } from "zod";

import type {
  PageActivitySegment,
  RecordPageActivityInDatabase,
} from "../../../database/schema.js";
import { isNonEmptyArray } from "../../../util/nonEmptyArray.js";
import { ErrorCodes } from "../../error/errorCode.js";
import { errorCodedContext } from "../../error/errorCodedContext.js";
import { TRACKED_PAGES } from "../types.js";

/**
 * The client flushes at least every 30 s, so a genuine segment is never much
 * longer than that; anything longer is a bug or a forgery and is discarded.
 */
export const MAX_SEGMENT_MS = 60_000;

/** Tolerated client clock skew into the future. */
export const MAX_FUTURE_SKEW_MS = 5 * 60_000;

/**
 * Ingest segments of active time on the edit / preview story pages, sent by
 * the browser via `navigator.sendBeacon`.
 *
 * The author is always the logged-in user (`req.user`), never anything in the
 * body. Implausible segments are silently dropped rather than failing the
 * request: a beacon has no way to act on an error.
 */
function routeRecordPageActivity(
  log: Logger,
  recordPageActivity: RecordPageActivityInDatabase,
  ...otherHandlers: RequestHandler[]
): Router {
  const router = Router();

  router.post(
    "/story/:storyId/activity",
    ...(otherHandlers ?? []),
    // sendBeacon with a Blob of type application/json; small bodies only
    express.json({ limit: "16kb" }),
    (req, res) => {
      if (!req.user) {
        res.status(401).send(errorCodedContext(ErrorCodes.Unauthorized));
        return;
      }

      const parseResult = RecordPageActivityRequestModel.safeParse({
        ...(typeof req.body === "object" ? req.body : {}),
        storyId: req.params.storyId,
      });

      if (!parseResult.success) {
        log.warn(
          { issues: parseResult.error.issues },
          "Bad request when recording page activity",
        );

        res.status(400).json(errorCodedContext(ErrorCodes.BadRequest));
        return;
      }

      const { storyId, page, tabId } = parseResult.data;
      const segments = plausibleSegments(parseResult.data.segments, new Date());

      if (!isNonEmptyArray(segments)) {
        res.status(204).end();
        return;
      }

      recordPageActivity({
        authorId: req.user.id,
        storyId,
        page,
        tabId,
        segments,
      })
        .then(() => {
          res.status(204).end();
        })
        .catch((err) => {
          log.warn({ err, storyId, page }, "Error recording page activity");

          res
            .status(500)
            .json(errorCodedContext(ErrorCodes.ErrorRecordingPageActivity));
        });
    },
  );

  return router;
}

export default routeRecordPageActivity;

/**
 * Keep only segments that could genuinely have been measured: positive,
 * no longer than {@link MAX_SEGMENT_MS}, and not ending implausibly far in the
 * future.
 */
export function plausibleSegments(
  segments: PageActivitySegment[],
  now: Date,
): PageActivitySegment[] {
  const latest = now.getTime() + MAX_FUTURE_SKEW_MS;

  return segments.filter(({ startedAt, endedAt }) => {
    const duration = endedAt.getTime() - startedAt.getTime();

    return (
      duration > 0 && duration <= MAX_SEGMENT_MS && endedAt.getTime() <= latest
    );
  });
}

export const PageActivitySegmentModel = z.object({
  seq: z.number().int().min(0),
  startedAt: z.coerce.date(),
  endedAt: z.coerce.date(),
});

export const RecordPageActivityRequestModel = z.object({
  storyId: z.coerce.number().int().min(0),
  page: z.enum(TRACKED_PAGES),
  tabId: z.string().uuid(),
  segments: z.array(PageActivitySegmentModel).min(1).max(50),
});
