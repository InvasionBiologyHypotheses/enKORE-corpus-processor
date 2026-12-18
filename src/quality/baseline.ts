/**
 * Golden-corpus baseline: compares the exports from before the ASCII filter
 * (commit 913fbdc, Feb 2023) with the current corpus, field by field.
 *
 * The old exports are the closest thing to ground truth we have: they kept
 * the text as Wikidata and Crossref delivered it. The current corpus was
 * written by an exporter that replaced non-ASCII characters with "_", and
 * then partly fixed by hand. Hand fixes are not ground truth, and some are
 * editorial (e.g. Chinese titles replaced by English ones), so they are
 * listed as overrides instead of being treated as errors.
 *
 * This module only classifies; scripts/baseline-report.ts reads the files
 * and writes the report.
 *
 * @module
 */

import { cleanText } from "../exporter/textclean.ts";

/** One element of a record, with the text unescaped. */
export interface Field {
  name: string;
  value: string;
}

/** Why a current value differs from the old export. */
export type Category =
  /** Identical text. */
  | "same"
  /** Same text, but the cleaner would still change it (markup, entities, spacing). */
  | "same-needs-cleaning"
  /** Non-ASCII characters were replaced by "_" (data lost). */
  | "underscore"
  /** Non-ASCII characters were dropped (data lost). */
  | "dropped"
  /** The current text is what the cleaner makes of the old one: a hand fix that restored the text, or a markup/whitespace change. */
  | "restored-or-cleaned"
  /** An old non-Latin value was replaced by plain ASCII text: probably an editorial fix. */
  | "editorial-candidate"
  /** Anything else: upstream edits in Wikidata, hand edits, other pipeline changes. */
  | "other";

export interface FieldDiff {
  field: string;
  category: Category;
  old: string;
  current: string;
}

export const unescapeXml = (s: string): string =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Reads the dc: elements of an oai_dc record, in document order. */
export function parseFields(xml: string): Field[] {
  return [...xml.matchAll(/<(dc:\w+)>([\s\S]*?)<\/\1>/g)].map((m) => ({
    name: m[1],
    value: unescapeXml(m[2]),
  }));
}

const NON_ASCII = /[\u0080-\u{10FFFF}]/gu;
const HAN_ETC =
  /[\p{Script=Han}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Greek}\p{Script=Hebrew}\p{Script=Thai}]/u;

/** Classifies one pair of values for the same field. */
export function classify(
  field: string,
  old: string,
  current: string,
): Category {
  const clean = (s: string) => cleanText(s, { field }).text;
  if (old === current) {
    return clean(old) === old ? "same" : "same-needs-cleaning";
  }
  // The old filter worked on UTF-16 units of the JSON text, so try both ways of counting.
  if (current === old.replace(NON_ASCII, "_")) return "underscore";
  if (current === [...old].map((c) => c > "\u007f" ? "_" : c).join("")) {
    return "underscore";
  }
  if (current === old.replace(NON_ASCII, "")) return "dropped";
  const expected = clean(old);
  if (current === expected) return "restored-or-cleaned";
  // The same comparisons after cleaning, to see through markup changes.
  if (current === expected.replace(NON_ASCII, "_")) return "underscore";
  if (current === expected.replace(NON_ASCII, "")) return "dropped";
  // Substitution plus a small unrelated edit (trailing dot, spacing): compare with the substituted characters masked.
  const mask = (s: string) =>
    s.replace(NON_ASCII, "_").replace(/[\s.]+$/g, "").replace(/\s+/g, " ");
  if (
    /[\u0080-\u{10FFFF}]/u.test(old) && current.includes("_") &&
    mask(expected) === mask(current)
  ) {
    return "underscore";
  }
  if (HAN_ETC.test(old) && !/[\u0080-\u{10FFFF}]/u.test(current)) {
    return "editorial-candidate";
  }
  return "other";
}

/** Per-field differences between two versions of a record. */
export interface RecordComparison {
  diffs: FieldDiff[];
  /** Fields whose number of values differs, with both counts. */
  countChanges: { field: string; old: number; current: number }[];
}

/** Compares two records. Values of a field are paired in order when the counts match. */
export function compareRecords(
  oldXml: string,
  currentXml: string,
): RecordComparison {
  const group = (fields: Field[]) => {
    const map = new Map<string, string[]>();
    for (const f of fields) {
      map.set(f.name, [...(map.get(f.name) ?? []), f.value]);
    }
    return map;
  };
  const a = group(parseFields(oldXml));
  const b = group(parseFields(currentXml));
  const diffs: FieldDiff[] = [];
  const countChanges: RecordComparison["countChanges"] = [];
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const o = a.get(name) ?? [];
    const c = b.get(name) ?? [];
    if (o.length !== c.length) {
      countChanges.push({ field: name, old: o.length, current: c.length });
      continue;
    }
    o.forEach((value, i) => {
      diffs.push({
        field: name,
        category: classify(name, value, c[i]),
        old: value,
        current: c[i],
      });
    });
  }
  return { diffs, countChanges };
}
