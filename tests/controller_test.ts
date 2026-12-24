// The controller runs the whole pipeline here, with stand-ins for the network
// modules and a temporary corpus, so the order of the steps and what a run may
// touch are tested without Wikidata.
import { assert, assertEquals } from "@std/assert";

import { loadSettings, parseOptions, type RunOptions, type Settings } from "@hik/core";
import { type Modules, runPipeline } from "../packages/cli/controller.ts";
import { RunLog } from "@hik/core";
import { FileRecordStore } from "@hik/store";
import type { SparqlEntries, WikidataItem } from "@hik/core";

const base = await loadSettings([], () => undefined);
const entity = (q: string) => `http://www.wikidata.org/entity/${q}`;
const entries = (...qids: string[]): SparqlEntries => ({
  results: { bindings: qids.map((q) => ({ item: { type: "uri", value: entity(q) } })) },
});

const work = (id: string, extra: Partial<WikidataItem> = {}): WikidataItem => ({
  id,
  title: `Title of ${id}`,
  author: [{ family: "Doe", given: "Jane" }],
  issued: { "date-parts": [[2020]] },
  ...extra,
});

/** A temporary corpus, with settings whose paths point into it. */
async function withCorpus(
  existing: Record<string, string>,
  test: (ctx: { dir: string; settings: Settings; modules: Modules; read: (qid: string) => Promise<string> }) => Promise<void>,
  { fail = [] as string[] } = {},
) {
  const dir = await Deno.makeTempDir({ prefix: "controller-test-" });
  await Deno.mkdir(`${dir}/processed`);
  await Deno.mkdir(`${dir}/logs`);
  for (const [name, text] of Object.entries(existing)) {
    await Deno.writeTextFile(`${dir}/processed/${name}`, text);
  }
  const settings: Settings = {
    ...base,
    paths: {
      ...base.paths,
      processed: `${dir}/processed/`,
      logs: `${dir}/logs/`,
      reducedEntries: `${dir}/reduced.json`,
      deletedTemplate: `${dir}/none.txt`,
      publicReport: `${dir}/no-such-dir/report.html`,
    },
  };
  const modules: Modules = {
    fetchEntries: () => Promise.resolve(entries("Q1", "Q2")),
    fetchItems: (urls) => {
      return Promise.resolve(urls.map((u) => work(u.replace("http://www.wikidata.org/entity/", ""))));
    },
    fetchSources: (item) => {
      if (fail.includes(item.id)) return Promise.reject(new Error("source down"));
      return Promise.resolve({ wikidataItem: item });
    },
    store: new FileRecordStore(settings.paths.processed, settings.paths.deletedTemplate),
    runLog: new RunLog(`${dir}/logs/`),
    sleep: () => Promise.resolve(),
  };
  try {
    await test({
      dir,
      settings,
      modules,
      read: (qid) => Deno.readTextFile(`${dir}/processed/wikidata-${qid}.xml`),
    });
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const options = (args: string[]): RunOptions => parseOptions(args, base);
const sizeOf = async (dir: string, name: string) => (await Deno.stat(`${dir}/processed/${name}`)).size;

Deno.test("a full pull writes every record, blanks the ones not listed and writes the reports", async () => {
  await withCorpus({ "wikidata-Q9.xml": "<old/>", "wikidata-Q1.xml": "<old/>" }, async ({ settings, dir, modules, read }) => {
    const result = await runPipeline(options(["--pull", "-f", `${dir}/e.json`]), settings, modules);
    assertEquals(result.items, 2);
    assertEquals(result.metrics["records written"], 2);
    assert((await read("Q1")).includes("<dc:title>Title of Q1</dc:title>"));
    assert((await read("Q2")).includes("<dc:title>Title of Q2</dc:title>"));
    assertEquals(await sizeOf(dir, "wikidata-Q9.xml"), 0);
    assertEquals(JSON.parse(await Deno.readTextFile(`${dir}/reduced.json`)).results.bindings.length, 2);
    assertEquals(JSON.parse(await Deno.readTextFile(`${dir}/logs/flags.json`)).total, 0);
    assert((await Deno.readTextFile(`${dir}/logs/report.html`)).includes("HiK Processor report"));
    assert((await Deno.readTextFile(`${dir}/logs/Log_emptied_files.txt`)).includes("#v1[1]#v1"));
  });
});

Deno.test("a run over a saved list leaves the other records alone, and --prune blanks them (issue #93)", async () => {
  await withCorpus({ "wikidata-Q9.xml": "<old/>" }, async ({ settings, dir, modules }) => {
    await runPipeline(options(["--no-pull", "-f", `${dir}/e.json`]), settings, modules);
    assertEquals(await sizeOf(dir, "wikidata-Q9.xml"), 6);
    await runPipeline(options(["--no-pull", "--prune", "-f", `${dir}/e.json`]), settings, modules);
    assertEquals(await sizeOf(dir, "wikidata-Q9.xml"), 0);
  });
});

Deno.test("-i items are processed without fetching entries, and never prune", async () => {
  await withCorpus({ "wikidata-Q9.xml": "<old/>" }, async ({ settings, modules, read, dir }) => {
    let entriesFetched = false;
    modules.fetchEntries = () => {
      entriesFetched = true;
      return Promise.resolve(entries("Q1"));
    };
    await runPipeline(options(["-i", `${entity("Q7")}|${entity("Q8")}`]), settings, modules);
    assertEquals(entriesFetched, false);
    assert((await read("Q7")).includes("Title of Q7"));
    assert((await read("Q8")).includes("Title of Q8"));
    assertEquals(await sizeOf(dir, "wikidata-Q9.xml"), 6);
  });
});

Deno.test("an item whose sources fail does not stop the others", async () => {
  await withCorpus({}, async ({ settings, modules, read, dir }) => {
    const result = await runPipeline(options(["--no-pull", "-f", `${dir}/e.json`]), settings, modules);
    assertEquals(result.metrics["items failed"], 1);
    assertEquals(result.metrics["records written"], 1);
    assert((await read("Q2")).includes("Title of Q2"));
  }, { fail: ["Q1"] });
});

Deno.test("a record with a missing required field is written and flagged", async () => {
  await withCorpus({}, async ({ settings, modules, dir, read }) => {
    modules.fetchEntries = () => Promise.resolve(entries("Q1"));
    modules.fetchItems = (urls) =>
      Promise.resolve(urls.map((u) => work(u.split("/").pop()!, { title: undefined })));
    const result = await runPipeline(options(["--no-pull", "-f", `${dir}/e.json`]), settings, modules);
    assertEquals(result.metrics["records written"], 1);
    assert((await read("Q1")).includes("dc:identifier"));
    const flags = JSON.parse(await Deno.readTextFile(`${dir}/logs/flags.json`));
    assert(flags.flags.some((f: { qid: string; rule: string }) => f.qid === "Q1" && f.rule === "missing-field"));
  });
});

Deno.test("an empty list of items ends the run without touching the corpus", async () => {
  await withCorpus({ "wikidata-Q9.xml": "<old/>" }, async ({ settings, modules, dir }) => {
    modules.fetchEntries = () => Promise.resolve({ results: { bindings: [] } });
    const result = await runPipeline(options(["--pull", "-f", `${dir}/e.json`]), settings, modules);
    assertEquals(result.items, 0);
    assertEquals(await sizeOf(dir, "wikidata-Q9.xml"), 6);
  });
});

Deno.test("one item that cannot be fetched does not fail the rest of its batch", async () => {
  await withCorpus({}, async ({ settings, modules, read, dir }) => {
    const fetched: string[][] = [];
    modules.fetchItems = (urls) => {
      fetched.push(urls);
      if (urls.some((u) => u.endsWith("/Q1"))) return Promise.reject(new Error("bad item"));
      return Promise.resolve(urls.map((u) => work(u.split("/").pop()!)));
    };
    const result = await runPipeline(options(["--no-pull", "-s", "2", "-f", `${dir}/e.json`]), settings, modules);
    assertEquals(result.metrics["items not fetched"], 1);
    assertEquals(result.metrics["batches retried singly"], 1);
    assertEquals(result.metrics["records written"], 1);
    assert((await read("Q2")).includes("Title of Q2"));
  });
});
