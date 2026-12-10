// Issue #93: test entry files are valid, and empty lists are errors, not fallbacks.
import { assertEquals, assertThrows } from "@std/assert";
import { assertEntries, reduceEntries } from "../lib/entries.js";

const item = (q) => ({ item: { type: "uri", value: `http://www.wikidata.org/entity/${q}` }, topic: { value: "x" } });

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

Deno.test("process.js only blanks files outside the list on a full run or with --prune (issue #93)", async () => {
  const src = await Deno.readTextFile("process.js");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assertEquals(/const prune = parsedArgs\.pull \|\| parsedArgs\.prune;/.test(code), true);
  assertEquals(/prune \? await checkWikidataItem\(items\)/.test(code), true);
  assertEquals(/=\s*await checkWikidataItem\(items\);/.test(code), false);
});
