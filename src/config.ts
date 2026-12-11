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

// ##### Entries (issue #25) ###########################################################

/**
 * The query that lists the works to process. Edit and test it at https://qlever.dev/wikidata
 *
 * It runs on QLever (the new Wikidata query service, WDQS v2), which holds the whole graph.
 * The old Blazegraph endpoints are split into a main and a scholarly graph, and neither sees
 * both the works and the topic and licence classes. QLever needs the prefixes spelled out.
 * Only ?item is used downstream.
 */
export const SPARQL_QUERY = `PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
SELECT DISTINCT ?item
WHERE {
  ?item wdt:P6104 wd:Q56241615;
        wdt:P356 ?doi ;
        wdt:P921 ?topic .

  {?topic wdt:P31 wd:Q41719 .}
  UNION
  {VALUES ?topic { wd:Q109467185 wd:Q112148709 wd:Q111525751 wd:Q113019190} }
  UNION
  {?item wdt:P275 ?license .
  ?license wdt:P31*/wdt:P279* wd:Q30939938 .}
}`;

// ##### Settings ######################################################################

/**
 * Defaults for everything that is a setting rather than logic. Command-line flags
 * override some of them in {@linkcode parseOptions}.
 */
export const settings = {
  entries: {
    /** QLever, the new Wikidata query service. */
    endpoint: "https://qlever.dev/api/wikidata",
    query: SPARQL_QUERY,
    /** A pull with fewer unique items than this share of the previous list stops the run. */
    minShare: 0.8,
    /** Entries are saved here when pulled, unless -f gives another file. */
    file: "./corpus/entries_log2.json",
  },

  paths: {
    /** One XML record per Wikidata item. */
    processed: "./corpus/processed/",
    /** A file with this content marks a deleted record. Empty (zero bytes) when the file is missing. */
    deletedTemplate: "./corpus/Template_emptied_XML.txt",
    /** The de-duplicated list, written after a pull. */
    reducedEntries: "./corpus/reduced_entries.json",
    logs: "./logs/",
    /** Copied here after a run when the folder exists (Toolforge). */
    publicReport: "/data/project/enkore/public_html/report.html",
  },

  processing: {
    /** Index of the first item to process. */
    initialOffset: 0,
    /** Rest between batches, in milliseconds. */
    processingDelay: 1000,
    /** Items fetched together. */
    batchSize: 1,
  },

  /** Seconds-resolution cron expression, e.g. "0 56 6 * * 1" for Mondays 06:56. Off when empty. */
  schedule: "",
};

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

// ##### Metadata services (issue #26) #################################################

/** A service that can return an abstract for an item that has the given Wikidata property. */
export interface AbstractSource {
  name: string;
  wikidataProperty: { id: string; label: string };
  url: (id: string) => string;
  /** Path of the abstract in the JSON the service returns. */
  path: string;
  format: "json";
}

/**
 * The abstract services, tried in order (see `findAbstract` in src/sources/abstracts.ts):
 * Crossref by DOI, PubMed Central by PMCID, PubMed by PMID.
 */
export const abstractSources: AbstractSource[] = [
  {
    name: "crossref",
    wikidataProperty: { id: "P356", label: "DOI" },
    url: (id) => `https://api.crossref.org/v1/works/${id}`,
    path: "message.abstract",
    format: "json",
  },
  {
    name: "pmc", // PubMed Central
    wikidataProperty: { id: "P932", label: "PMCID" },
    url: (id) =>
      `https://www.ebi.ac.uk/europepmc/webservices/rest/article/PMC/PMC${id}?resultType=core&format=json`,
    path: "result.abstractText",
    format: "json",
  },
  {
    name: "pubmed",
    wikidataProperty: { id: "P698", label: "PMID" },
    url: (id) =>
      `https://www.ebi.ac.uk/europepmc/webservices/rest/article/MED/${id}?resultType=core&format=json`,
    path: "result.abstractText",
    format: "json",
  },
];

/** Crossref works API, used for licence and publisher. */
export const crossrefWorkUrl = (doi: string): string =>
  `https://api.crossref.org/works/${encodeURIComponent(doi)}`;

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
}

/**
 * Command-line flags merged with the defaults above.
 *
 * @param args the arguments, normally `Deno.args`
 * @returns the options of the run
 */
export function parseOptions(args: string[]): RunOptions {
  const parsed = parseArgs(args, {
    string: ["items", "file", "url", "cron"],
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
    },
    default: {
      pull: true,
      prune: false,
      url: null,
      items: null,
      file: null,
      cron: settings.schedule,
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
  };
}
