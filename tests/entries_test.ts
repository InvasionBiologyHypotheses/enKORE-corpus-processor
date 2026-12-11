// Issue #93: test entry files are valid, and empty lists are errors, not fallbacks.
import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { assertEntries, fetchEntries, itemUrls, qidOf, reduceEntries } from "../src/entries/fetcher.ts";

const item = (q: string) => ({ item: { type: "uri", value: `http://www.wikidata.org/entity/${q}` }, topic: { value: "x" } });

Deno.test("empty or malformed lists throw", () => {
  assertThrows(() => assertEntries({}, "a.json"), Error, "a.json");
  assertThrows(() => assertEntries({ results: { bindings: [] } }, "a.json"), Error, "empty");
  assertThrows(() => assertEntries({ results: { bindings: [{}] } }, "a.json"), Error, "item.value");
});

Deno.test("reduceEntries keeps one binding per item, in order", () => {
  const out = reduceEntries({ head: { vars: ["item"] }, results: { bindings: [item("Q1"), item("Q2"), item("Q1")] } });
  assertEquals(out.results.bindings.map((b) => b.item.value.split("/").pop()), ["Q1", "Q2"]);
  assertEquals(Object.keys(out.results.bindings[0]), ["item"]);
});

Deno.test("every corpus/entries_test*.json that is tracked is non-empty valid SPARQL JSON", async () => {
  for await (const e of Deno.readDir("corpus")) {
    if (!/^entries_test.*\.json$/.test(e.name)) continue;
    assertEntries(JSON.parse(await Deno.readTextFile(`corpus/${e.name}`)), e.name);
  }
});

Deno.test("entries_test00.json has a handful of unique items", async () => {
  const d = JSON.parse(await Deno.readTextFile("corpus/entries_test00.json"));
  assertEquals(reduceEntries(d).results.bindings.length, d.results.bindings.length);
  assertEquals(d.results.bindings.length >= 3 && d.results.bindings.length <= 5, true);
});

Deno.test("fetchEntries reads, checks and de-duplicates a saved list", async () => {
  const dir = await Deno.makeTempDir({ prefix: "entries-test-" });
  const file = `${dir}/entries.json`;
  await Deno.writeTextFile(file, JSON.stringify({ results: { bindings: [item("Q1"), item("Q1"), item("Q2")] } }));
  const entries = await fetchEntries({ pull: false, url: null, file });
  assertEquals(itemUrls(entries), [
    "http://www.wikidata.org/entity/Q1",
    "http://www.wikidata.org/entity/Q2",
  ]);
  assertEquals(qidOf(itemUrls(entries)[0]!), "Q1");
});

Deno.test("fetchEntries stops on an empty list instead of falling back to another file (issue #93)", async () => {
  const dir = await Deno.makeTempDir({ prefix: "entries-test-" });
  const file = `${dir}/entries.json`;
  await Deno.writeTextFile(file, "{}");
  await assertRejects(() => fetchEntries({ pull: false, url: null, file }), Error, "no results.bindings");
  await assertRejects(() => fetchEntries({ pull: false, url: null, file: null }), Error, "no entries file");
  await assertRejects(() => fetchEntries({ pull: true, url: null, file: null }), Error, "no entries URL");
});
