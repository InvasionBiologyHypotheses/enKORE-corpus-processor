/**
 * Text cleaning for record fields (issue #88).
 *
 * Every field value goes through cleanText() before the XML is built. It fixes
 * what can be fixed reliably and returns a list of issues for what can't, so
 * the caller can put them in the flags report.
 *
 * Steps, in order:
 *   1. Decode HTML entities (named and numeric) to UTF-8. Runs twice to undo
 *      double encoding such as "&amp;lt;i&amp;gt;".
 *   2. Strip inline HTML, JATS and MathML tags, keeping their text. Block tags
 *      (p, br, div, jats:p, ...) become a space so words don't run together.
 *      Only known tag names are stripped, so text like "x<y and z>w" survives;
 *      any other tag-like text is flagged instead.
 *   3. Repair UTF-8 that was read as Latin-1 where that is unambiguous
 *      (the sequence contains a C1 control character).
 *   4. Normalise to Unicode NFC.
 *   5. Remove characters that XML 1.0 forbids (C0 controls except tab, LF and
 *      CR, U+FFFE, U+FFFF and unpaired surrogates).
 *   6. Collapse whitespace: line breaks (including CR) and runs of spaces
 *      become one space; a single thin or no-break space is kept.
 *
 * Nothing is replaced with "_" any more: characters outside ASCII are kept.
 *
 * @module
 */

import { decodeHTMLStrict } from "entities";
import type { TextIssue } from "../types.ts";

/** Tags that are removed and whose text is kept. */
const INLINE_TAGS = new Set([
  "a", "abbr", "b", "bdi", "bdo", "big", "cite", "code", "del", "dfn", "em",
  "font", "i", "ins", "kbd", "mark", "q", "s", "samp", "sc", "scp", "small",
  "span", "strike", "strong", "sub", "sup", "tt", "u", "var", "wbr",
  // JATS inline elements as delivered by Crossref
  "italic", "bold", "underline", "monospace", "roman", "sans-serif",
  "overline", "named-content", "styled-content", "inline-formula", "xref",
  "ext-link", "uri", "email", "fn", "label",
]);

/** Tags that are replaced by a space so neighbouring words don't run together. */
const BLOCK_TAGS = new Set([
  "p", "br", "div", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol",
  "li", "dl", "dt", "dd", "blockquote", "pre", "table", "thead", "tbody",
  "tr", "td", "th", "caption", "section",
  // JATS block elements
  "title", "sec", "abstract", "list", "list-item", "disp-quote", "boxed-text",
]);

// MathML element names (used with or without an "mml:" prefix).
const MATHML_TAGS = new Set([
  "math", "mi", "mn", "mo", "ms", "mtext", "mspace", "mrow", "mfrac",
  "msqrt", "mroot", "mstyle", "merror", "mpadded", "mphantom", "mfenced",
  "menclose", "msub", "msup", "msubsup", "munder", "mover", "munderover",
  "mmultiscripts", "mprescripts", "none", "mtable", "mtr", "mtd", "mlabeledtr",
  "semantics", "annotation", "annotation-xml",
]);

/** Matches a start, end or self-closing tag; groups are the prefix and local name, or just the name. */
const TAG_RE = /<\/?([A-Za-z][\w.-]*)(?::([A-Za-z][\w.-]*))?(?:\s[^<>]*)?\/?>/g;

// Characters XML 1.0 does not allow, plus unpaired surrogates.
// deno-lint-ignore no-control-regex
const XML_FORBIDDEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

// UTF-8 read as Windows-1252/Latin-1: a lead byte shown as Ã, Â, Å, Ä, Ð, Ñ
// or â followed by a character that is a UTF-8 continuation byte in
// Windows-1252 (0x80–0xBF). "Â " is a no-break space read the same way
// (whitespace has been collapsed by then).
const CP1252_CONTINUATION =
  "\u0080-\u00BF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030" +
  "\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014" +
  "\u02DC\u2122\u0161\u203A\u0153\u017E\u0178";
const MOJIBAKE_RE = new RegExp(
  `(?:[\u00C2\u00C3\u00C4\u00C5\u00D0\u00D1][${CP1252_CONTINUATION}]|\u00E2[\u20AC\u0080-\u00BF][${CP1252_CONTINUATION}]?|\u00C2(?= ))`,
);

