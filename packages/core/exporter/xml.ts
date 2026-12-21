/**
 * XML exporter (issue #30): RecordMetadata -> oai_dc XML.
 *
 * This module only knows the standard metadata structure (src/types.ts) and
 * the oai_dc format. It does not know where the values came from; that is the
 * job of src/processor/metadata.ts.
 *
 * Every value is cleaned (src/exporter/textclean.ts) before it is added. What
 * can't be fixed reliably is returned as `issues` for the flags report (#88).
 *
 * @module
 */

import xmlbuilder2 from "xmlbuilder2";

import type { DcElement, FieldIssue, RecordMetadata, RenderedRecord } from "../types.ts";
import { cleanText } from "./textclean.ts";

/** The xmlbuilder2 element that is being filled. */
type XMLBuilder = ReturnType<typeof xmlbuilder2.create>;

/** Creates the XML declaration and the `oai_dc:dc` root element with its namespaces. */
function createXmlRoot(): XMLBuilder {
  return xmlbuilder2
    .create({ version: "1.0", encoding: "UTF-8", standalone: true })
    .ele("oai_dc:dc", {
      "xmlns:dc": "http://purl.org/dc/elements/1.1/",
      "xmlns:oai_dc": "http://www.openarchives.org/OAI/2.0/oai_dc/",
      "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
      "xsi:schemaLocation":
        "http://www.openarchives.org/OAI/2.0/oai_dc/ http://www.openarchives.org/OAI/2.0/oai_dc.xsd",
    });
}

/**
 * Adds one element per non-empty value of `data`, cleaned. What the cleaning
 * flags is appended to `issues`.
 */
function addXMLElement(
  root: XMLBuilder,
  { identifier, data }: DcElement,
  issues: FieldIssue[],
): void {
  if (!data) return;

  const values = Array.isArray(data) ? [...data] : [data];
  for (const item of values) {
    if (!item) continue;
    const { text, issues: found } = cleanText(item, { field: identifier });
    for (const issue of found) issues.push({ field: identifier, ...issue });
    // xmlbuilder2 leaves anything that looks like an entity ("&x;") unescaped, which
    // breaks the XML (e.g. "R&D;" or "Sherwood & J.M. ... ;"). Escaping "&" first makes it
    // write every "&" as "&amp;"; it still escapes "<" and ">" itself.
    if (text) root.ele(identifier).txt(text.replace(/&/g, "&amp;")).up();
  }
}

/**
 * Builds the oai_dc record from a list of { identifier, data } elements.
 * Anything that can't be fixed reliably is returned in `issues`.
 */
export function renderRecord(elements: DcElement[]): RenderedRecord {
  const root = createXmlRoot();
  const issues: FieldIssue[] = [];
  for (const element of elements) addXMLElement(root, element, issues);
  return { xml: root.end({ prettyPrint: true }), issues };
}

/** Maps the standard metadata to Dublin Core elements, in the order they are written. */
export function toDublinCore(meta: RecordMetadata): DcElement[] {
  return [
    { identifier: "dc:identifier", data: meta.identifiers },
    { identifier: "dc:title", data: meta.title },
    { identifier: "dc:creator", data: meta.creators },
    { identifier: "dc:type", data: meta.type },
    { identifier: "dc:date", data: meta.date },
    { identifier: "dc:language", data: meta.language },
    { identifier: "dc:rights", data: meta.rights },
    { identifier: "dc:subject", data: meta.hypotheses },
    { identifier: "dc:subject", data: meta.themes },
    { identifier: "dc:subject", data: meta.keywords },
    { identifier: "dc:publisher", data: meta.publisher },
    { identifier: "dc:description", data: meta.description },
    { identifier: "dc:coverage", data: meta.coverage },
  ];
}

/** RecordMetadata -> oai_dc XML. */
export function exportXml(meta: RecordMetadata): RenderedRecord {
  return renderRecord(toDublinCore(meta));
}
