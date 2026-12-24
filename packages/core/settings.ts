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

/** The config shipped with the repository, used when no other file is named. */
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

/**
 * The settings of one project, as the pipeline modules read them. Build it once at start-up
 * with {@linkcode loadSettings} (or {@linkcode buildSettings}) and pass it on: nothing in
 * the library reads settings from a global.
 */
export interface Settings {
  /** Name of the project this was built for. */
  project: string;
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
  /** The abstract services, tried in order (see `findAbstract`). */
  abstractSources: AbstractSource[];
  /** URL of the Crossref works API for a DOI, used for licence and publisher. */
  crossrefWorkUrl: (doi: string) => string;
}

/** Environment variable that overrides `corpus.dir` (containers, CI). */
export const CORPUS_DIR_ENV = "HIK_CORPUS_DIR";
/** The name used before the project became the HiK Processor; still honoured. */
const LEGACY_CORPUS_DIR_ENV = "ENKORE_CORPUS_DIR";

type Env = (name: string) => string | undefined;

/** Reads a variable; a missing `--allow-env` permission counts as not set. */
const processEnv: Env = (name) => {
  try {
    return Deno.env.get(name);
  } catch {
    return undefined;
  }
};

/** Replaces `{corpus}` in a path by the corpus directory (no trailing slash). */
export function withCorpus(path: string, dir: string): string {
  return path.replaceAll("{corpus}", dir.replace(/\/+$/, ""));
}

/**
 * Derives the settings of a project of a config.
 *
 * @param config a validated config
 * @param project the project name; the config's default when omitted
 * @param env looks up an environment variable (`HIK_CORPUS_DIR`)
 */
export function buildSettings(
  config: Config,
  project?: string,
  env: Env = processEnv,
): Settings {
  const { name, project: p } = selectProject(config, project);
  const url = (endpoint: string) => p.endpoints[endpoint].url;
  const entries = p.sources.entries;
  const corpus: CorpusConfig = {
    ...p.corpus,
    dir: env(CORPUS_DIR_ENV) || env(LEGACY_CORPUS_DIR_ENV) || p.corpus?.dir || "./corpus",
  };
  const inCorpus = (path: string) => withCorpus(path, corpus.dir);
  const paths = { ...p.outputs };
  for (const k of ["processed", "deletedTemplate", "reducedEntries", "snapshot"] as const) {
    if (paths[k] !== undefined) paths[k] = inCorpus(paths[k]!);
  }
  return {
    project: name,
    entries: {
      endpoint: url(entries.endpoint),
      query: entries.query,
      minShare: entries.minShare,
      file: inCorpus(entries.file),
    },
    paths,
    corpus,
    processing: {
      initialOffset: p.processing.initialOffset,
      processingDelay: p.processing.delay,
      batchSize: p.processing.batchSize,
    },
    schedule: p.schedules.find((s) => s.enabled)?.cron ?? "",
    abstractSources: p.sources.abstracts.map((a): AbstractSource => ({
      name: a.name,
      wikidataProperty: { ...a.property },
      url: (id) => fillUrl(url(a.endpoint), id),
      path: a.path,
      format: "json",
    })),
    crossrefWorkUrl: (doi: string) => fillUrl(url(p.sources.licence), doi),
  };
}

/** `--config` / `--project` from the arguments. */
function configFlags(args: string[]): { config?: string; project?: string } {
  const { config, project } = parseArgs(args, {
    string: ["config", "project"],
    alias: { config: "c" },
  });
  return { config, project };
}

/**
 * Loads the settings of a run. The config file and project come from `--config` / `--project`,
 * then from the `HIK_CONFIG` / `HIK_PROJECT` environment variables, then from the config
 * shipped in the repository (its default project).
 *
 * @param args the command-line arguments, normally `Deno.args`
 * @param env looks up an environment variable; defaults to the process environment
 * @throws {ConfigError} when the file is missing or invalid
 */
export async function loadSettings(
  args: string[] = [],
  env: (name: string) => string | undefined = (n) => Deno.env.get(n),
): Promise<Settings> {
  const flags = configFlags(args);
  const file = flags.config ?? (env("HIK_CONFIG") || undefined) ??
    DEFAULT_CONFIG_PATH.pathname;
  const project = flags.project ?? (env("HIK_PROJECT") || undefined);
  return buildSettings(await loadConfig(file, env), project, env);
}

/**
 * The URL that asks a SPARQL endpoint for a query's result as JSON.
 *
 * @param settings the settings of the run
 * @param endpoint the SPARQL endpoint; the entries endpoint when omitted
 * @param query the query text, which is URL-encoded here; the entries query when omitted
 */
export function sparqlUrl(
  settings: Settings,
  endpoint: string = settings.entries.endpoint,
  query: string = settings.entries.query,
): string {
  return `${endpoint}?format=json&query=${encodeURIComponent(query)}`;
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
 * Command-line flags merged with the defaults of the settings.
 *
 * @param args the arguments, normally `Deno.args`
 * @param settings the settings of the run
 * @returns the options of the run
 */
export function parseOptions(args: string[], settings: Settings): RunOptions {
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
    url: parsed.url ?? (pull ? sparqlUrl(settings) : null),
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
