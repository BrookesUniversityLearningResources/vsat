import type { RequestHandler } from "express";
import type { Logger } from "pino";

import { ErrorCodes } from "../domain/error/errorCode.js";
import { errorCodedContext } from "../domain/error/errorCodedContext.js";
import isReportViewer from "./isReportViewer.js";

/**
 * Build Express middleware asserting that the current user may download the
 * usage report (see `isReportViewer`).
 */
export default function assertIsReportViewerHandler(
  log: Logger,
): RequestHandler {
  return (req, res, next) => {
    if (!req.user) {
      res.status(401).json(errorCodedContext(ErrorCodes.Unauthorized));
      return;
    }

    if (!isReportViewer(req.user)) {
      log.warn(
        { userId: req.user.id, path: req.path },
        "Declining to continue: current user is not a report viewer",
      );
      res.status(403).json(errorCodedContext(ErrorCodes.Unauthorized));
      return;
    }

    next();
  };
}
