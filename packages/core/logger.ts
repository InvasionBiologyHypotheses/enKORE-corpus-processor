/**
 * Logger module (issue #29).
 *
 * One place for everything the pipeline reports while it runs:
 *
 *   getLogger(scope)  messages for people: one format, one level setting, written
 *                     to the console and to logs/process.log (JSON lines).
 *   Metrics           counters for statistics and monitoring (records written,
 *                     source errors, ...). They go in the report and the run summary.
 *   RunLog            the text files in logs/ (Log_*.txt) that earlier runs kept.
 *   Issues (missing or conflicting metadata) are collected by the FlagCollector in
 *   src/quality/flags.ts and end up in logs/flags.json.
 *
 * Modules ask for a scoped logger and never touch handlers or log files themselves.
 *
 * @module
 */

import * as log from "@std/log";
import { settings } from "./settings.ts";

// ##### Messages ######################################################################

/** The logging methods a module uses. */
export interface Logger {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** A logger whose messages are tagged with the module that wrote them, e.g. "[controller]". */
export function getLogger(scope: string): Logger {
  const prefix = `[${scope}] `;
  return {
    debug: (m) => log.getLogger().debug(prefix + m),
    info: (m) => log.getLogger().info(prefix + m),
    warn: (m) => log.getLogger().warn(prefix + m),
    error: (m) => log.getLogger().error(prefix + m),
  };
}

/** Options for {@linkcode setupLogging}. */
export interface LoggingOptions {
  /** Lowest level shown on the console. */
  consoleLevel?: log.LevelName;
  /** Directory of process.log; no file when null. */
  dir?: string | null;
}

/**
 * Sets up the console and file handlers. Call once, before the first message.
 *
 * @param options.consoleLevel lowest level shown on the console
 * @param options.dir directory of `process.log`; no file when null
 */
export async function setupLogging(
  { consoleLevel = "DEBUG", dir = settings.paths.logs }: LoggingOptions = {},
): Promise<void> {
  const handlers: Record<string, log.BaseHandler> = {
    console: new log.ConsoleHandler("DEBUG", {
      formatter: (rec) => `${rec.datetime.toISOString()} ${rec.levelName} ${rec.msg}`,
    }),
  };
  const names = ["console"];

  if (dir) {
    await Deno.mkdir(dir, { recursive: true });
    handlers.file = new log.RotatingFileHandler("INFO", {
      filename: `${dir}process.log`,
      maxBytes: 5 * 1024 * 1024,
      maxBackupCount: 3,
      formatter: (rec) =>
        JSON.stringify({ ts: rec.datetime, level: rec.levelName, data: rec.msg }),
    });
    names.push("file");
  }

  await log.setup({
    handlers,
    loggers: { default: { level: consoleLevel, handlers: names } },
  });
}

// ##### Metrics #######################################################################

/** Counters for one run. */
export class Metrics {
  private counts = new Map<string, number>();

  /** Adds `by` to the counter `name`, which starts at 0. */
  increment(name: string, by = 1): void {
    this.counts.set(name, (this.counts.get(name) ?? 0) + by);
  }

  /** The value of a counter, 0 if it was never incremented. */
  get(name: string): number {
    return this.counts.get(name) ?? 0;
  }

  /** All counters as a plain object, sorted by name. */
  snapshot(): Record<string, number> {
    return Object.fromEntries([...this.counts].sort(([a], [b]) => a.localeCompare(b)));
  }
}

// ##### Run log files #################################################################

/** UTC timestamp for log lines. */
export const timestamp = (): string => new Date().toISOString();

const SEPARATOR = "= = = = = = = = = = = = = = = = = = = =";

/** The files in logs/ and the note written under the start line of each. */
export const RUN_LOG_FILES: Record<string, string | null> = {
  "Log_process_time.txt": "# Note: Indication of time to complete all process.",
  "Log_entries.txt": null,
  "Log_XMLvalidation.txt": "# Note: Quality check results are: passed|failed",
  "Log_emptied_files.txt": "# Note: List of files that have just been emptied during this process.",
  "Log_empty_files.txt": "# Note: List of files that are empty.",
  "Log_total_files.txt": "# Note: Indication of total files which have content or not (i.e. empty).",
  "Log_invalid_characters.txt": null,
  "Log_DOI_list.txt": "# Note: List of DOI obtained from non-empty XML files.",
};

/**
 * The text logs in logs/. Writes are synchronous so lines keep their order, a failed
 * write is reported on the console and never stops a run. Each entry starts with
 * "\r\n", as before, so the files keep their layout.
 */
export class RunLog {
  constructor(private dir: string = settings.paths.logs) {}

  /** Replace a file's content. */
  write(file: string, content: string): void {
    try {
      Deno.writeTextFileSync(`${this.dir}${file}`, content);
    } catch (err) {
      console.error(`could not write ${this.dir}${file}: ${err}`);
    }
  }

  /** Add a line to a file, creating it if needed. */
  append(file: string, line: string): void {
    try {
      Deno.writeTextFileSync(`${this.dir}${file}`, "\r\n" + line, { append: true });
    } catch (err) {
      console.error(`could not append to ${this.dir}${file}: ${err}`);
    }
  }

  /** Start line, separator and note in every log file. */
  start(): void {
    for (const [file, note] of Object.entries(RUN_LOG_FILES)) {
      this.append(file, SEPARATOR);
      this.append(file, `# Process started at date-UTC: ${timestamp()}`);
      if (note) this.append(file, note);
    }
  }

  /** Completion line in every log file. */
  finish(): void {
    for (const file of Object.keys(RUN_LOG_FILES)) {
      this.append(file, `# Process complete at date-UTC: ${timestamp()}`);
    }
  }
}
