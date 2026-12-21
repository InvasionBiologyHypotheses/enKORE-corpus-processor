/**
 * Abstract sources (issue #26): Crossref, PubMed Central and PubMed, in that order.
 *
 * @module
 */

import get from "just-safe-get";

import { type AbstractSource, abstractSources } from "../settings.ts";
import { getLogger } from "../logger.ts";
import type { WikidataItem } from "../types.ts";

const log = getLogger("abstracts");

/** The abstract from one service, or null when the item has no id there or the service has none. */
export async function fetchAbstract(
  item: WikidataItem,
  service: AbstractSource,
): Promise<string | null> {
  const id = item[service.wikidataProperty.label];
  if (id == null) return null;

  const url = service.url(String(id));
  try {
    const response = await fetch(url);
    if (response.ok) return get(await response.json(), service.path) ?? null;
    await response.body?.cancel();
    if (response.status !== 404) {
      log.warn(`${service.name}: HTTP ${response.status} for ${url}`);
    }
  } catch (error) {
    log.error(`${service.name}: abstract fetch error: ${error} - ${url}`);
  }
  return null;
}

/** The first abstract any service has for the item, or null. */
export async function findAbstract(
  item: WikidataItem,
  sources: AbstractSource[] = abstractSources,
): Promise<string | null> {
  for (const source of sources) {
    const found = await fetchAbstract(item, source);
    if (found) return found;
  }
  return null;
}
