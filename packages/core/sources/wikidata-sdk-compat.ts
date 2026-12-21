/**
 * "wikidata-sdk" is mapped to this file in import_map.json (issue #93).
 *
 * The citation.js plugin does `import wdk from "wikidata-sdk"` and uses only
 * wdk.getManyEntities(ids, languages) and wdk.simplify.entities(entities, options).
 * wikidata-sdk stopped at 8.1.1 (a thin wrapper around wikibase-sdk 8.x), and
 * wikibase-sdk 8 throws "entity-schema claim parser isn't implemented" on items
 * with entity-schema statements. wikibase-sdk added that parser in 10.1.0, so this
 * shim exposes the same two calls on top of the current wikibase-sdk.
 *
 * @module
 */
import wbk from "wikibase-sdk/wikidata.org";

/** Stands in for the `wikidata-sdk` package: only `getManyEntities` and `simplify` are provided. */
export default {
  getManyEntities(ids: string[], languages?: string[]) {
    return wbk.getManyEntities({
      ids: ids as Parameters<typeof wbk.getManyEntities>[0]["ids"],
      languages: languages as Parameters<typeof wbk.getManyEntities>[0]["languages"],
    });
  },
  simplify: wbk.simplify,
};
