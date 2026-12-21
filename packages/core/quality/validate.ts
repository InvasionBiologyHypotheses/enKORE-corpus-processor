/**
 * Record validation (issue #88).
 *
 * validateRecord() checks one generated oai_dc record before it is written:
 *   - well-formed XML, including that every entity reference is one XML
 *     defines and that no character XML 1.0 forbids is present;
 *   - the oai_dc schema (oai_dc.xsd + simpledc20021212.xsd): root element
 *     oai_dc:dc in the right namespace, children only the 15 Dublin Core
 *     elements, each text-only with at most an xml:lang attribute;
 *   - required fields: a title, an identifier, and at least one creator or
 *     date.
 * The full XSD check with xmllint runs in CI against schemas/ (see
 * scripts/xsd-validate.sh); this module is the in-pipeline equivalent so a
 * run needs no native tools.
 *
 * validateCorpus() runs validateRecord() over a directory of records.
 * Zero-byte files are deletion markers for the OAI-PMH server and are skipped.
 *
 * @module
 */

import { XMLParser, XMLValidator } from "fast-xml-parser";
import { listFiles } from "../util/files.ts";
import type { ValidationError } from "../types.ts";

/** Namespace of the `oai_dc:dc` root element. */
export const OAI_DC_NS = "http://www.openarchives.org/OAI/2.0/oai_dc/";
/** Namespace of the Dublin Core elements. */
export const DC_NS = "http://purl.org/dc/elements/1.1/";

/** The 15 elements of simple Dublin Core, by local name. */
export const DC_ELEMENTS: Set<string> = new Set([
  "title", "creator", "subject", "description", "publisher", "contributor",
  "date", "type", "format", "identifier", "source", "language", "relation",
  "coverage", "rights",
]);

/** Characters XML 1.0 forbids. */
// deno-lint-ignore no-control-regex
const FORBIDDEN_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/;
/** An entity reference, with or without its closing semicolon. */
const ENTITY_RE = /&([^;\s<&]*);?/g;
/** The entities XML defines itself. */
const XML_ENTITIES = new Set(["amp", "lt", "gt", "quot", "apos"]);

/** The first entity reference that XML does not define (or that has no semicolon), or null. */
function checkEntities(xml: string): string | null {
  for (const m of xml.matchAll(ENTITY_RE)) {
    const [whole, name] = m;
    const ok = whole.endsWith(";") &&
      (XML_ENTITIES.has(name) || /^#[0-9]+$/.test(name) ||
        /^#x[0-9A-Fa-f]+$/.test(name));
    if (!ok) return whole;
  }
  return null;
}

/** Parses a record into ordered nodes, keeping attributes and leaving entities as they are. */
const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  processEntities: false,
  parseTagValue: false,
  trimValues: false,
});

/** A node of the parsed XML (fast-xml-parser's ordered output). */
// deno-lint-ignore no-explicit-any
type XmlNode = Record<string, any>;

/** The namespace declarations of an element, by prefix ("" for the default namespace). */
function namespacesOf(node: XmlNode): Record<string, string> {
  const attrs: Record<string, string> = node[":@"] ?? {};
  const ns: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "xmlns") ns[""] = v;
    else if (k.startsWith("xmlns:")) ns[k.slice(6)] = v;
  }
  return ns;
}

/** The tag name of a node, which is its only key besides the attributes. */
function elementName(node: XmlNode): string {
  return Object.keys(node).find((k) => k !== ":@") ?? "";
}

/**
 * Validates one record: well-formedness, the oai_dc schema and the required fields.
 *
 * @param xml the record
 * @returns whether it is well-formed, and every error found (`invalid-xml`, `schema` or `missing-field`)
 */
