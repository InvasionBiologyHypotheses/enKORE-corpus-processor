/**
 * Entry point: deno task process [flags] (see src/config.ts for the flags).
 *
 * Reads .env (USER_AGENT, UPDATE_URL, ...), sets up logging and the polite HTTP
 * client, then runs the pipeline once or on the schedule.
 *
 * @module
 */

import { load } from "@std/dotenv";

import { loadSettings, parseOptions } from "@hik/core";
import { runPipeline } from "./controller.ts";
import { getLogger, setupLogging } from "@hik/core";
import { runScheduled } from "./scheduler.ts";
import { initWikidataSource } from "@hik/core";
import { DEFAULT_USER_AGENT, installPoliteFetch } from "@hik/core";

/** Sets up the environment, logging and HTTP, then runs the pipeline once or on the schedule. Exits the process when done. */
async function main(): Promise<void> {
  await load({ export: true });
  const log = getLogger("main");

  // Every request gets a User-Agent and is retried with back-off on 429/502/503/504 (#93).
  // Set USER_AGENT in .env to add contact details (Wikimedia asks for them),
  // e.g. "HiKProcessor/1.0 (you@example.org)".
  const userAgent = installPoliteFetch({
    userAgent: Deno.env.get("USER_AGENT") || DEFAULT_USER_AGENT,
    onRetry: ({ url, status, attempt, waitMs }) =>
      log.warn(`HTTP ${status} from ${url}; retry ${attempt} in ${Math.round(waitMs / 1000)}s`),
  });
  initWikidataSource(userAgent);

  try {
    const settings = await loadSettings(Deno.args);
    await setupLogging({ dir: settings.paths.logs });
    const options = parseOptions(Deno.args, settings);
    await runScheduled(async () => {
      await runPipeline(options, settings);
    }, options.cron);
  } catch (error) {
    log.error(error instanceof Error ? error.message : String(error));
    Deno.exit(1);
  }
  // citation.js keeps connections open for a while; the run is finished.
  Deno.exit(0);
}

if (import.meta.main) await main();
