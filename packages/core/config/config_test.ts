// deno-lint-ignore-file no-explicit-any
import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { stringify as tomlStringify } from "@std/toml";
import { parse as yamlParse } from "@std/yaml";
import {
  ConfigError,
  fillUrl,
  formatOf,
  loadConfig,
  parseConfig,
  selectProject,
  validateConfig,
} from "../mod.ts";

const DEFAULT =
  new URL("../../../config/enkore.yaml", import.meta.url).pathname;
const text = await Deno.readTextFile(DEFAULT);
const raw = () => structuredClone(yamlParse(text)) as any;

function issues(mutate: (c: any) => void): string[] {
  const c = raw();
  mutate(c);
  try {
    validateConfig(c);
  } catch (e) {
    assert(e instanceof ConfigError);
    return e.issues;
  }
  throw new Error("expected a ConfigError");
}

Deno.test("the shipped default config is valid", () => {
  const config = parseConfig(text, "yaml");
  assertEquals(selectProject(config).name, "enkore");
});

Deno.test("YAML, JSON and TOML give the same config", () => {
  const fromYaml = parseConfig(text, "yaml");
  assertEquals(parseConfig(JSON.stringify(raw()), "json"), fromYaml);
  assertEquals(parseConfig(tomlStringify(raw()), "toml"), fromYaml);
});

Deno.test("loadConfig picks the format from the extension", async () => {
  const dir = await Deno.makeTempDir();
  await Deno.writeTextFile(`${dir}/a.json`, JSON.stringify(raw()));
  await Deno.writeTextFile(`${dir}/a.toml`, tomlStringify(raw()));
  await Deno.writeTextFile(`${dir}/a.yml`, text);
  for (const f of ["a.json", "a.toml", "a.yml"]) {
    assertEquals(Object.keys((await loadConfig(`${dir}/${f}`)).projects), [
      "enkore",
    ]);
  }
  assertThrows(
    () => formatOf("a.ini"),
    ConfigError,
    "unsupported config extension",
  );
  await assertRejects(
    () => loadConfig(`${dir}/missing.yaml`),
    ConfigError,
    "cannot read file",
  );
});

Deno.test("syntax errors are reported as ConfigError", () => {
  assertThrows(
    () => parseConfig("{ nope", "json", "x.json"),
    ConfigError,
    "x.json",
  );
  assertThrows(
    () => parseConfig("a: [", "yaml"),
    ConfigError,
    "not valid YAML",
  );
});

Deno.test("several project setups side by side", () => {
  const c = raw();
  c.projects.second = structuredClone(c.projects.enkore);
  c.projects.second.outputs.processed = "./other/processed/";
  c.projects.second.schedules = [{
    name: "nightly",
    cron: "0 0 3 * * *",
    enabled: true,
  }];
  const config = validateConfig(c);
  assertEquals(selectProject(config).name, "enkore");
  assertEquals(
    selectProject(config, "second").project.outputs.processed,
    "./other/processed/",
  );
  assertThrows(
    () => selectProject(config, "third"),
    ConfigError,
    "not found (have: enkore, second)",
  );
});

Deno.test("errors name the path of every problem", () => {
  const found = issues((c) => {
    c.projects.enkore.sources.entries.minShare = 5;
    c.projects.enkore.sources.entries.endpoint = "nowhere";
    c.projects.enkore.outputs.logs = "";
    c.projects.enkore.processing.batchSize = 0;
    c.projects.enkore.schedules[0].cron = "often";
    c.projects.enkore.endpoints.qlever.url = "not a url";
    c.projects.enkore.extra = 1;
  });
  const has = (s: string) =>
    assert(
      found.some((i) => i.includes(s)),
      `${s} not in:\n${found.join("\n")}`,
    );
  has(
    "projects.enkore.sources.entries.minShare: expected a number between 0 and 1, got 5",
  );
  has(
    'projects.enkore.sources.entries.endpoint: endpoint "nowhere" is not defined',
  );
  has("projects.enkore.outputs.logs: expected a non-empty string");
  has("projects.enkore.processing.batchSize: expected a number >= 1, got 0");
  has('projects.enkore.schedules[0].cron: not a cron expression: "often"');
  has("projects.enkore.endpoints.qlever.url: not a valid URL");
  has("projects.enkore.extra: unknown key");
});

