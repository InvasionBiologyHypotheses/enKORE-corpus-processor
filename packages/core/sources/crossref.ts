/**
 * Crossref source (issue #26): licence and publisher of a work, by DOI.
 *
 * @module
 */

import { crossrefWorkUrl } from "../settings.ts";
import { getLogger } from "../logger.ts";
import type { CrossrefItem } from "../types.ts";

const log = getLogger("crossref");

/**
 * The Crossref record for a DOI, or null when there is none (no DOI, not found, or
 * the request failed). Rate limits (429) and 5xx answers are retried with
 * back-off by the shared fetch in src/util/http.ts.
 */
export async function fetchCrossrefItem(doi: string | undefined): Promise<CrossrefItem | null> {
  if (!doi) return null;
  try {
    const response = await fetch(crossrefWorkUrl(doi));
    if (response.ok) return (await response.json())?.message ?? null;
    await response.body?.cancel();
    if (response.status !== 404) {
      log.error(`Fetch failed for ${doi}: HTTP ${response.status}`);
    }
  } catch (error) {
    log.error(`Fetch failed for ${doi}: ${error}`);
  }
  return null;
}
