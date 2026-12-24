/**
 * Controller module (issue #24): runs the pipeline.
 *
 *   entries (#25) -> [prune] -> per batch: sources (#26) -> processor (#28)
 *   -> exporter (#30) -> saver (#27) -> validation, flags report and run report
 *
 * The controller owns the order of the steps and the state of one run (flags,
 * metrics, run logs). The modules it calls do not know about each other.
 *
 * @module
 */

import type { RecordStore, RunOptions, Settings } from "@hik/core";
import { fetchEntries, itemUrls, qidOf } from "@hik/core";
import { getLogger, Metrics, RunLog } from "@hik/core";
import { processItem } from "@hik/core";
import { FlagCollector, qidFromFilename, writeFlagsReport } from "@hik/core";
import { type CorpusValidation, validateCorpus } from "@hik/core";
import { writeReport } from "@hik/core";
import { FileRecordStore, Snapshot, SnapshotRecordStore } from "@hik/store";
import { fetchSources, fetchWikidataItems } from "@hik/core";
import type { SourceBundle, SparqlEntries, WikidataItem } from "@hik/core";
import { writeJSON } from "@hik/core";
import {
  processorVersion,
  publishCorpus,
  type PublishResult,
} from "./publish.ts";

const log = getLogger("controller");

/** What the controller calls. The defaults are the real modules; tests pass stand-ins. */
export interface Modules {
  fetchEntries: (options: RunOptions) => Promise<SparqlEntries>;
  fetchItems: (urls: string[]) => Promise<WikidataItem[]>;
  fetchSources: (item: WikidataItem) => Promise<SourceBundle>;
  store: RecordStore;
  runLog: RunLog;
  sleep: (ms: number) => Promise<void>;
  /** Hands the corpus changes on after a run (`corpus.publish`). Tests leave it out. */
  publish?: (items: number) => Promise<PublishResult>;
}

/** Files only, or files plus the SQLite snapshot when `outputs.snapshot` is set. */
export function defaultStore(settings: Settings): RecordStore {
  const files = new FileRecordStore(settings.paths.processed, settings.paths.deletedTemplate);
  const path = settings.paths.snapshot;
  return path ? new SnapshotRecordStore(files, new Snapshot(path)) : files;
}

/** The real modules, each wired to the settings of the run. */
export const defaultModules = (settings: Settings): Modules => ({
  fetchEntries: (o) =>
    fetchEntries({
      pull: o.pull,
      url: o.url,
      file: o.file,
      previous: settings.paths.reducedEntries,
      minShare: settings.entries.minShare,
    }),
  fetchItems: fetchWikidataItems,
  fetchSources: (item) => fetchSources(item, settings),
  store: defaultStore(settings),
  runLog: new RunLog(settings.paths.logs),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  publish: async (items) =>
    publishCorpus({
      dir: settings.corpus.dir,
      config: settings.corpus.publish ?? { mode: "none" },
      items,
      processorVersion: await processorVersion(),
    }),
});

/** What {@linkcode runPipeline} returns. */
export interface RunResult {
  /** Number of items in the run. */
  items: number;
  /** Counters from {@linkcode Metrics}. */
  metrics: Record<string, number>;
  /** Number of flags raised. */
  flags: number;
}

/** The item URLs of this run: from -i, or from the entries. */
async function selectItems(
  options: RunOptions,
  modules: Modules,
  settings: Settings,
): Promise<string[]> {
  if (options.items) return options.items.split("|").filter(Boolean);

  const entries = await modules.fetchEntries(options);
  if (options.pull) {
    // only full pulls save the reduced list, so test runs leave tracked files alone
    await writeJSON(settings.paths.reducedEntries, entries);
  }
  return itemUrls(entries);
}

/**
 * Fetches the works of a batch. When the batch fails as a whole, every item is retried
 * on its own, so one bad item (issue #222 in citation.js) costs only itself, not its
 * three neighbours.
 */
async function fetchBatch(
  urls: string[],
  { modules, metrics }: { modules: Modules; metrics: Metrics },
): Promise<WikidataItem[]> {
  try {
    return await modules.fetchItems(urls);
  } catch (error) {
    if (urls.length === 1) {
      log.error(`Could not fetch item ${urls[0]}: ${error}`);
      metrics.increment("items not fetched");
      return [];
    }
    log.warn(
      `Batch of ${urls.length} failed (${error}); retrying the items one by one`,
    );
    metrics.increment("batches retried singly");
    const single = await Promise.all(
      urls.map((url) => fetchBatch([url], { modules, metrics })),
    );
    return single.flat();
  }
}

/** Processes the items of one batch together. A failing item does not stop the others. */
async function processBatch(
  urls: string[],
  { modules, flags, metrics }: {
    modules: Modules;
    flags: FlagCollector;
    metrics: Metrics;
  },
): Promise<void> {
  const items = await fetchBatch(urls, { modules, metrics });

  const results = await Promise.allSettled(items.map(async (item) => {
    const bundle = await modules.fetchSources(item);
    return await processItem(bundle, { store: modules.store, flags });
  }));

  results.forEach((result, i) => {
    metrics.increment("items processed");
    if (result.status === "fulfilled") {
      metrics.increment(
        result.value === "written" ? "records written" : "records rejected",
      );
    } else {
      log.error(`${items[i]?.id}: ${result.reason}`);
      metrics.increment("items failed");
    }
  });
}

