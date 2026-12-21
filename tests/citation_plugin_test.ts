import { assertEquals } from "@std/assert";
import * as citationJS from "@citation-js/core";
import "@enkore/citationjs-plugin";

Deno.test("an array of wikibase responses is merged by the plugin itself (fixed upstream, plugin PR 1)", () => {
  const merged = citationJS.plugins.input.chain(
    [{ success: 1, entities: {} }, { success: 1, entities: {} }] as never,
    { target: "@wikidata/object", generateGraph: false } as never,
  ) as unknown as { success: number; entities: object };
  assertEquals(merged.success, 1);
  assertEquals(merged.entities, {});
});
