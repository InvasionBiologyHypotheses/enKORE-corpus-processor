// Tests for the small modules: metadata processor, saver, config, scheduler, metrics.
import { assert, assertEquals } from "@std/assert";

import { loadSettings, parseOptions, sparqlUrl } from "@hik/core";

import { Metrics } from "@hik/core";
import { buildMetadata } from "@hik/core";
import { FileRecordStore } from "@hik/store";
import { runScheduled } from "../packages/cli/scheduler.ts";
import type { WikidataItem } from "@hik/core";

const settings = await loadSettings([], () => undefined);

const CC = { license: [{ URL: "http://creativecommons.org/licenses/by/4.0/" }], publisher: "Crossref Press" };

Deno.test("buildMetadata gathers one standard structure from the sources", () => {
  const item: WikidataItem = {
    id: "Q5",
    title: "A title",
    author: [{ family: "Doe", given: "Jane" }, { family: "Solo" }, { given: "Only" }],
    issued: { "date-parts": [[2020, 5]] },
    type: "article-journal",
    language: "en",
    DOI: "10.1/x",
    URL: "http://example.org/x",
    keyword: "invasion success,other",
    custom: { hypothesis: [{ id: "Q1", label: "h1" }] },
  };
  const meta = buildMetadata({ wikidataItem: item, crossrefItem: CC, abstract: "An abstract" });
  assertEquals(meta.id, "Q5");
  assertEquals(meta.creators, ["Doe, Jane", "Solo", "Only"]);
  assertEquals(meta.date, "2020-05");
  assertEquals(meta.type, "journal article");
  assertEquals(meta.rights, "http://creativecommons.org/licenses/by/4.0/");
  assertEquals(meta.openAccess, true);
  assertEquals(meta.description, "An abstract");
  assertEquals(meta.publisher, "Crossref Press");
  assertEquals(meta.keywords, ["invasion success", "other"]);
  assertEquals(meta.themes, ["theme:invasion success", "theme:wikidata.org/entity/Q109467185"]);
  assertEquals(meta.hypotheses, ["h1", "wikidata.org/entity/Q1", "hypothesis:h1", "hypothesis:wikidata.org/entity/Q1"]);
  assertEquals(meta.identifiers, [
    "doi:10.1/x",
    "https://scholia.toolforge.org/work/Q5",
    "http://www.wikidata.org/entity/Q5",
    "http://example.org/x",
  ]);
  assertEquals(buildMetadata({ wikidataItem: { id: "Q6" } }).identifiers.filter(Boolean)[0], "https://scholia.toolforge.org/work/Q6");
});

Deno.test("abstracts are only given for openly licensed works", () => {
  const item: WikidataItem = { id: "Q1" };
  assertEquals(buildMetadata({ wikidataItem: item, crossrefItem: CC, abstract: "text" }).description, "text");
  assertEquals(buildMetadata({ wikidataItem: item, crossrefItem: null, abstract: "text" }).description, "");
  const closed = { license: [{ URL: "http://example.org/closed" }] };
  assertEquals(buildMetadata({ wikidataItem: item, crossrefItem: closed, abstract: "text" }).description, "");
  assertEquals(buildMetadata({ wikidataItem: item, crossrefItem: CC, abstract: null }).description, "");
});

Deno.test("rights state any licence URL, but only Creative Commons gives the abstract (issue #105)", () => {
  const item: WikidataItem = { id: "Q1" };
  const tdm = { license: [{ URL: "https://www.elsevier.com/tdm/userlicense/1.0/" }] };
  const meta = buildMetadata({ wikidataItem: item, crossrefItem: tdm, abstract: "text" });
  assertEquals(meta.rights, "https://www.elsevier.com/tdm/userlicense/1.0/");
  assertEquals(meta.openAccess, false);
  assertEquals(meta.description, "");
  assertEquals(buildMetadata({ wikidataItem: item, crossrefItem: { license: [{}] } }).rights, "");
  assertEquals(buildMetadata({ wikidataItem: item, crossrefItem: { license: [{ URL: "not a url" }] } }).rights, "");
  assertEquals(buildMetadata({ wikidataItem: item, crossrefItem: null }).rights, "");
});

Deno.test("an empty licence list does not throw", () => {
  const meta = buildMetadata({ wikidataItem: { id: "Q1" }, crossrefItem: { license: [] } });
  assertEquals(meta.rights, "");
});

