/**
 * Entry fetcher module (issue #25): which works to process.
 *
 * The entries are SPARQL JSON from the Wikidata Query Service, either pulled
 * from the endpoint (and saved) or read from a saved file. Before #93 an empty
 * list did not stop a run: the old "reduce" step re-read corpus/entries_log1.json,
 * replaced the entries it had been given and so turned a test run with an empty
 * file into a run over every item. An empty or malformed list is now an error,
 * and de-duplication works on the list that was given.
 *
 * @module
 */

import { getLogger } from "../logger.ts";
import type { SparqlEntries } from "../types.ts";
import { readJSON, readJSONFromURL, writeJSON } from "../util/files.ts";

const log = getLogger("entries");

/** Prefix of an item's URL in the entries. */
export const WIKIDATA_ENTITY_PREFIX = "http://www.wikidata.org/entity/";

/** Throws unless `entries` is SPARQL JSON with at least one binding that has an item URL. */
export function assertEntries(
  entries: unknown,
  source = "entries",
): asserts entries is SparqlEntries {
  // deno-lint-ignore no-explicit-any
  const bindings = (entries as any)?.results?.bindings;
  if (!Array.isArray(bindings)) {
    throw new Error(`${source}: no results.bindings array (not SPARQL JSON, or the file is empty)`);
  }
  if (bindings.length === 0) {
    throw new Error(`${source}: results.bindings is empty, so there is nothing to process`);
  }
  const bad = bindings.findIndex((b) => typeof b?.item?.value !== "string");
  if (bad !== -1) {
    throw new Error(`${source}: binding ${bad} has no item.value`);
  }
}

/**
 * Same list with one binding per item URL, in first-seen order, keeping only
 * the item (the other columns were never used downstream).
 */
export function reduceEntries(entries: SparqlEntries): SparqlEntries {
  const seen = new Set<string>();
  const bindings: SparqlEntries["results"]["bindings"] = [];
  for (const b of entries?.results?.bindings ?? []) {
    const url = b?.item?.value;
    if (typeof url !== "string" || seen.has(url)) continue;
    seen.add(url);
    bindings.push({ item: b.item });
  }
  return { head: entries?.head, results: { bindings } };
}

/** The item URLs in a list of entries. */
export function itemUrls(entries: SparqlEntries): string[] {
  return entries.results.bindings.map((b) => b.item.value);
}

/** Q-id of an item URL: "http://www.wikidata.org/entity/Q1" -> "Q1". */
export function qidOf(itemUrl: string): string {
  return itemUrl.replace(WIKIDATA_ENTITY_PREFIX, "");
}

/** Where {@linkcode fetchEntries} gets the entries from. */
export interface EntrySource {
  /** Pull from the SPARQL endpoint (true) or read from `file` (false). */
  pull: boolean;
  /** The SPARQL URL to pull from. */
  url: string | null;
  /** Where a pulled list is saved, or the file to read when not pulling. */
  file: string | null;
}

/**
 * Gets the entries, checks them and returns them de-duplicated. A pulled list is
 * saved to `file` when one is given. Throws when the list is missing, empty or
 * not SPARQL JSON.
 */
export async function fetchEntries({ pull, url, file }: EntrySource): Promise<SparqlEntries> {
  let entries: unknown;
  if (pull) {
    if (!url) throw new Error("no entries URL to pull from");
    log.info(`Fetching entries from ${url}`);
    entries = await readJSONFromURL(url);
    if (file) {
      await writeJSON(file, entries, null, 2);
      log.debug(`Saved entries to ${file}`);
    }
  } else {
    if (!file) throw new Error("no entries file to read (give one with -f)");
    log.info(`Reading entries from ${file}`);
    entries = await readJSON(file);
  }

  assertEntries(entries, file || url || "entries");
  const reduced = reduceEntries(entries);
  log.debug(
    `${entries.results.bindings.length} entries reduced to ${reduced.results.bindings.length} unique items`,
  );
  return reduced;
}
