/**
 * Metadata source fetcher (issue #26): all sources for an item, in one bundle.
 *
 * A source module returns data for one identifier and nothing else. To add a
 * source, add a module here and call it from fetchSources().
 *
 * @module
 */

import type { SourceBundle, WikidataItem } from "../types.ts";
import { findAbstract } from "./abstracts.ts";
import { fetchCrossrefItem } from "./crossref.ts";

export { fetchWikidataItems, initWikidataSource } from "./wikidata.ts";

/** Everything the other sources have for a work that Wikidata already described. */
export async function fetchSources(wikidataItem: WikidataItem): Promise<SourceBundle> {
  const crossrefItem = await fetchCrossrefItem(wikidataItem.DOI);
  const abstract = await findAbstract(wikidataItem);
  return { wikidataItem, crossrefItem, abstract };
}
