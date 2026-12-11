import { assertEquals } from "@std/assert";
import * as citationJS from "@citation-js/core";
import "@enkore/citationjs-plugin";
import { installWikidataArrayFix } from "../src/sources/citation-fixes.ts";

Deno.test("an array of wikibase responses is merged instead of throwing (issue #93)", () => {
  installWikidataArrayFix();
  const merged = citationJS.plugins.input.chain(
    [{ success: 1, entities: {} }, { success: 1, entities: {} }] as never,
    { target: "@wikidata/object", generateGraph: false } as never,
  ) as unknown as { success: number; entities: object };
  assertEquals(merged.success, 1);
  assertEquals(merged.entities, {});
});