Deno.test("FileRecordStore saves, prunes to zero-byte markers and counts", async () => {
  const dir = (await Deno.makeTempDir({ prefix: "store-test-" })) + "/";
  const store = new FileRecordStore(dir, `${dir}no-template.txt`);
  await store.save("Q1", "<a/>");
  await store.save("Q2", "<b/>");
  await store.save("Q3", "");
  await Deno.writeTextFile(`${dir}notes.txt`, "not a record");

  const result = await store.prune(new Set(["Q1"]));
  assertEquals(result, { total: 3, emptied: ["wikidata-Q2.xml"], alreadyEmpty: 1, kept: 1 });
  assertEquals(await Deno.readTextFile(`${dir}wikidata-Q1.xml`), "<a/>");
  assertEquals((await Deno.stat(`${dir}wikidata-Q2.xml`)).size, 0);
  assertEquals(await Deno.readTextFile(`${dir}notes.txt`), "not a record");

  const counts = await store.count();
  assertEquals([counts.total, counts.content, counts.empty], [3, 1, 2]);
  assertEquals(counts.emptyFiles, ["wikidata-Q2.xml", "wikidata-Q3.xml"]);
});

Deno.test("FileRecordStore keeps datestamps stable: unchanged records and tombstones are not rewritten", async () => {
  const dir = (await Deno.makeTempDir({ prefix: "store-stamp-" })) + "/";
  const store = new FileRecordStore(dir, `${dir}no-template.txt`);
  const old = new Date("2024-01-02T03:04:05Z");
  const mtime = async (qid: string) => (await Deno.stat(`${dir}wikidata-${qid}.xml`)).mtime!.getTime();

  await store.save("Q1", "<a/>");
  await store.save("Q2", "<b/>");
  await store.prune(new Set(["Q1"])); // Q2 becomes a tombstone
  await Deno.utime(`${dir}wikidata-Q1.xml`, old, old);
  await Deno.utime(`${dir}wikidata-Q2.xml`, old, old);

  await store.save("Q1", "<a/>"); // same content
  const second = await store.prune(new Set(["Q1"])); // Q2 already deleted
  assertEquals(second.emptied, []);
  assertEquals(second.alreadyEmpty, 1);
  assertEquals(await mtime("Q1"), old.getTime());
  assertEquals(await mtime("Q2"), old.getTime());

  await store.save("Q1", "<a>changed</a>"); // new content moves the datestamp
  assert(await mtime("Q1") > old.getTime());
  await store.save("Q2", "<b/>"); // a deleted record that comes back
  assertEquals(await Deno.readTextFile(`${dir}wikidata-Q2.xml`), "<b/>");
});

Deno.test("a pulled run saves to the configured entries file unless -f says otherwise", () => {
  const defaults = parseOptions([], settings);
  assertEquals(defaults.pull, true);
  assertEquals(defaults.file, settings.entries.file);
  assertEquals(defaults.url, sparqlUrl(settings));
  assertEquals(defaults.size, settings.processing.batchSize);
  const test = parseOptions(["-p", "false", "-f", "./tests/fixtures/entries/entries_test00.json", "-s", "5", "-d", "10"], settings);
  assertEquals([test.pull, test.file, test.url, test.size, test.delay], [false, "./tests/fixtures/entries/entries_test00.json", null, 5, 10]);
  assertEquals(parseOptions(["--no-pull", "--prune"], settings).prune, true);
  assertEquals(parseOptions(["-i", "a|b"], settings).items, "a|b");
});

Deno.test("the SPARQL URL asks for JSON and carries the whole query", () => {
  const url = new URL(sparqlUrl(settings));
  assertEquals(url.origin + url.pathname, "https://qlever.dev/api/wikidata");
  assertEquals(url.searchParams.get("format"), "json");
  assert(url.searchParams.get("query")!.includes("wdt:P6104 wd:Q56241615"));
});

Deno.test("runScheduled without a schedule runs the job once", async () => {
  let runs = 0;
  await runScheduled(() => {
    runs++;
    return Promise.resolve();
  }, "");
  assertEquals(runs, 1);
});

Deno.test("Metrics counts by name and lists them sorted", () => {
  const m = new Metrics();
  m.increment("b");
  m.increment("a", 2);
  m.increment("b");
  assertEquals(m.get("b"), 2);
  assertEquals(m.get("none"), 0);
  assertEquals(Object.keys(m.snapshot()), ["a", "b"]);
});
