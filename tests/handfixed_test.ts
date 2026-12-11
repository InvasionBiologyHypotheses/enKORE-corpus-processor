// Regression tests built from the records fixed by hand in 07d5232 and
// 4bd9a3e. tests/fixtures/handfixed/ holds, for each record:
//   <Q>.original.xml  – the last export before the ASCII filter was added
//                       (Feb 2023), i.e. close to the upstream text
//   <Q>.handfixed.xml – the file as fixed by hand
// The hand fixes are not taken as ground truth: some are editorial (English
// translations of Chinese titles, a different language code), and some
// differ from the source (e.g. "0.6 %" became "0.6%"). The tests check the
// cleaner against the original text instead, and compare with the hand fix
// only where the hand fix is the clean form of the same text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { renderRecord } from "../src/exporter/xml.ts";
import { validateRecord } from "../src/quality/validate.ts";

const dir = new URL("./fixtures/handfixed/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, dir), "utf8");

// Field values as they were in the file. The old exporter did not escape
// text that looked like an entity, so the raw text is close to the input.
function fields(xml: string) {
  return [...xml.matchAll(/<(dc:\w+)>([\s\S]*?)<\/\1>/g)].map((m) => ({
    identifier: m[1],
    data: m[2],
  }));
}
const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function reclean(qid: string) {
  const { xml, issues } = renderRecord(fields(read(`${qid}.original.xml`)));
  const values: Record<string, string[]> = {};
  for (const { identifier, data } of fields(xml)) {
    (values[identifier] ??= []).push(unescapeXml(data));
  }
  return { xml, issues, values };
}
function handfixed(qid: string, field: string) {
  return fields(read(`${qid}.handfixed.xml`))
    .filter((f) => f.identifier === field).map((f) => unescapeXml(f.data));
}

const originals = readdirSync(dir).filter((f) => f.endsWith(".original.xml"))
  .map((f) => f.replace(".original.xml", ""));

test("every original record cleans into a valid oai_dc record", () => {
  assert.ok(originals.length >= 10);
  for (const qid of originals) {
    const { xml, values } = reclean(qid);
    const { wellFormed, errors } = validateRecord(xml);
    assert.ok(wellFormed, qid);
    assert.deepEqual(errors.filter((e) => e.rule !== "missing-field"), [], qid);
    const all = Object.values(values).flat().join("\n");
    assert.doesNotMatch(all, /<\/?(?:jats:|ja:)?(?:p|i|em|sub|sup|h4)>/, qid);
    assert.doesNotMatch(all, /&(?!amp;|lt;|gt;)[a-z]+;/, qid);
  }
});

test("every hand-fixed record passes validation", () => {
  for (const qid of originals) {
    const { wellFormed, errors } = validateRecord(read(`${qid}.handfixed.xml`));
    assert.ok(wellFormed, qid);
    assert.deepEqual(errors.filter((e) => e.rule === "schema"), [], qid);
  }
});

test("Q52566034: entities decoded as in the hand fix (07d5232)", () => {
  const { values } = reclean("Q52566034");
  assert.deepEqual(values["dc:description"], handfixed("Q52566034", "dc:description"));
  assert.match(values["dc:description"][0], /VIgilância de VEctores—REVIVE/);
});

test("Q56527695: Latin-1 mojibake and <ja:p> repaired as in the hand fix", () => {
  const { values, issues } = reclean("Q56527695");
  assert.deepEqual(values["dc:description"], handfixed("Q56527695", "dc:description"));
  assert.match(values["dc:description"][0], /\(0–50 cm\)/);
  assert.deepEqual(issues, []);
});

test("Q56420193: mangled no-break space repaired", () => {
  const { values, issues } = reclean("Q56420193");
  assert.match(values["dc:description"][0], /\(~70\u00A0years\)/);
  assert.deepEqual(issues, []);
});

test("Q56948339: JATS tags and 'Abstract.' heading removed, source spacing kept", () => {
  const { values } = reclean("Q56948339");
  const d = values["dc:description"][0];
  assert.match(d, /^Management of agricultural landscapes/);
  // The source has "0.6 %"; the hand fix dropped the space. Keep the source.
  assert.match(d, /mean\s=\s0\.6\s%; max\s=\s7\.5\s%/);
});

test("Q101036814: Chinese title and author names kept (hand fix replaced them)", () => {
  const { values } = reclean("Q101036814");
  assert.deepEqual(values["dc:title"], ["城市郊区外来杂草生态位特点及对生物多样性影响研究"]);
  assert.ok(values["dc:creator"].some((c) => c.includes("胡天印")));
});

test("Q56157099: lost characters upstream are flagged, not guessed", () => {
  const { issues } = reclean("Q56157099");
  assert.deepEqual(
    issues.map((i) => [i.field, i.rule]),
    [["dc:title", "replacement-character"]],
  );
});
