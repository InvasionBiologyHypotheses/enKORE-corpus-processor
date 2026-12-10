// Tests for the Deno-native file access that replaced createRequire and the
// Node fs modules (issue #87).
import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  listFiles,
  readJSON,
  writeJSON,
  writeTXT,
} from "../lib/files.js";
import { function_log_append, function_log_new } from "../lib/log.js";
import { validateCorpus } from "../lib/recordvalidate.js";

async function tempDir() {
  return (await Deno.makeTempDir({ prefix: "files-test-" })) + "/";
}

Deno.test("listFiles returns every entry, sorted, including empty files", async () => {
  const dir = await tempDir();
  await Deno.writeTextFile(`${dir}wikidata-Q3.xml`, "<x/>");
  await Deno.writeTextFile(`${dir}wikidata-Q1.xml`, "");
  await Deno.writeTextFile(`${dir}wikidata-Q2.xml`, "<x/>");
  assertEquals(await listFiles(dir), [
    "wikidata-Q1.xml",
    "wikidata-Q2.xml",
    "wikidata-Q3.xml",
  ]);
});

Deno.test("listFiles fails on a missing directory", async () => {
  await assertRejects(() => listFiles("./no-such-dir-87/"), Deno.errors.NotFound);
});

Deno.test("writeJSON and readJSON round-trip with indentation", async () => {
  const dir = await tempDir();
  const data = { results: { bindings: [{ item: { value: "Q1" } }] } };
  await writeJSON(`${dir}entries.json`, data, null, 2);
  const text = await Deno.readTextFile(`${dir}entries.json`);
  assert(text.includes('\n  "results"'), "expected two-space indentation");
  assertEquals(await readJSON(`${dir}entries.json`), data);
});

Deno.test("readJSON rejects on a missing file so callers can fall back", async () => {
  await assertRejects(() => readJSON("./no-such-file-87.json"));
});

Deno.test("writeTXT writes UTF-8 text and can append", async () => {
  const dir = await tempDir();
  await writeTXT(`${dir}a.xml`, "Größe ");
  await writeTXT(`${dir}a.xml`, "Δ", { append: true });
  assertEquals(await Deno.readTextFile(`${dir}a.xml`), "Größe Δ");
});

Deno.test("writeTXT with an empty template writes a zero-byte tombstone", async () => {
  const dir = await tempDir();
  await Deno.writeTextFile(`${dir}Template_emptied_XML.txt`, "");
  const template = await Deno.readTextFile(`${dir}Template_emptied_XML.txt`);
  await Deno.writeTextFile(`${dir}wikidata-Q9.xml`, "<old/>");
  await writeTXT(`${dir}wikidata-Q9.xml`, template);
  assertEquals((await Deno.stat(`${dir}wikidata-Q9.xml`)).size, 0);
});

Deno.test("function_log_new replaces the file content", async () => {
  const dir = await tempDir();
  function_log_new(dir, "log.txt", "first");
  function_log_new(dir, "log.txt", "second");
  assertEquals(await Deno.readTextFile(`${dir}log.txt`), "second");
});

Deno.test("function_log_append creates the file and keeps lines in order", async () => {
  const dir = await tempDir();
  for (let i = 0; i < 50; i++) function_log_append(dir, "log.txt", `line ${i}`);
  // Written synchronously, so the file is complete as soon as the calls return.
  const text = await Deno.readTextFile(`${dir}log.txt`);
  const expected = Array.from({ length: 50 }, (_, i) => `\r\nline ${i}`).join("");
  assertEquals(text, expected);
});

Deno.test("log functions report but do not throw when the directory is missing", () => {
  const logged = [];
  const orig = console.log;
  console.log = (m) => logged.push(String(m));
  try {
    assertEquals(function_log_append("./no-such-dir-87/", "log.txt", "x"), 0);
    assertEquals(function_log_new("./no-such-dir-87/", "log.txt", "x"), 0);
  } finally {
    console.log = orig;
  }
  assertEquals(logged.length, 2);
});

Deno.test("validateCorpus reads with Deno APIs and leaves tombstones untouched", async () => {
  const dir = await tempDir();
  await Deno.writeTextFile(`${dir}wikidata-Q1.xml`, "<not-closed>");
  await Deno.writeTextFile(`${dir}wikidata-Q2.xml`, "");
  await Deno.writeTextFile(`${dir}notes.txt`, "not a record");
  const summary = await validateCorpus(dir);
  assertEquals(summary.deleted, 1);
  assertEquals(summary.invalid, 1);
  assertEquals(summary.results.map((r) => r.file), ["wikidata-Q1.xml"]);
  assertEquals((await Deno.stat(`${dir}wikidata-Q2.xml`)).size, 0);
});