export function validateRecord(
  xml: string,
): { wellFormed: boolean; errors: ValidationError[] } {
  const errors: ValidationError[] = [];

  const badChar = FORBIDDEN_CHAR_RE.exec(xml);
  if (badChar) {
    errors.push({
      rule: "invalid-xml",
      snippet: `forbidden character U+${
        badChar[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")
      }`,
    });
  }
  const badEntity = checkEntities(xml);
  if (badEntity) {
    errors.push({ rule: "invalid-xml", snippet: `undefined entity ${badEntity}` });
  }
  const wf = XMLValidator.validate(xml);
  if (wf !== true) {
    errors.push({
      rule: "invalid-xml",
      snippet: `${wf.err.msg} (line ${wf.err.line})`,
    });
  }
  if (errors.length) return { wellFormed: false, errors };

  const doc: XmlNode[] = parser.parse(xml);
  const roots = doc.filter((n) => !elementName(n).startsWith("?"));
  if (roots.length !== 1 || elementName(roots[0]).split(":").pop() !== "dc") {
    errors.push({ rule: "schema", snippet: "root element is not oai_dc:dc" });
    return { wellFormed: true, errors };
  }
  const root = roots[0];
  const rootName = elementName(root);
  const rootNs = namespacesOf(root);
  const rootPrefix = rootName.includes(":") ? rootName.split(":")[0] : "";
  if (rootNs[rootPrefix] !== OAI_DC_NS) {
    errors.push({ rule: "schema", snippet: `root element ${rootName} is not in the oai_dc namespace` });
    return { wellFormed: true, errors };
  }

  const counts: Record<string, number> = {};
  for (const child of root[rootName]) {
    const name = elementName(child);
    if (name === "#text") {
      if (child["#text"].trim()) {
        errors.push({ rule: "schema", snippet: "text directly inside oai_dc:dc" });
      }
      continue;
    }
    if (name.startsWith("?") || name === "#comment") continue;
    const [prefix, local] = name.includes(":") ? name.split(":") : ["", name];
    const ns = { ...rootNs, ...namespacesOf(child) };
    if (ns[prefix] !== DC_NS || !DC_ELEMENTS.has(local)) {
      errors.push({ rule: "schema", field: name, snippet: `unexpected element ${name}` });
      continue;
    }
    const attrs = Object.keys(child[":@"] ?? {}).filter((a) => !a.startsWith("xmlns"));
    const badAttr = attrs.find((a) => a !== "xml:lang");
    if (badAttr) {
      errors.push({ rule: "schema", field: name, snippet: `unexpected attribute ${badAttr}` });
    }
    const content: XmlNode[] = child[name];
    if (content.some((c) => elementName(c) !== "#text")) {
      errors.push({ rule: "schema", field: name, snippet: `${name} contains child elements` });
    }
    const text = content.map((c) => c["#text"] ?? "").join("").trim();
    if (text) counts[local] = (counts[local] ?? 0) + 1;
  }

  if (!counts.title) errors.push({ rule: "missing-field", field: "dc:title" });
  if (!counts.identifier) {
    errors.push({ rule: "missing-field", field: "dc:identifier" });
  }
  if (!counts.creator && !counts.date) {
    errors.push({ rule: "missing-field", field: "dc:creator or dc:date" });
  }

  return { wellFormed: true, errors };
}

/** Errors that mean the record must not be written (BASE can't harvest it). */
export function isBlocking(error: ValidationError): boolean {
  return error.rule === "invalid-xml" || error.rule === "schema";
}

/** Result of {@linkcode validateCorpus}. */
export interface CorpusValidation {
  /** Records without blocking errors. */
  valid: number;
  /** Records with blocking errors. */
  invalid: number;
  /** Zero-byte deletion markers. */
  deleted: number;
  /** The errors of each file that has any, blocking or not. */
  results: { file: string; errors: ValidationError[] }[];
}

/**
 * Validate every record in a directory. Zero-byte files are deletion markers
 * and are counted separately, not validated.
 */
export async function validateCorpus(dir: string): Promise<CorpusValidation> {
  const summary: CorpusValidation = { valid: 0, invalid: 0, deleted: 0, results: [] };
  const files = (await listFiles(dir)).filter((f) => f.endsWith(".xml"));
  for (const file of files) {
    const path = `${dir.replace(/\/$/, "")}/${file}`;
    if ((await Deno.stat(path)).size === 0) {
      summary.deleted++;
      continue;
    }
    const { errors } = validateRecord(await Deno.readTextFile(path));
    if (errors.some(isBlocking)) summary.invalid++;
    else summary.valid++;
    if (errors.length) summary.results.push({ file, errors });
  }
  return summary;
}
