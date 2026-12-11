/**
 * Wikidata source (issue #26): works as citation.js returns them.
 *
 * The enKORE citation.js plugin turns a Wikidata item URL into a CSL-JSON work
 * with the extra fields the corpus needs (keyword, custom.hypothesis, ...).
 *
 * @module
 */

import * as citationJS from "@citation-js/core";
import "@enkore/citationjs-plugin";

import type { WikidataItem } from "../types.ts";
import { installWikidataArrayFix } from "./citation-fixes.ts";

/** Whether {@linkcode initWikidataSource} has run. */
let ready = false;

/** Registers the parser fix and the User-Agent citation.js sends. Safe to call more than once. */
export function initWikidataSource(userAgent: string): void {
  if (ready) return;
  installWikidataArrayFix();
  citationJS.util.setUserAgent(userAgent);
  ready = true;
}

/** Fetches the works for a batch of item URLs (or Q-ids) in one request. */
export async function fetchWikidataItems(items: string[]): Promise<WikidataItem[]> {
  const { data } = await citationJS.Cite.async(items);
  return data as WikidataItem[];
}
