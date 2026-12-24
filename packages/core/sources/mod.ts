/**
 * Metadata source fetcher (issue #26): all sources for an item, in one bundle.
 *
 * A source module returns data for one identifier and nothing else. To add a
 * source, add a module here and call it from fetchSources().
 *
 * @module
 */

import type { Settings } from "../settings.ts";
import type { SourceBundle, WikidataItem } from "../types.ts";
import { findAbstract } from "./abstracts.ts";
import { fetchCrossrefItem } from "./crossref.ts";

export { fetchWikidataItems, initWikidataSource } from "./wikidata.ts";

/** Everything the other sources have for a work that Wikidata already described. */
export async function fetchSources(
  wikidataItem: WikidataItem,
  settings: Pick<Settings, "abstractSources" | "crossrefWorkUrl">,
): Promise<SourceBundle> {
  const crossrefItem = await fetchCrossrefItem(wikidataItem.DOI, settings.crossrefWorkUrl);
  const abstract = await findAbstract(wikidataItem, settings.abstractSources);
  return { wikidataItem, crossrefItem, abstract };
}
