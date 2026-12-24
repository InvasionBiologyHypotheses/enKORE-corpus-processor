/**
 * Scheduler: runs a job once, or on a cron schedule.
 *
 * This replaces three copies of the same cron setup (and a weekday lookup written
 * out in full) in the old process.js. The schedule is a cron expression with
 * seconds, set in src/config.ts or with --cron, e.g. "0 56 6 * * 1" for Mondays 06:56.
 *
 * @module
 */

import { Cron } from "croner";
import { getLogger } from "@hik/core";

const log = getLogger("scheduler");

/**
 * Runs `job` on the schedule and returns when it is stopped. Without a schedule,
 * runs it once. A run that is still going when the next one is due is skipped.
 *
 * @param job the work to run
 * @param schedule a cron expression with seconds; empty to run once
 */
export async function runScheduled(
  job: () => Promise<void>,
  schedule: string,
): Promise<void> {
  if (!schedule) {
    await job();
    return;
  }

  log.info(`Scheduled: ${schedule}`);
  const cron = new Cron(schedule, { protect: true }, async () => {
    log.info("Scheduled run started");
    try {
      await job();
    } catch (error) {
      log.error(`Scheduled run failed: ${error}`);
    }
  });
  // Wait while runs are still scheduled, so the process stays up.
  while (cron.nextRun() !== null) {
    await new Promise((resolve) => setTimeout(resolve, 60_000));
  }
}