const LEFTOVER_ENTITY_RE = /&(?:#[0-9]+|#[xX][0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);/;
const LEFTOVER_TAG_RE = /<\/?[A-Za-z][\w.:-]*(?:\s[^<>]*)?\/?>/;

/** Decodes HTML entities, twice to undo double encoding. Unknown entities are left as they are. */
function decodeEntities(text: string): string {
  let out = text;
  for (let i = 0; i < 2 && /&[#A-Za-z]/.test(out); i++) {
    out = decodeHTMLStrict(out);
  }
  return out;
}

/** Removes the known inline, JATS and MathML tags (keeping their text) and turns block tags into spaces. Other tags stay. */
function stripTags(text: string): string {
  // The namespace prefix varies upstream (jats:, ja:, mml:, none), so tags
  // are recognised by their local name.
  return text.replace(TAG_RE, (match: string, a: string, b?: string) => {
    const prefix = b ? a.toLowerCase() : null;
    const name = (b ?? a).toLowerCase();
    if (prefix === "mml" || MATHML_TAGS.has(name)) return "";
    if (BLOCK_TAGS.has(name)) return " ";
    if (INLINE_TAGS.has(name)) return "";
    return match;
  });
}

// UTF-8 bytes read as Latin-1 leave C1 control characters (U+0080-U+009F),
// e.g. an en dash becomes "a-circumflex U+0080 U+0093". C1 controls don't occur
// in real text, so a sequence that contains one and decodes as UTF-8 is fixed.
// The Windows-1252 form ("a-circumflex, euro sign, ...") is only flagged, as
// it can't be told apart from real text as reliably.
const LATIN1_MOJIBAKE_RE =
  /[\u00C2-\u00DF][\u0080-\u00BF]|[\u00E0-\u00EF][\u0080-\u00BF]{2}|[\u00F0-\u00F4][\u0080-\u00BF]{3}/g;
const utf8 = new TextDecoder("utf-8", { fatal: true });

/** Repairs UTF-8 that was read as Latin-1, but only where a C1 control character makes it unambiguous. */
function fixLatin1Mojibake(text: string): string {
  return text.replace(LATIN1_MOJIBAKE_RE, (m) => {
    // "A-circumflex + no-break space" is a mangled no-break space; it never
    // occurs in real text either.
    if (!/[\u0080-\u009F]/.test(m) && m !== "\u00C2\u00A0") return m;
    try {
      return utf8.decode(Uint8Array.from(m, (c) => c.charCodeAt(0)));
    } catch {
      return m;
    }
  });
}

/** The text around `index`, up to 30 characters each side, with "…" where it was cut. */
function snippetAround(text: string, index: number, length = 0): string {
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + length + 30);
  return (start > 0 ? "\u2026" : "") + text.slice(start, end) +
    (end < text.length ? "\u2026" : "");
}

/** The first match of `re` as an issue named `rule`, or null. */
function findIssue(text: string, re: RegExp, rule: string): TextIssue | null {
  const m = re.exec(text);
  return m ? { rule, snippet: snippetAround(text, m.index, m[0].length) } : null;
}

/**
 * Cleans one field value: the steps listed at the top of this module.
 *
 * @param value the raw value; null and undefined give an empty string
 * @param options.field field name, e.g. "dc:description"; abstracts also lose a leading "Abstract" heading
 * @returns the cleaned text, and the issues that could not be fixed reliably
 */
export function cleanText(
  value: unknown,
  { field }: { field?: string } = {},
): { text: string; issues: TextIssue[] } {
  if (value === null || value === undefined) return { text: "", issues: [] };
  let text = String(value);

  text = decodeEntities(text);
  text = stripTags(text);
  text = fixLatin1Mojibake(text);
  text = text.normalize("NFC");
  text = text.replace(XML_FORBIDDEN_RE, "");
  // A single thin or no-break space is kept (e.g. "p\u2009<\u20090.05");
  // line breaks, tabs and runs of spaces become one space.
  text = text.replace(/\s{2,}|[\t\n\v\f\r\u2028\u2029]/g, " ").trim();

  if (field === "dc:description") {
    // Crossref JATS abstracts often start with an "Abstract" heading.
    // Also when the heading is glued to the text ("AbstractBiological ..."), which is what
    // stripping a <title> followed by a <p> used to leave. No "i" flag: it would make \p{Lu}
    // match lower case and turn "Abstracts" into "s".
    text = text.replace(
      /^(?:[Aa]bstract|ABSTRACT|[Ss]ummary|SUMMARY)(?:\s*[.:]\s*|\s+|(?=\p{Lu}))(?=\p{Lu})/u,
      "",
    );
  }

  const issues = [
    findIssue(text, MOJIBAKE_RE, "mojibake"),
    findIssue(text, LEFTOVER_ENTITY_RE, "unknown-entity"),
    findIssue(text, LEFTOVER_TAG_RE, "unknown-markup"),
    findIssue(text, /\uFFFD/, "replacement-character"),
    findIssue(text, /[\uE000-\uF8FF]/, "private-use-character"),
    findIssue(text, /[\u0080-\u009F]/, "c1-control-character"),
  ].filter((issue): issue is TextIssue => issue !== null);

  return { text, issues };
}
