import { type RequestHandler, Router } from "express";
import type { Logger } from "pino";

import type { GetUsageReportInDatabase } from "../../../database/schema.js";
import { ErrorCodes } from "../../error/errorCode.js";
import { errorCodedContext } from "../../error/errorCodedContext.js";
import { SessionGapMinutesModel } from "../sessionGapMinutes.js";
import toUsageCsv from "../toUsageCsv.js";
import { DEFAULT_SESSION_GAP_MINUTES } from "../types.js";

export type UsageReportRouteOptions = {
  /** REPORT_PSEUDONYMOUS: never put emails in the report, whatever is asked. */
  forcePseudonymous: boolean;
};

const isTruthy = (value: unknown) => value === "1" || value === "true";

/**
 * `GET /report/usage.csv[?pseudonymous=1][&session-gap=<minutes>]`: the usage
 * report as a CSV download, generated on every request. `session-gap` is how
 * long with no activity ends a session; it defaults to
 * {@link DEFAULT_SESSION_GAP_MINUTES}.
 *
 * Gate it with `assertIsReportViewerHandler`; the report holds every author's
 * email and behaviour.
 */
function routeGetUsageReport(
  log: Logger,
  getUsageReport: GetUsageReportInDatabase,
  { forcePseudonymous }: UsageReportRouteOptions,
  ...otherHandlers: RequestHandler[]
): Router {
  const router = Router();

  router.get("/report/usage.csv", ...(otherHandlers ?? []), (req, res) => {
    if (!req.user) {
      res.status(401).json(errorCodedContext(ErrorCodes.Unauthorized));
      return;
    }

    const pseudonymous = forcePseudonymous || isTruthy(req.query.pseudonymous);

    const sessionGap = SessionGapMinutesModel.safeParse(
      req.query["session-gap"] ?? DEFAULT_SESSION_GAP_MINUTES,
    );

    if (!sessionGap.success) {
      res.status(400).json(errorCodedContext(ErrorCodes.BadRequest));
      return;
    }

    const sessionGapMinutes = sessionGap.data;

    getUsageReport({ sessionGapMinutes })
      .then((rows) => {
        // who pulled the report, and in what form: an accountability trail
        log.info(
          {
            userId: req.user?.id,
            pseudonymous,
            sessionGapMinutes,
            sessions: rows.length,
          },
          "Usage report downloaded",
        );

        const date = new Date().toISOString().slice(0, 10);
        const filename = `vsat-usage-${date}${pseudonymous ? "-pseudonymous" : ""}.csv`;

        res
          .status(200)
          .set({
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}"`,
            // personal data: never keep a copy in a browser or proxy cache
            "Cache-Control": "no-store",
          })
          .send(toUsageCsv(rows, { pseudonymous }));
      })
      .catch((err) => {
        log.warn({ err }, "Error generating the usage report");

        res.status(500).json(errorCodedContext(ErrorCodes.Error));
      });
  });

  return router;
}

export default routeGetUsageReport;
