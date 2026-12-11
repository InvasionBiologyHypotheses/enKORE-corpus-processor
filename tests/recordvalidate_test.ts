import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportXml, renderRecord } from "../src/exporter/xml.ts";
import { buildMetadata } from "../src/processor/metadata.ts";
import { validateCorpus, validateRecord } from "../src/quality/validate.ts";

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<oai_dc:dc xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:oai_dc="http://www.openarchives.org/OAI/2.0/oai_dc/">';
const record = (body: string) => `${HEAD}${body}</oai_dc:dc>`;
const GOOD = "<dc:title>T</dc:title><dc:identifier>http://x</dc:identifier><dc:creator>A</dc:creator>";
const rulesOf = (xml: string) => validateRecord(xml).errors.map((e) => e.rule);

test("a complete record passes", () => {
  assert.deepEqual(validateRecord(record(GOOD)), { wellFormed: true, errors: [] });
  assert.deepEqual(rulesOf(record(GOOD + '<dc:title xml:lang="de">Titel</dc:title>')), []);
});

test("undefined entities and forbidden characters are not well formed", () => {
  const r = validateRecord(record(GOOD + "<dc:description>Vigil&acirc;ncia</dc:description>"));
  assert.equal(r.wellFormed, false);
  assert.match(r.errors[0]!.snippet!, /&acirc;/);
  assert.equal(validateRecord(record(GOOD + "<dc:description>a\u0001b</dc:description>")).wellFormed, false);
  assert.equal(validateRecord(record(GOOD + "<dc:description>a & b</dc:description>")).wellFormed, false);
  assert.equal(validateRecord(record(GOOD + "<dc:description>a")).wellFormed, false);
});

test("numeric character references are fine", () => {
  assert.deepEqual(rulesOf(record(GOOD + "<dc:description>a&#x0D;b &#233;</dc:description>")), []);
});

test("schema: root, element names, namespaces, attributes and content", () => {
  assert.deepEqual(rulesOf("<dc>x</dc>"), ["schema"]);
  assert.deepEqual(rulesOf(record(GOOD + "<dc:foo>x</dc:foo>")), ["schema"]);
  assert.deepEqual(rulesOf(record(GOOD + '<dc:title lang="en">x</dc:title>')), ["schema"]);
  assert.deepEqual(rulesOf(record(GOOD + "<dc:title>x <i>y</i></dc:title>")), ["schema"]);
  assert.deepEqual(rulesOf(record(GOOD + "<other>x</other>")), ["schema"]);
  assert.deepEqual(
    rulesOf(`<oai_dc:dc xmlns:oai_dc="urn:wrong" xmlns:dc="http://purl.org/dc/elements/1.1/">${GOOD}</oai_dc:dc>`),
    ["schema"],
  );
});

test("required fields: title, identifier, and creator or date", () => {
  assert.deepEqual(rulesOf(record("<dc:identifier>i</dc:identifier><dc:date>2020</dc:date>")), ["missing-field"]);
  assert.deepEqual(rulesOf(record("<dc:title>t</dc:title><dc:date>2020</dc:date>")), ["missing-field"]);
  assert.deepEqual(rulesOf(record("<dc:title>t</dc:title><dc:identifier>i</dc:identifier>")), ["missing-field"]);
  assert.deepEqual(rulesOf(record("<dc:title> </dc:title><dc:identifier>i</dc:identifier><dc:date>1</dc:date>")), ["missing-field"]);
});

test("validateCorpus skips zero-byte deletion markers", async () => {
  const dir = mkdtempSync(join(tmpdir(), "corpus-"));
  writeFileSync(join(dir, "wikidata-Q1.xml"), record(GOOD));
  writeFileSync(join(dir, "wikidata-Q2.xml"), "");
  writeFileSync(join(dir, "wikidata-Q3.xml"), record("<dc:title>&bogus;</dc:title>"));
  writeFileSync(join(dir, "notes.txt"), "ignored");
  const s = await validateCorpus(dir);
  assert.equal(s.valid, 1);
  assert.equal(s.deleted, 1);
  assert.equal(s.invalid, 1);
  assert.deepEqual(s.results.map((r) => r.file), ["wikidata-Q3.xml"]);
});

test("renderRecord cleans values and drops ones that clean to nothing", () => {
  const { xml, issues } = renderRecord([
    { identifier: "dc:identifier", data: ["http://www.wikidata.org/entity/Q1", null] },
    { identifier: "dc:title", data: "Spread of <i>Aedes&nbsp;albopictus</i>\u0007" },
    { identifier: "dc:creator", data: ["Doe, Jane", "<i></i>"] },
    { identifier: "dc:description", data: "50â€“100%" },
  ]);
  assert.match(xml, /<dc:title>Spread of Aedes\u00A0albopictus<\/dc:title>/);
  assert.equal((xml.match(/<dc:creator>/g) ?? []).length, 1);
  assert.deepEqual(validateRecord(xml), { wellFormed: true, errors: [] });
  assert.deepEqual(issues.map((i) => [i.field, i.rule]), [["dc:description", "mojibake"]]);
});

test("ampersands are always escaped, even when they look like an entity", () => {
  const { xml } = renderRecord([
    { identifier: "dc:title", data: "R&D; costs" },
    { identifier: "dc:identifier", data: "http://x?a=1&b=2" },
    { identifier: "dc:description", data: "Sherwood & J.M.Huisman sp. nov.; &bogus; kept" },
    { identifier: "dc:date", data: "2020" },
  ]);
  assert.deepEqual(validateRecord(xml), { wellFormed: true, errors: [] });
  assert.match(xml, /<dc:title>R&amp;D; costs<\/dc:title>/);
  assert.match(xml, /a=1&amp;b=2/);
  assert.match(xml, /&amp;bogus; kept/);
});

test("buildMetadata and exportXml end to end: no escaped tags, no _ substitution", () => {
  const { xml, issues } = exportXml(buildMetadata({
    wikidataItem: {
      id: "Q123",
      title: "Invasion of <i>Dreissena</i> into Łódź lakes – 陆苗 et al.",
      author: [{ family: "Hӧӧk", given: "Tomas O." }, { family: "乔希成" }],
      issued: { "date-parts": [[2021, 3, 5]] },
      type: "article-journal",
      DOI: "10.1/abc",
      language: "en",
    },
    crossrefItem: { license: [{ URL: "http://creativecommons.org/licenses/by/4.0/" }] },
    abstract: "<jats:p>Effects (p &lt; 0.05) on &amp;lt;i&amp;gt;fish&amp;lt;/i&amp;gt;.</jats:p>",
  }));
  assert.deepEqual(validateRecord(xml), { wellFormed: true, errors: [] });
  assert.deepEqual(issues, []);
  assert.match(xml, /<dc:title>Invasion of Dreissena into Łódź lakes – 陆苗 et al\.<\/dc:title>/);
  assert.match(xml, /<dc:creator>Hӧӧk, Tomas O\.<\/dc:creator>/);
  assert.match(xml, /<dc:creator>乔希成<\/dc:creator>/);
  assert.match(xml, /<dc:description>Effects \(p &lt; 0\.05\) on fish\.<\/dc:description>/);
  assert.match(xml, /<dc:date>2021-03-05<\/dc:date>/);
  assert.doesNotMatch(xml.replace(/<[^>]+>/g, ""), /_|&lt;\/?i&gt;/);
});
