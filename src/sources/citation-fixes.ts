/**
 * Fix for the citation.js Wikidata plugin (issue #93).
 *
 * @module
 */
import * as citationJS from "@citation-js/core";

/**
 * Re-registers the plugin's `@wikidata/array+object` input parser with a proper start value.
 *
 * The citation plugin merges wikibase responses with `reduce()` but starts from `{}`, so
 * `Object.assign(undefined, entities)` throws for every item. Remove this once the plugin
 * itself is fixed.
 */
export function installWikidataArrayFix(): void {
  // The plugin API accepts "outputs", which the published types leave out.
  const parser = {
    parse(responses: { success: number; entities: object }[]) {
      return responses.reduce(
        (combined, { success, entities }) => {
          combined.success &= success;
          Object.assign(combined.entities, entities);
          return combined;
        },
        { success: 1, entities: {} },
      );
    },
    parseType: {
      dataType: "Array",
      elementConstraint: "@wikidata/object",
    },
    outputs: "@wikidata/object",
  };
  citationJS.plugins.input.add("@wikidata/array+object", parser as never);
}
