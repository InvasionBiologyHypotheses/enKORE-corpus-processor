// Entry lists (SPARQL JSON from Wikidata): checking and de-duplicating (issue #93).
//
// Before #93 an empty list did not stop a run. The old "reduce" step always re-read
// corpus/entries_log1.json, replaced the entries it had been given and so turned a
// test run with an empty file into a run over every item. An empty or malformed
// list is now an error, and de-duplication works on the list that was given.

/**
 * Throws unless `entries` is SPARQL JSON with at least one binding that has an item URL.
 * @param {any} entries
 * @param {string} source where the entries came from, for the error message
 */
export function assertEntries(entries, source = "entries") {
  const bindings = entries?.results?.bindings;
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
 * @param {any} entries
 */
export function reduceEntries(entries) {
  const seen = new Set();
  const bindings = [];
  for (const b of entries?.results?.bindings ?? []) {
    const url = b?.item?.value;
    if (typeof url !== "string" || seen.has(url)) continue;
    seen.add(url);
    bindings.push({ item: b.item });
  }
  return { head: entries?.head, results: { bindings } };
}