/**
 * Runs the pipeline once. Throws when the entries can't be used.
 *
 * @param options the options of the run
 * @param settings the settings of the run
 * @param modules what the controller calls; tests pass stand-ins
 */
export async function runPipeline(
  options: RunOptions,
  settings: Settings,
  modules: Modules = defaultModules(settings),
): Promise<RunResult> {
  const started = Date.now();
  const flags = new FlagCollector();
  const metrics = new Metrics();
  const { runLog, store } = modules;

  runLog.start();
  log.info(`Run started at ${new Date(started).toISOString()}`);

  const urls = await selectItems(options, modules, settings);
  log.info(`${urls.length} items to process`);
  if (urls.length === 0) {
    log.info("No items to process - exiting.");
    return { items: 0, metrics: metrics.snapshot(), flags: 0 };
  }

  // Records that are not in the entries are blanked (deleted-record markers). That is only
  // right when the entries are the complete list: a full pull, or --prune. A run over a test
  // list or over -i items would otherwise blank every other file in the corpus checkout.
  let emptied = 0;
  if ((options.pull && !options.items) || options.prune) {
    const result = await store.prune(new Set(urls.map(qidOf)));
    emptied = result.emptied.length;
    for (const file of result.emptied) {
      runLog.append("Log_emptied_files.txt", `Emptying file: ${file}`);
    }
    runLog.append(
      "Log_emptied_files.txt",
      `# Total XML-emptied: #v1[${emptied}]#v1`,
    );
    log.info(
      `Records: ${result.total} found, ${emptied} emptied, ${result.alreadyEmpty} already empty, ${result.kept} kept`,
    );
  } else {
    log.info(
      "Not a full run: leaving the other files in the corpus checkout alone (use --prune to override)",
    );
  }

  // Batches
  for (let at = options.offset; at < urls.length; at += options.size) {
    const batch = urls.slice(at, at + options.size);
    log.info(
      `Items ${at + 1}-${at + batch.length} of ${urls.length} (${
        Math.round((100 * at) / urls.length)
      }%)`,
    );
    await processBatch(batch, { modules, flags, metrics });
    if (at + options.size < urls.length) await modules.sleep(options.delay);
  }

  // Checks of the whole corpus
  const corpus = await validateCorpus(settings.paths.processed);
  recordCorpusFlags(corpus, flags);
  runLog.append(
    "Log_XMLvalidation.txt",
    `# Total XML (passed) #v1[${corpus.valid}]#v1; Total XML (empty): #v2[${corpus.deleted}]#v2; Total (failed): #v3[${corpus.invalid}]#v3`,
  );
  await writeFlagsReport(flags, {
    path: `${settings.paths.logs}flags.json`,
    validation: {
      valid: corpus.valid,
      invalid: corpus.invalid,
      deleted: corpus.deleted,
    },
  });

  const files = await store.count();
  for (const file of files.emptyFiles) {
    runLog.append("Log_empty_files.txt", `Empty file: ${file}`);
  }
  runLog.append(
    "Log_total_files.txt",
    `# Total XML-files: #v1[${files.total}]#v1; Total XML-content: #v2[${files.content}]#v2; Total XML-empty: #v3[${files.empty}]#v3`,
  );

  const seconds = (Date.now() - started) / 1000;
  runLog.append(
    "Log_process_time.txt",
    `# Total time; in hours: #v1[${
      Math.round((1000 * seconds) / 3600) / 1000
    }]#v1; in minutes: #v2[${
      Math.round((100 * seconds) / 60) / 100
    }]#v2; in seconds: #v3[${Math.round(10 * seconds) / 10}]#v3`,
  );
  runLog.finish();
  log.info(
    `Run finished: ${urls.length} items in ${Math.round(seconds)} s ${
      JSON.stringify(metrics.snapshot())
    }`,
  );

  await writeReport({
    seconds,
    files,
    emptied,
    metrics: metrics.snapshot(),
    validation: {
      valid: corpus.valid,
      invalid: corpus.invalid,
      deleted: corpus.deleted,
    },
  }, settings.paths);

  // The run is complete; a failed publish does not undo it, but it must not pass silently.
  if (modules.publish) {
    try {
      const published = await modules.publish(urls.length);
      if (published.pullRequest) {
        log.info(`Pull request: ${published.pullRequest}`);
      }
    } catch (error) {
      log.error(
        `Publishing the corpus failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    }
  }

  return {
    items: urls.length,
    metrics: metrics.snapshot(),
    flags: flags.flags.length,
  };
}

/** Adds what whole-corpus validation found to the flags. */
function recordCorpusFlags(
  corpus: CorpusValidation,
  flags: FlagCollector,
): void {
  for (const { file, errors } of corpus.results) {
    for (const e of errors) {
      flags.add({
        qid: qidFromFilename(file),
        field: e.field ?? "",
        rule: e.rule,
        snippet: e.snippet ?? "",
      });
    }
  }
}
