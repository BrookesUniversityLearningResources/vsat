import { parseArgs } from "node:util";

import pg from "pg";
import pino from "pino";

import getUsageReportInDatabase from "../../domain/usage/getUsageReportInDatabase.js";
import { SessionGapMinutesModel } from "../../domain/usage/sessionGapMinutes.js";
import toUsageCsv from "../../domain/usage/toUsageCsv.js";
import {
  DEFAULT_SESSION_GAP_MINUTES,
  MAX_SESSION_GAP_MINUTES,
} from "../../domain/usage/types.js";
import loadConfig from "../../environment/config.js";
import createKysely from "../createKysely.js";
import type { Database } from "../schema.js";

/**
 * A `main` program that prints the usage report as CSV to stdout.
 *
 *     node --env-file=.env ./dist/build/src/database/report/reportUsage.js [--pseudonymous] [--session-gap <minutes>] > usage.csv
 *
 * Unlike the other `main` programs this doesn't use `getEnvironment()`, whose
 * logger writes to stdout and would end up in the CSV: logging here goes to
 * stderr, and only warnings and worse.
 *
 * Exits non-zero on error.
 */
const USAGE =
  "usage: reportUsage.js [--pseudonymous] [--session-gap <minutes>] > usage.csv";

function parseArguments() {
  try {
    const { values } = parseArgs({
      options: {
        pseudonymous: { type: "boolean", default: false },
        "session-gap": {
          type: "string",
          default: String(DEFAULT_SESSION_GAP_MINUTES),
        },
      },
      strict: true,
    });

    const sessionGap = SessionGapMinutesModel.safeParse(values["session-gap"]);

    if (!sessionGap.success) {
      throw new Error(
        `--session-gap must be a whole number of minutes from 1 to ${MAX_SESSION_GAP_MINUTES}: ${values["session-gap"]}`,
      );
    }

    return {
      pseudonymous: values.pseudonymous,
      sessionGapMinutes: sessionGap.data,
    };
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n${USAGE}\n`);
    process.exit(2);
  }
}

async function main() {
  const values = parseArguments();

  const config = loadConfig();

  const log = pino(
    { base: null, name: "report-usage", level: "warn" },
    pino.destination(2),
  );

  const connectionPool = new pg.Pool({
    connectionString: config.database.connectionString,
  });

  const db = createKysely<Database>(log, config.database.log, connectionPool);

  try {
    const rows = await getUsageReportInDatabase(
      log,
      () => db,
    )({
      sessionGapMinutes: values.sessionGapMinutes,
    });

    process.stdout.write(
      toUsageCsv(rows, { pseudonymous: values.pseudonymous }),
    );
  } catch (err) {
    log.error({ err }, "Error generating the usage report");
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}

main();
