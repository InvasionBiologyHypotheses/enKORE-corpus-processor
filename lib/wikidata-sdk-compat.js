// "wikidata-sdk" is mapped to this file in import_map.json (issue #93).
//
// The citation.js plugin does `import wdk from "wikidata-sdk"` and uses only
// wdk.getManyEntities(ids, languages) and wdk.simplify.entities(entities, options).
// wikidata-sdk stopped at 8.1.1 (a thin wrapper around wikibase-sdk 8.x), and
// wikibase-sdk 8 throws "entity-schema claim parser isn't implemented" on items
// with entity-schema statements. wikibase-sdk added that parser in 10.1.0, so this
// shim exposes the same two calls on top of the current wikibase-sdk.
import wbk from "wikibase-sdk/wikidata.org";

export default {
  getManyEntities(ids, languages) {
    return wbk.getManyEntities({ ids, languages });
  },
  simplify: wbk.simplify,
};
