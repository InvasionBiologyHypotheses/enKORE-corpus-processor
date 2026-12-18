// Tests for issue #88: text cleaning, record validation and flags.
// Runs under `deno test` (CI) and `node --test` (no Deno needed locally).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanText } from "../src/exporter/textclean.ts";

const rules = (value: unknown, field?: string) => cleanText(value, { field }).issues.map((i) => i.rule);
const clean = (value: unknown, field?: string) => cleanText(value, { field }).text;

test("decodes named and numeric HTML entities to UTF-8", () => {
  assert.equal(clean("Vigil&acirc;ncia de VEctores&mdash;REVIVE"), "Vigilância de VEctores—REVIVE");
  assert.equal(clean("caf&#233; &#x2013; na&iuml;ve"), "café – naïve");
  assert.equal(clean("A &amp; B"), "A & B");
});

test("undoes double-encoded entities and tags", () => {
  assert.equal(clean("Effects on &amp;lt;i&amp;gt;Aedes albopictus&amp;lt;/i&amp;gt;"), "Effects on Aedes albopictus");
});

test("strips inline tags from titles and keeps their text", () => {
  assert.equal(
    clean("Invasion of <i>Dreissena polymorpha</i> in CO<sub>2</sub>-rich lakes", "dc:title"),
    "Invasion of Dreissena polymorpha in CO2-rich lakes",
  );
  assert.equal(
    clean("emission of NO&lt;span&gt;&lt;em&gt;&lt;sub&gt;x&lt;/sub&gt;&lt;/em&gt;&lt;/span&gt; by vehicles"),
    "emission of NOx by vehicles",
  );
  assert.equal(clean("(<scp><i>Diaphorina citri</i></scp>)"), "(Diaphorina citri)");
  assert.equal(clean("<I>Pinus</I> invasions"), "Pinus invasions");
});

test("strips JATS and MathML markup; block tags become spaces", () => {
  assert.equal(
    clean("<jats:title>Abstract</jats:title><jats:p>Management of <jats:italic>Acacia</jats:italic> is costly.</jats:p>", "dc:description"),
    "Management of Acacia is costly.",
  );
  assert.equal(
    clean("first<br/>second<p>third</p>"),
    "first second third",
  );
  assert.equal(
    clean('rate <mml:math><mml:mi>r</mml:mi><mml:mo>&gt;</mml:mo><mml:mn>1</mml:mn></mml:math> observed'),
    "rate r>1 observed",
  );
});

test("leaves comparisons that look a bit like tags alone", () => {
  assert.equal(clean("significant (p &lt; 0.05) and n&gt;30"), "significant (p < 0.05) and n>30");
  assert.equal(clean("x<y and z>w"), "x<y and z>w");
});

test("flags tag-like text it does not recognise", () => {
  assert.deepEqual(rules("a <foo bar> b"), ["unknown-markup"]);
});

test("keeps non-ASCII text instead of replacing it with _", () => {
  for (const s of ["乔希成", "陆苗", "Hӧӧk, Tomas O.", "ʻŌhiʻa", "ІІ", "m³", "Ελληνικά", "Łódź", "Øresund"]) {
    const { text, issues } = cleanText(s);
    assert.equal(text, s);
    assert.deepEqual(issues, []);
  }
});

test("removes characters XML 1.0 forbids", () => {
  assert.equal(clean("bad\u0001con\u001Ftrol\u000B chars\uFFFF"), "badcontrol chars");
  assert.equal(clean("lone \uD800surrogate"), "lone surrogate");
  assert.equal(clean("emoji 🐟 kept"), "emoji 🐟 kept");
});

test("collapses line breaks (including &#x0D;) and runs of spaces", () => {
  assert.equal(clean("  years.&#x0D;\r\n  Next\u00A0\u00A0line\t\tend  "), "years. Next line end");
});

test("keeps a single thin or no-break space", () => {
  assert.equal(clean("p\u2009<\u20090.05 and 70\u00A0years"), "p\u2009<\u20090.05 and 70\u00A0years");
});

test("normalises to NFC", () => {
  assert.equal(clean("Café"), "Café");
});

test("removes a leading Abstract heading only from descriptions", () => {
  assert.equal(clean("Abstract. Management matters", "dc:description"), "Management matters");
  assert.equal(clean("Abstract Management matters", "dc:description"), "Management matters");
  assert.equal(clean("Abstract. Management matters", "dc:title"), "Abstract. Management matters");
  assert.equal(clean("Abstracts of papers", "dc:description"), "Abstracts of papers");
  // glued heading (issue #104)
  assert.equal(clean("AbstractBiological invasions are rising", "dc:description"), "Biological invasions are rising");
  assert.equal(clean("AbstractBACKGROUNDThe earwig", "dc:description"), "BACKGROUNDThe earwig");
  assert.equal(clean("Abstract\nManagement matters", "dc:description"), "Management matters");
  assert.equal(clean("Abstractly speaking", "dc:description"), "Abstractly speaking");
  assert.equal(clean("AbstractBiological", "dc:title"), "AbstractBiological");
});

test("flags mojibake but does not guess a fix", () => {
  // From the records fixed by hand in 4bd9a3e (before the exporter turned them into "_").
  assert.deepEqual(rules("50â€“100%"), ["mojibake"]);
  assert.deepEqual(rules("todayâ€™s"), ["mojibake"]);
  assert.equal(clean("(~70Â\u00A0years)"), "(~70\u00A0years)");
  assert.deepEqual(rules("cafÃ©"), ["mojibake"]);
  assert.equal(clean("50â€“100%"), "50â€“100%");
});

test("does not flag ordinary accented text as mojibake", () => {
  for (const s of ["Ångström", "Ã gua", "São Paulo", "Ñandú", "â"]) {
    assert.deepEqual(rules(s), [], s);
  }
});

test("flags entities that are not defined", () => {
  const { text, issues } = cleanText("broken &notanentity; here");
  assert.equal(text, "broken &notanentity; here");
  assert.equal(issues[0].rule, "unknown-entity");
  assert.match(issues[0].snippet, /&notanentity;/);
});

test("flags replacement and private-use characters", () => {
  assert.deepEqual(rules("lost \uFFFD char"), ["replacement-character"]);
  assert.deepEqual(rules("odd \uE000 char"), ["private-use-character"]);
});

test("handles empty and missing values", () => {
  assert.equal(clean(null), "");
  assert.equal(clean(undefined), "");
  assert.equal(clean("   "), "");
  assert.equal(clean(2021), "2021");
});