Deno.test("references must point at an endpoint of the right kind", () => {
  const found = issues((c) => {
    c.projects.enkore.sources.licence = "qlever";
    c.projects.enkore.endpoints.qlever.kind = "ftp";
  });
  assert(
    found.some((i) =>
      i.includes("endpoints.qlever.kind: expected sparql, rest or oai-pmh")
    ),
  );
  assert(
    found.some((i) =>
      i.includes('sources.licence: endpoint "qlever" is not defined') ||
      i.includes("sources.licence")
    ),
  );
});

Deno.test("version, projects and default are checked", () => {
  assert(issues((c) => (c.version = 2))[0].startsWith("config.version"));
  assert(issues((c) => (c.projects = {}))[0].startsWith("config.projects"));
  assert(issues((c) => (c.default = "zzz"))[0].includes("config.default"));
  assert(
    issues((c) => (c.projects.enkore.sources.abstracts[0].property.id = "DOI"))
      .some((i) => i.includes("P356")),
  );
  assert(
    issues((c) =>
      c.projects.enkore.sources.abstracts.push(
        c.projects.enkore.sources.abstracts[0],
      )
    ).some((i) => i.includes("duplicate source name")),
  );
});

Deno.test("fillUrl", () => {
  assertEquals(fillUrl("https://x/{id}", "a b"), "https://x/a b");
  assertEquals(
    fillUrl("https://x/{id:encoded}", "10.1/a b"),
    "https://x/10.1%2Fa%20b",
  );
});

Deno.test("${VAR} and ${VAR:-default} are filled from the environment", () => {
  const env = (n: string) => ({ HIK_X: "https://example.org/sparql" })[n];
  const doc = raw();
  doc.projects.enkore.endpoints.qlever.url = "${HIK_X}";
  doc.projects.enkore.outputs.logs = "${HIK_LOGS:-./logs/}";
  doc.projects.enkore.outputs.processed = "$${literal}/";
  const config = parseConfig(JSON.stringify(doc), "json", undefined, env);
  const p = selectProject(config).project;
  assertEquals(p.endpoints.qlever.url, "https://example.org/sparql");
  assertEquals(p.outputs.logs, "./logs/");
  assertEquals(p.outputs.processed, "${literal}/");
});

Deno.test("unset variables without a default are all reported with their path", () => {
  const doc = raw();
  doc.projects.enkore.endpoints.qlever.url = "${HIK_A}";
  doc.projects.enkore.outputs.logs = "${HIK_B}";
  try {
    parseConfig(JSON.stringify(doc), "json", "x.json", () => undefined);
    throw new Error("expected a ConfigError");
  } catch (e) {
    assert(e instanceof ConfigError);
    assertEquals(e.issues.length, 2);
    assert(e.issues[0].includes("projects.enkore.endpoints.qlever.url"));
    assert(e.issues[1].includes("HIK_B"));
  }
});

Deno.test("HIK_CONFIG and HIK_PROJECT choose the config and project", async () => {
  const { loadSettings } = await import("../mod.ts");
  const file = await Deno.makeTempFile({ suffix: ".json" });
  const doc = raw();
  doc.projects.other = structuredClone(doc.projects.enkore);
  doc.projects.other.outputs.logs = "./other-logs/";
  await Deno.writeTextFile(file, JSON.stringify(doc));
  const env = (n: string) => ({ HIK_CONFIG: file, HIK_PROJECT: "other" })[n];
  const fromEnv = await loadSettings([], env);
  assertEquals(fromEnv.project, "other");
  assertEquals(fromEnv.paths.logs, "./other-logs/");
  // a flag beats the variable
  const fromFlag = await loadSettings(["--project", "enkore"], env);
  assertEquals(fromFlag.project, "enkore");
  assertEquals(fromFlag.paths.logs, "./logs/");
});
