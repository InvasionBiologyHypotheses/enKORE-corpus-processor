/**
 * Configuration and command-line options (issue #24).
 *
 * Everything that is a setting rather than logic lives here: the SPARQL query
 * that lists the entries, the metadata services, where files go, pacing, and the
 * optional schedule. parseOptions() merges these defaults with command-line flags.
 *
 * @module
 */

import { parseArgs } from "@std/cli/parse-args";
import {
  type Config,
  type CorpusConfig,
  fillUrl,
  loadConfig,
  type ProjectConfig,
  selectProject,
} from "@hik/core";

// ##### Settings come from the config file (roadmap f2) ###############################
//
// The defaults live in config/enkore.yaml (schema and loader: packages/core/config).
// `--config <file> [--project <name>]` swaps in another setup; the exports below keep
// their shape, so the pipeline modules did not change.

/** The config shipped with the repository. */
export const DEFAULT_CONFIG_PATH: URL = new URL(
  "../../config/enkore.yaml",
  import.meta.url,
);

/** The abstract services' settings plus a function that builds the request URL. */
export interface AbstractSource {
  name: string;
  wikidataProperty: { id: string; label: string };
  url: (id: string) => string;
  /** Path of the abstract in the JSON the service returns. */
  path: string;
  format: "json";
}

/** The settings of the active project, as the pipeline modules read them. */
export interface Settings {
  entries: { endpoint: string; query: string; minShare: number; file: string };
  paths: ProjectConfig["outputs"];
  /** Where the corpus repository is checked out, and what to do with it after a run. */
  corpus: CorpusConfig;
  processing: {
    initialOffset: number;
    processingDelay: number;
    batchSize: number;
  };
  /** Seconds-resolution cron expression. Off when empty. */
  schedule: string;
}

/** What {@linkcode fromProject} derives from a project of a config. */
interface Derived {
  settings: Settings;
  abstractSources: AbstractSource[];
  crossrefWork: (doi: string) => string;
}

/** Environment variable that overrides `corpus.dir` (containers, CI). */
export const CORPUS_DIR_ENV = "HIK_CORPUS_DIR";
/** The name used before the project became the HiK Processor; still honoured. */
const LEGACY_CORPUS_DIR_ENV = "ENKORE_CORPUS_DIR";

function envCorpusDir(): string | undefined {
  try {
    return Deno.env.get(CORPUS_DIR_ENV) ||
      Deno.env.get(LEGACY_CORPUS_DIR_ENV) || undefined;
  } catch {
    return undefined; // no --allow-env
  }
}

/** Replaces `{corpus}` in a path by the corpus directory (no trailing slash). */
export function withCorpus(path: string, dir: string): string {
  return path.replaceAll("{corpus}", dir.replace(/\/+$/, ""));
}

function fromProject(project: ProjectConfig): Derived {
  const url = (name: string) => project.endpoints[name].url;
  const entries = project.sources.entries;
  const corpus: CorpusConfig = {
    ...project.corpus,
    dir: envCorpusDir() ?? project.corpus?.dir ?? "./corpus",
  };
  const inCorpus = (p: string) => withCorpus(p, corpus.dir);
  const paths = { ...project.outputs };
  for (
    const k of [
      "processed",
      "deletedTemplate",
      "reducedEntries",
      "snapshot",
    ] as const
  ) {
    if (paths[k] !== undefined) paths[k] = inCorpus(paths[k]!);
  }
  return {
    settings: {
      entries: {
        endpoint: url(entries.endpoint),
        query: entries.query,
        minShare: entries.minShare,
        file: inCorpus(entries.file),
      },
      paths,
      corpus,
      processing: {
        initialOffset: project.processing.initialOffset,
        processingDelay: project.processing.delay,
        batchSize: project.processing.batchSize,
      },
      /** Seconds-resolution cron expression. Off when empty. */
      schedule: project.schedules.find((s) => s.enabled)?.cron ?? "",
    },
    abstractSources: project.sources.abstracts.map((a): AbstractSource => ({
      name: a.name,
      wikidataProperty: { ...a.property },
      url: (id) => fillUrl(url(a.endpoint), id),
      path: a.path,
      format: "json",
    })),
    crossrefWork: (doi: string) => fillUrl(url(project.sources.licence), doi),
  };
}

const initial: Derived = fromProject(
  selectProject(await loadConfig(DEFAULT_CONFIG_PATH.pathname)).project,
);

/** The query that lists the works to process, as the default config has it. */
export const SPARQL_QUERY = initial.settings.entries.query;

/**
 * Settings of the active project. Command-line flags override some of them in
 * {@linkcode parseOptions}; {@linkcode applyConfig} replaces them from a config file.
 */
export const settings = initial.settings;

