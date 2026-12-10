import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FlagCollector, qidFromFilename, summaryMarkdown, writeFlagsReport } from "../src/quality/flags.ts";

test("collector de-duplicates by record, field and rule", () => {
  const c = new FlagCollector();
  c.add({ qid: "Q2", field: "dc:title", rule: "mojibake", snippet: "a" });
  c.add({ qid: "Q2", field: "dc:title", rule: "mojibake", snippet: "b" });
  c.add({ qid: "Q10", field: "dc:title", rule: "missing-field" });
  c.add({ qid: "Q2", field: "dc:description", rule: "mojibake" });
  const r = c.toReport();
  assert.equal(r.total, 3);
  assert.equal(r.records, 2);
  assert.deepEqual(r.byRule, { "missing-field": 1, mojibake: 2 });
  assert.deepEqual(r.flags.map((f) => f.qid), ["Q2", "Q2", "Q10"]);
});

test("qidFromFilename", () => {
  assert.equal(qidFromFilename("wikidata-Q56157099.xml"), "Q56157099");
});

test("report is written, summary appended, and a rise is warned about", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flags-"));
  const path = join(dir, "flags.json");
  const summary = join(dir, "summary.md");
  writeFileSync(path, JSON.stringify({ total: 1 }));
  const c = new FlagCollector();
  c.add({ qid: "Q1", field: "dc:title", rule: "mojibake", snippet: "Ã©" });
  c.add({ qid: "Q2", field: "dc:title", rule: "unknown-entity", snippet: "&x;" });

  const logged: string[] = [];
  const orig = console.log;
  console.log = (m: unknown) => logged.push(String(m));
  process.env.GITHUB_STEP_SUMMARY = summary;
  try {
    const { previousTotal } = await writeFlagsReport(c, {
      path,
      validation: { valid: 5, invalid: 0, deleted: 2 },
    });
    assert.equal(previousTotal, 1);
  } finally {
    console.log = orig;
    delete process.env.GITHUB_STEP_SUMMARY;
  }
  const written = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(written.total, 2);
  assert.deepEqual(written.validation, { valid: 5, invalid: 0, deleted: 2 });
  assert.match(readFileSync(summary, "utf8"), /Flags: 2 in 2 records \(previous run: 1\)/);
  assert.ok(logged.some((l) => l.startsWith("::warning")));
});

test("summary without flags has no table", () => {
  const md = summaryMarkdown({ total: 0, records: 0, byRule: {} } as never);
  assert.doesNotMatch(md, /\| Rule/);
});
