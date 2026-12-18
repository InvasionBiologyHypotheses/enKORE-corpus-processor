// Regression tests against the golden-corpus baseline (see
// docs/golden-corpus-baseline.md). tests/fixtures/baseline/ holds, per record:
//   <Q>.old.xml     – the export from before the ASCII filter (913fbdc, Feb 2023)
//   <Q>.current.xml – the file in corpus/processed when the baseline was taken
// manifest.json says which category each record shows; overrides.json lists
// the deliberate (editorial) differences. Regenerate with
// scripts/baseline-report.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classify,
  compareRecords,
  parseFields,
} from "../src/quality/baseline.ts";
import { renderRecord } from "../src/exporter/xml.ts";
import { cleanText } from "../src/exporter/textclean.ts";
import { validateRecord } from "../src/quality/validate.ts";

const dir = new URL("./fixtures/baseline/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, dir), "utf8");
const manifest: Record<string, string[]> = JSON.parse(read("manifest.json"));
const overrides: {
  qid: string;
  field: string;
  category: string;
  old: string;
  current: string;
}[] = JSON.parse(read("overrides.json"));
const NON_ASCII = /[\u0080-\u{10FFFF}]/u;

test("classify tells the categories apart", () => {
  assert.equal(classify("dc:title", "Plain", "Plain"), "same");
  assert.equal(
    classify("dc:title", "Caf\u00e9 Zo\u00eb", "Caf_ Zo_"),
    "underscore",
  );
  assert.equal(classify("dc:title", "Caf\u00e9", "Caf"), "dropped");
  assert.equal(
    classify("dc:title", "A <i>b</i> c", "A b c"),
    "restored-or-cleaned",
  );
  assert.equal(
    classify("dc:title", "A &lt;i&gt;b&lt;/i&gt;", "A &lt;i&gt;b&lt;/i&gt;"),
    "same-needs-cleaning",
  );
  assert.equal(
    classify("dc:title", "\u5916\u6765\u79cd", "Alien species"),
    "editorial-candidate",
  );
  assert.equal(classify("dc:title", "Old title", "Another title"), "other");
});

for (const [category, qids] of Object.entries(manifest)) {
  if (category === "emptied-now" || category === "glued-abstract") continue;
  for (const qid of qids) {
    test(`${qid} still shows the "${category}" difference`, () => {
      const { diffs } = compareRecords(
        read(`${qid}.old.xml`),
        read(`${qid}.current.xml`),
      );
      assert.ok(
        diffs.some((d) => d.category === category),
        `no ${category} diff in ${qid}`,
      );
    });
  }
}

test("records that were emptied since the baseline are still empty tombstones", () => {
  for (const qid of manifest["emptied-now"]) {
    assert.equal(read(`${qid}.current.xml`).trim(), "");
    assert.ok(read(`${qid}.old.xml`).trim().length > 0);
  }
});

test("every old export cleans into a valid record that keeps its non-ASCII text", () => {
  const qids = Object.values(manifest).flat().filter((q) =>
    read(`${q}.old.xml`).trim()
  );
  assert.ok(qids.length >= 20);
  for (const qid of qids) {
    const oldFields = parseFields(read(`${qid}.old.xml`));
    const { xml } = renderRecord(
      oldFields.map((f) => ({ identifier: f.name, data: f.value })),
    );
    const { wellFormed, errors } = validateRecord(xml);
    assert.ok(wellFormed, qid);
    assert.deepEqual(errors, [], qid);
    const out = parseFields(xml).map((f) => f.value).join("\n");
    // Letters and digits outside ASCII in titles and creators must survive.
    for (
      const f of oldFields.filter((x) =>
        x.name === "dc:title" || x.name === "dc:creator"
      )
    ) {
      for (const ch of f.value.normalize("NFC")) {
        if (NON_ASCII.test(ch) && /[\p{L}\p{N}]/u.test(ch)) {
          assert.ok(out.includes(ch), `${qid} lost ${ch}`);
        }
      }
    }
  }
});

test("the underscore substitution lost letters in the fixture records", () => {
  for (const qid of manifest["underscore"]) {
    const { diffs } = compareRecords(
      read(`${qid}.old.xml`),
      read(`${qid}.current.xml`),
    );
    const lost = diffs.filter((d) =>
      d.category === "underscore" && NON_ASCII.test(d.old)
    );
    assert.ok(lost.length > 0, qid);
    for (const d of lost) assert.ok(d.current.includes("_"), qid);
  }
});

test("editorial overrides are the ones the fixtures show", () => {
  assert.ok(overrides.length >= 20);
  const fixtureOverrides = overrides.filter((o) =>
    manifest["editorial-candidate"].includes(o.qid)
  );
  assert.ok(fixtureOverrides.length >= 4);
  for (const o of fixtureOverrides) {
    const current = parseFields(read(`${o.qid}.current.xml`)).filter((f) =>
      f.name === o.field
    ).map((f) => f.value);
    const old = parseFields(read(`${o.qid}.old.xml`)).filter((f) =>
      f.name === o.field
    ).map((f) => f.value);
    assert.ok(
      current.includes(o.current) && old.includes(o.old),
      `${o.qid} ${o.field}`,
    );
  }
});

test("2023 exports of non-CC records carry the publisher licence as dc:rights (#105)", () => {
  const rights = Object.values(manifest).flat()
    .flatMap((qid) =>
      parseFields(read(`${qid}.old.xml`)).filter((f) => f.name === "dc:rights")
    )
    .map((f) => f.value);
  assert.ok(rights.length > 0);
  assert.ok(rights.every((r) => /^https?:\/\//.test(r)));
});

test("glued Abstract headings in the current files are cleaned (#104)", () => {
  const glued = manifest["glued-abstract"].flatMap((qid) =>
    parseFields(read(`${qid}.current.xml`)).filter((f) =>
      f.name === "dc:description" && /^Abstract(?:\p{Lu}|\s)/u.test(f.value)
    )
  );
  assert.ok(glued.length >= 1, "fixtures should include a glued heading");
  for (const f of glued) {
    const { text } = cleanText(f.value, { field: "dc:description" });
    assert.ok(!/^Abstract/.test(text), text.slice(0, 40));
  }
});
