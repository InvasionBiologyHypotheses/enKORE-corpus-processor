import { assertEquals } from "@std/assert";
import * as citationJS from "@citation-js/core";
import "@enkore/citationjs-plugin";
import { installWikidataArrayFix } from "../lib/citation-fixes.js";

Deno.test("an array of wikibase responses is merged instead of throwing (issue #93)", () => {
  installWikidataArrayFix();
  const merged = citationJS.plugins.input.chain(
    [{ success: 1, entities: {} }, { success: 1, entities: {} }],
    { target: "@wikidata/object", generateGraph: false },
  );
  assertEquals(merged.success, 1);
  assertEquals(merged.entities, {});
});
