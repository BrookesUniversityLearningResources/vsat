import { z } from "zod";

import { MAX_SESSION_GAP_MINUTES } from "./types.js";

/**
 * A report's session gap: whole minutes, from 1 up to
 * {@link MAX_SESSION_GAP_MINUTES}. Shared by the download URL and the
 * command-line script.
 */
export const SessionGapMinutesModel = z.coerce
  .number()
  .int()
  .min(1)
  .max(MAX_SESSION_GAP_MINUTES);
