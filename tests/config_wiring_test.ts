import { assertEquals, assertRejects } from "@std/assert";
import { ConfigError, loadSettings, parseOptions, sparqlUrl } from "@hik/core";

const noEnv = () => undefined;

Deno.test("default config reproduces the previous settings", async () => {
  const settings = await loadSettings([], noEnv);
  assertEquals(settings.entries.endpoint, "https://qlever.dev/api/wikidata");
  assertEquals(settings.entries.minShare, 0.8);
  assertEquals(settings.entries.file, "./corpus/entries_log2.json");
  assertEquals(settings.paths, {
    processed: "./corpus/oai_pmh/oai_dc/",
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
  assertEquals(settings.abstractSources.map((s) => s.name), [
    "crossref",
    "pmc",
    "pubmed",
  ]);
  assertEquals(
    settings.abstractSources[0].url("10.1/x"),
    "https://api.crossref.org/v1/works/10.1/x",
  );
  assertEquals(
    settings.abstractSources[1].url("123"),
    "https://www.ebi.ac.uk/europepmc/webservices/rest/article/PMC/PMC123?resultType=core&format=json",
  );
  assertEquals(
    settings.crossrefWorkUrl("10.1/x"),
    "https://api.crossref.org/works/10.1%2Fx",
  );
  assertEquals(
    sparqlUrl(settings).startsWith(
      "https://qlever.dev/api/wikidata?format=json&query=PREFIX%20wd",
    ),
    true,
  );
});

Deno.test("--config and --project build the settings of another project", async () => {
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

  await Deno.writeTextFile(`${dir}/multi.yaml`, base + extra);

  const settings = await loadSettings(
    ["--config", `${dir}/multi.yaml`, "--project", "other"],
    noEnv,
  );
  const o = parseOptions([], settings);
  assertEquals(settings.project, "other");
  assertEquals(settings.paths.processed, "./o/p/");
  assertEquals([o.size, o.delay, o.offset, o.cron], [4, 50, 3, "0 0 3 * * *"]);
  assertEquals(o.file, "./o/entries.json");
  assertEquals(settings.abstractSources.map((s) => s.name), ["ex"]);
  assertEquals(
    settings.abstractSources[0].url("7"),
    "https://example.org/abs/7",
  );
  assertEquals(
    sparqlUrl(settings).startsWith("https://example.org/sparql?"),
    true,
  );

  // loading another project does not touch settings that were built earlier
  const enkore = await loadSettings([], noEnv);
  assertEquals(enkore.paths.processed, "./corpus/oai_pmh/oai_dc/");

  await assertRejects(
    () =>
      loadSettings(
        ["--config", `${dir}/multi.yaml`, "--project", "nope"],
        noEnv,
      ),
    ConfigError,
    'project "nope" not found',
  );
});
