// Issue #93: test entry files are valid, and empty lists are errors, not fallbacks.
import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { loadSettings } from "@hik/core";
import { assertEntries, assertNotShrunk, fetchEntries, itemUrls, qidOf, reduceEntries } from "@hik/core";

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

Deno.test("every tests/fixtures/entries/entries_test*.json is non-empty valid SPARQL JSON", async () => {
  for await (const e of Deno.readDir("tests/fixtures/entries")) {
    if (!/^entries_test.*\.json$/.test(e.name)) continue;
    assertEntries(JSON.parse(await Deno.readTextFile(`tests/fixtures/entries/${e.name}`)), e.name);
  }
});

Deno.test("entries_test00.json has a handful of unique items", async () => {
  const d = JSON.parse(await Deno.readTextFile("tests/fixtures/entries/entries_test00.json"));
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

const listOf = (n: number) => ({ results: { bindings: Array.from({ length: n }, (_, i) => item(`Q${i + 1}`)) } });

/** Runs `body` with fetch answering every request with `answer`. */
async function withFetch(answer: unknown, body: () => Promise<void>) {
  const real = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(Response.json(answer));
  try {
    await body();
  } finally {
    globalThis.fetch = real;
  }
}

Deno.test("assertNotShrunk fails on a much shorter list and skips when there is no previous one", () => {
  assertNotShrunk(100, 100, 0.8);
  assertNotShrunk(80, 100, 0.8);
  assertNotShrunk(8, 0, 0.8);
  assertThrows(() => assertNotShrunk(8, 13000, 0.8, "pull"), Error, "8 items against 13000");
});

Deno.test("a pull that shrank is refused and does not overwrite the saved list", async () => {
  const dir = await Deno.makeTempDir({ prefix: "entries-test-" });
  const previous = `${dir}/reduced.json`;
  const file = `${dir}/entries.json`;
  await Deno.writeTextFile(previous, JSON.stringify(listOf(100)));
  await Deno.writeTextFile(file, "kept");
  await withFetch(listOf(8), async () => {
    await assertRejects(() => fetchEntries({ pull: true, url: "https://x/sparql", file, previous }), Error, "previous list");
  });
  assertEquals(await Deno.readTextFile(file), "kept");
});

Deno.test("a pull of about the same size is saved; a missing previous list skips the check", async () => {
  const dir = await Deno.makeTempDir({ prefix: "entries-test-" });
  const file = `${dir}/entries.json`;
  await Deno.writeTextFile(`${dir}/reduced.json`, JSON.stringify(listOf(100)));
  await withFetch(listOf(90), async () => {
    const out = await fetchEntries({ pull: true, url: "https://x/sparql", file, previous: `${dir}/reduced.json` });
    assertEquals(itemUrls(out).length, 90);
    assertEquals(JSON.parse(await Deno.readTextFile(file)).results.bindings.length, 90);
    assertEquals(itemUrls(await fetchEntries({ pull: true, url: "https://x/sparql", file: null, previous: `${dir}/none.json` })).length, 90);
  });
});

Deno.test("an empty pull fails whatever the previous list was", async () => {
  await withFetch({ results: { bindings: [] } }, async () => {
    await assertRejects(() => fetchEntries({ pull: true, url: "https://x/sparql", file: null }), Error, "empty");
  });
});

Deno.test("the default query runs on QLever and needs no federation or label service", async () => {
  const settings = await loadSettings([], () => undefined);
  const SPARQL_QUERY = settings.entries.query;
  assertEquals(settings.entries.endpoint, "https://qlever.dev/api/wikidata");
  assert(SPARQL_QUERY.includes("PREFIX wdt:"));
  assert(!SPARQL_QUERY.includes("SERVICE"));
  assert(settings.entries.minShare > 0 && settings.entries.minShare < 1);
});
