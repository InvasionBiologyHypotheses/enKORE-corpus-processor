// Issue #93: entity-schema statements no longer break simplifying an entity.
import { assertEquals } from "@std/assert";
import wdk from "wikidata-sdk";

Deno.test("simplify.entities handles an entity-schema claim", () => {
  const entity = {
    id: "Q1", type: "item", labels: {}, descriptions: {}, aliases: {}, sitelinks: {},
    claims: {
      P12345: [{
        mainsnak: { snaktype: "value", property: "P12345", datatype: "entity-schema",
          datavalue: { type: "wikibase-entityid", value: { "entity-type": "entity-schema", id: "E10" } } },
        type: "statement", rank: "normal",
      }],
    },
  };
  const out = wdk.simplify.entities({ Q1: entity } as never, { keepQualifiers: true, timeConverter: "simple-day" }) as never as { Q1: { claims: { P12345: { value: string }[] } } };
  assertEquals(out.Q1.claims.P12345[0].value, "E10");
});

Deno.test("getManyEntities returns wbgetentities URLs", () => {
  const urls = wdk.getManyEntities(["Q1", "Q2"], ["en"]);
  assertEquals(urls.length, 1);
  assertEquals(urls[0]!.includes("action=wbgetentities"), true);
});
