import * as citationJS from "@citation-js/core";

// ##### Note (issue #93): the citation plugin merges wikibase responses with reduce() but starts from {}, so
// ##### Object.assign(undefined, entities) throws for every item. This re-registers the same parser with a proper start value.
// ##### Remove it once the plugin itself is fixed.
export function installWikidataArrayFix() {
  citationJS.plugins.input.add("@wikidata/array+object", {
    parse(responses) {
      return responses.reduce((combined, { success, entities }) => {
        combined.success &= success;
        Object.assign(combined.entities, entities);
        return combined;
      }, { success: 1, entities: {} });
    },
    parseType: {
      dataType: "Array",
      elementConstraint: "@wikidata/object",
    },
    outputs: "@wikidata/object",
  });
}
