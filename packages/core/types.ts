/**
 * Shared types for the corpus processor (issue #23).
 *
 * The pipeline moves one item through these shapes:
 *   entries (SPARQL JSON) -> item URL -> SourceBundle (what the sources returned)
 *   -> RecordMetadata (one standard structure, issue #28) -> XML (exporter, issue #30)
 *
 * @module
 */

/** A problem found in one value, with the surrounding text. */
export interface TextIssue {
  /** Name of the rule that was broken, e.g. "mojibake". */
  rule: string;
  /** The text around the problem. */
  snippet: string;
}

/** A TextIssue that belongs to a field of a record, e.g. "dc:title". */
export interface FieldIssue extends TextIssue {
  field?: string;
}

/** What validateRecord() reports. */
export interface ValidationError {
  rule: string;
  field?: string;
  snippet?: string;
}

/** One line of the flags report (logs/flags.json). */
export interface Flag {
  /** Wikidata Q-id of the record. */
  qid: string;
  /** Dublin Core element, e.g. "dc:title"; "" when the flag is about the record. */
  field: string;
  rule: string;
  snippet: string;
}

/** SPARQL JSON as returned by the Wikidata Query Service. */
export interface SparqlEntries {
  head?: unknown;
  results: { bindings: SparqlBinding[] };
}

/** One row of a SPARQL result: the item, plus any other selected variables. */
export interface SparqlBinding {
  item: { type?: string; value: string };
  [variable: string]: unknown;
}

/** A work as citation.js returns it for a Wikidata item (CSL-JSON plus the extras the plugin adds). */
export interface WikidataItem {
  id: string;
  title?: string;
  DOI?: string;
  URL?: string;
  author?: { family?: string; given?: string }[];
  type?: string;
  issued?: { "date-parts"?: number[][] };
  language?: string;
  keyword?: string;
  publisher?: string;
  custom?: { hypothesis?: { id: string; label: string }[] };
  [field: string]: unknown;
}

/** The part of a Crossref work the pipeline uses. */
export interface CrossrefItem {
  license?: { URL?: string }[];
  publisher?: string;
  [field: string]: unknown;
}

/** Everything the metadata sources returned for one item. */
export interface SourceBundle {
  wikidataItem: WikidataItem;
  crossrefItem?: CrossrefItem | null;
  /** Abstract text from Crossref, PMC or PubMed, if any source had one. */
  abstract?: string | null;
}

/**
 * The standard structure every record is reduced to (issue #28), whatever the
 * source. Exporters read this and know nothing about Wikidata or Crossref.
 */
export interface RecordMetadata {
  /** Wikidata Q-id, e.g. "Q123". */
  id: string;
  /** URLs and DOIs that identify the work. Missing ones are null. */
  identifiers: (string | null | undefined)[];
  title?: string;
  /** "Family, Given" strings. */
  creators?: string[];
  /** Dublin Core type, e.g. "journal article" or "text". */
  type: string;
  /** ISO date, possibly partial: 2020, 2020-05 or 2020-05-17. */
  date?: string;
  language?: string;
  /** Licence URL when it is a Creative Commons licence, else "". */
  rights: string;
  openAccess: boolean;
  /** Hypothesis labels and Wikidata ids ("label", "wikidata.org/entity/Q1", "hypothesis:..."). */
  hypotheses: string[];
  /** "theme:..." strings; [""] when there is none. */
  themes: string[];
  keywords?: string[];
  publisher?: string | null;
  /** Abstract; "" when there is none or it may not be shared. */
  description: string;
  coverage: string;
}

/** One Dublin Core element to write. */
export interface DcElement {
  identifier: string;
  data?: string | null | (string | null | undefined)[];
}

/** Result of rendering a record. */
export interface RenderedRecord {
  xml: string;
  issues: FieldIssue[];
}
