import { parseArgs } from "node:util";

import pg from "pg";
import pino from "pino";

import getUsageReportInDatabase from "../../domain/usage/getUsageReportInDatabase.js";
import toUsageCsv from "../../domain/usage/toUsageCsv.js";
import loadConfig from "../../environment/config.js";
import createKysely from "../createKysely.js";
import type { Database } from "../schema.js";

/**
 * A `main` program that prints the usage report as CSV to stdout.
 *
 *     node --env-file=.env ./dist/build/src/database/report/reportUsage.js [--pseudonymous] > usage.csv
 *
 * Unlike the other `main` programs this doesn't use `getEnvironment()`, whose
 * logger writes to stdout and would end up in the CSV: logging here goes to
 * stderr, and only warnings and worse.
 *
 * Exits non-zero on error.
 */
const USAGE = "usage: reportUsage.js [--pseudonymous] > usage.csv";

function parseArguments() {
  try {
    return parseArgs({
      options: {
        pseudonymous: { type: "boolean", default: false },
      },
      strict: true,
    }).values;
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
    const rows = await getUsageReportInDatabase(log, () => db)();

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
