import { assertEquals, assertRejects } from "@std/assert";
import { ConfigError } from "@enkore/core";
import {
  abstractSources,
  applyConfigFromArgs,
  crossrefWorkUrl,
  parseOptions,
  settings,
  sparqlUrl,
} from "../src/config.ts";

// The values the pipeline used before settings came from config/enkore.yaml.
Deno.test("default config reproduces the previous settings", () => {
  assertEquals(settings.entries.endpoint, "https://qlever.dev/api/wikidata");
  assertEquals(settings.entries.minShare, 0.8);
  assertEquals(settings.entries.file, "./corpus/entries_log2.json");
  assertEquals(settings.paths, {
    processed: "./corpus/processed/",
    deletedTemplate: "./corpus/Template_emptied_XML.txt",
    reducedEntries: "./corpus/reduced_entries.json",
    logs: "./logs/",
    publicReport: "/data/project/enkore/public_html/report.html",
  });
  assertEquals(settings.processing, {
    initialOffset: 0,
    processingDelay: 1000,
    batchSize: 1,
  });
  assertEquals(settings.schedule, "");
  assertEquals(abstractSources.map((s) => s.name), [
    "crossref",
    "pmc",
    "pubmed",
  ]);
  assertEquals(
    abstractSources[0].url("10.1/x"),
    "https://api.crossref.org/v1/works/10.1/x",
  );
  assertEquals(
    abstractSources[1].url("123"),
    "https://www.ebi.ac.uk/europepmc/webservices/rest/article/PMC/PMC123?resultType=core&format=json",
  );
  assertEquals(
    crossrefWorkUrl("10.1/x"),
    "https://api.crossref.org/works/10.1%2Fx",
  );
  assertEquals(
    sparqlUrl().startsWith(
      "https://qlever.dev/api/wikidata?format=json&query=PREFIX%20wd",
    ),
    true,
  );
});

Deno.test("--config and --project switch the setup, others are untouched", async () => {
  const dir = await Deno.makeTempDir();
  const base = await Deno.readTextFile(
    new URL("../config/enkore.yaml", import.meta.url),
  );
  const extra = `
  other:
    endpoints:
      s: { kind: sparql, url: "https://example.org/sparql" }
      r: { kind: rest, url: "https://example.org/abs/{id}" }
    sources:
      entries: { endpoint: s, query: "SELECT ?item WHERE {}", minShare: 0.5, file: ./o/entries.json }
      abstracts:
        - { name: ex, endpoint: r, property: { id: P356, label: DOI }, path: a.b }
      licence: r
    outputs: { processed: ./o/p/, deletedTemplate: ./o/t.txt, reducedEntries: ./o/r.json, logs: ./o/logs/, publicReport: ./o/report.html }
    processing: { initialOffset: 3, delay: 50, batchSize: 4 }
    schedules:
      - { name: nightly, cron: "0 0 3 * * *", enabled: true }
`;
  await Deno.writeTextFile(`${dir}/multi.yaml`, base + extra);

  const saved = structuredClone({
    settings,
    sources: abstractSources.map((s) => s.name),
  });
  const savedSources = [...abstractSources];
  try {
    await applyConfigFromArgs([
      "--config",
      `${dir}/multi.yaml`,
      "--project",
      "other",
    ]);
    const o = parseOptions([]);
    assertEquals(settings.paths.processed, "./o/p/");
    assertEquals([o.size, o.delay, o.offset, o.cron], [
      4,
      50,
      3,
      "0 0 3 * * *",
    ]);
    assertEquals(o.file, "./o/entries.json");
    assertEquals(abstractSources.map((s) => s.name), ["ex"]);
    assertEquals(abstractSources[0].url("7"), "https://example.org/abs/7");
    assertEquals(sparqlUrl().startsWith("https://example.org/sparql?"), true);

    await assertRejects(
      () =>
        applyConfigFromArgs([
          "--config",
          `${dir}/multi.yaml`,
          "--project",
          "nope",
        ]),
      ConfigError,
      'project "nope" not found',
    );
  } finally {
    Object.assign(settings.entries, saved.settings.entries);
    Object.assign(settings.paths, saved.settings.paths);
    Object.assign(settings.processing, saved.settings.processing);
    settings.schedule = saved.settings.schedule;
    abstractSources.splice(0, abstractSources.length, ...savedSources);
  }
});