/** The abstract services, tried in order (see `findAbstract` in packages/core/sources/abstracts.ts). */
export const abstractSources: AbstractSource[] = initial.abstractSources;

let crossrefWork = initial.crossrefWork;

/** Crossref works API, used for licence and publisher. */
export const crossrefWorkUrl = (doi: string): string => crossrefWork(doi);

/**
 * Switches the running pipeline to a project of a config.
 *
 * @param config a validated config
 * @param project the project name; the config's default when omitted
 */
export function applyConfig(config: Config, project?: string): string {
  const { name, project: p } = selectProject(config, project);
  const next = fromProject(p);
  Object.assign(settings.entries, next.settings.entries);
  Object.assign(settings.paths, next.settings.paths);
  settings.corpus = next.settings.corpus;
  Object.assign(settings.processing, next.settings.processing);
  settings.schedule = next.settings.schedule;
  abstractSources.splice(0, abstractSources.length, ...next.abstractSources);
  crossrefWork = next.crossrefWork;
  return name;
}

/**
 * The URL that asks a SPARQL endpoint for a query's result as JSON.
 *
 * @param endpoint the SPARQL endpoint
 * @param query the query text, which is URL-encoded here
 */
export function sparqlUrl(
  endpoint: string = settings.entries.endpoint,
  query: string = settings.entries.query,
): string {
  return `${endpoint}?format=json&query=${encodeURIComponent(query)}`;
}

/**
 * Applies the config file and project to {@linkcode settings}. Sources, first match wins:
 * `--config` / `--project`, then the `HIK_CONFIG` / `HIK_PROJECT` environment variables.
 * Call before {@linkcode parseOptions}, which takes its defaults from the settings.
 *
 * @throws {ConfigError} when the file is missing or invalid
 */
export async function applyConfigFromArgs(
  args: string[],
  env: (name: string) => string | undefined = (n) => Deno.env.get(n),
): Promise<void> {
  const parsed = parseArgs(args, {
    string: ["config", "project"],
    alias: { config: "c" },
  });
  const config = parsed.config ?? (env("HIK_CONFIG") || undefined);
  const project = parsed.project ?? (env("HIK_PROJECT") || undefined);
  if (config == null && project == null) return;
  const file = config ?? DEFAULT_CONFIG_PATH.pathname;
  applyConfig(await loadConfig(file, env), project);
}

// ##### Command line ##################################################################

/** The options of one run: the command-line flags merged with the defaults in {@linkcode settings}. */
export interface RunOptions {
  /** Pull the entries from the SPARQL endpoint (true) or read them from `file` (false). */
  pull: boolean;
  /** Entries URL; the configured query when null. */
  url: string | null;
  /** Item URLs separated by "|", used instead of the entries. */
  items: string | null;
  /** Where entries are saved (pull) or read from (no pull). */
  file: string | null;
  /** Index of the first item to process. */
  offset: number;
  /** Items fetched together in one batch. */
  size: number;
  /** Rest between batches, in milliseconds. */
  delay: number;
  /** Blank the records that are not in the entries even when not pulling. */
  prune: boolean;
  /** Cron expression; run on that schedule instead of once. */
  cron: string;
  /** Config file (.yaml, .yml, .json or .toml) to use instead of config/enkore.yaml. */
  config: string | null;
  /** Project setup within the config file; the file's default when null. */
  project: string | null;
}

/**
 * Command-line flags merged with the defaults above.
 *
 * @param args the arguments, normally `Deno.args`
 * @returns the options of the run
 */
export function parseOptions(args: string[]): RunOptions {
  const parsed = parseArgs(args, {
    string: ["items", "file", "url", "cron", "config", "project"],
    boolean: ["pull", "prune"],
    negatable: ["pull", "prune"],
    alias: {
      pull: "p",
      url: "u",
      items: "i",
      file: "f",
      offset: "o",
      size: "s",
      delay: "d",
      config: "c",
    },
    default: {
      pull: true,
      prune: false,
      url: null,
      items: null,
      file: null,
      cron: settings.schedule,
      config: null,
      project: null,
      offset: settings.processing.initialOffset,
      size: settings.processing.batchSize,
      delay: settings.processing.processingDelay,
    },
  });

  const pull = Boolean(parsed.pull);
  return {
    pull,
    url: parsed.url ?? (pull ? sparqlUrl() : null),
    items: parsed.items ?? null,
    // Pulled entries are saved to the configured file unless -f says otherwise.
    file: parsed.file ?? (pull ? settings.entries.file : null),
    offset: Number(parsed.offset),
    size: Number(parsed.size),
    delay: Number(parsed.delay),
    prune: Boolean(parsed.prune),
    cron: String(parsed.cron ?? ""),
    config: parsed.config ?? null,
    project: parsed.project ?? null,
  };
}
