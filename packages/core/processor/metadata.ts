/**
 * Metadata processor (issue #28): what the sources returned -> RecordMetadata.
 *
 * This is the only place that knows the shape of the Wikidata (citation.js) and
 * Crossref data. Exporters read the standard RecordMetadata it returns.
 *
 * Behaviour is the same as the old lib/xmlexporter.js; quirks that were kept on
 * purpose are marked "kept".
 *
 * @module
 */

import type { RecordMetadata, SourceBundle, WikidataItem } from "../types.ts";

/** Maps a CSL publication type to a Dublin Core type; other types become "text". */
const PUBLICATION_TYPES: Record<string, string> = {
  "article-journal": "journal article",
};

// Theme keywords in the Wikidata "keyword" field, and the Wikidata item of each theme.
const THEMES: { keyword: string; qid: string }[] = [
  { keyword: "invasion success", qid: "Q109467185" },
  { keyword: "invasion impact", qid: "Q112148709" },
  // kept: "invasion pathway" has always been written with the "invasion management"
  // item (Q113019190), because the old code tested for "pathways" (with an s) and
  // fell through to the management branch. The pathway theme item is Q111525751.
  // Fixing it changes the corpus, so it belongs in its own change.
  { keyword: "invasion pathway", qid: "Q113019190" },
  { keyword: "invasion management", qid: "Q113019190" },
];

/** "Family, Given" for each author. */
function creatorsOf(item: WikidataItem): string[] | undefined {
  return item.author?.map((author) =>
    `${author.family ?? ""}${author.family && author.given ? ", " : ""}${author.given ?? ""}`
  );
}

/** "2020-05-17" (or "2020-05", "2020") from CSL date parts. */
function dateOf(item: WikidataItem): string | undefined {
  return item.issued?.["date-parts"]?.[0]
    ?.map((x) => (x < 10 ? `0${x}` : `${x}`))
    .join("-");
}

/** Hypothesis labels and ids, as four strings per hypothesis (the last hypothesis comes first). */
function hypothesesOf(item: WikidataItem): string[] {
  return (item.custom?.hypothesis ?? []).reduce<string[]>(
    (acc, curr) => [
      `${curr.label}`,
      `wikidata.org/entity/${curr.id}`,
      `hypothesis:${curr.label}`,
      `hypothesis:wikidata.org/entity/${curr.id}`,
      ...acc,
    ],
    [],
  );
}

/** For each theme named in the keywords: "theme:<keyword>" then "theme:wikidata.org/entity/<Q-id>". */
function themesOf(item: WikidataItem): string[] {
  const keywords = String(item.keyword ?? "");
  const themes = THEMES.filter(({ keyword }) => keywords.includes(keyword))
    .flatMap(({ keyword, qid }) => [`theme:${keyword}`, `theme:wikidata.org/entity/${qid}`]);
  return themes.length ? themes : [""];
}

/**
 * Collects the metadata of one item from the sources into the standard structure.
 *
 * @param bundle what the sources returned for the item
 */
export function buildMetadata(
  { wikidataItem, crossrefItem, abstract }: SourceBundle,
): RecordMetadata {
  const url = crossrefItem?.license?.[0]?.URL;
  const licenseUrl = typeof url === "string" && /^https?:\/\//.test(url.trim()) ? url.trim() : "";
  const openAccess = licenseUrl.includes("creativecommons");

  // The abstract is only given for openly licensed works.
  // kept: a text that merely contains "null" (e.g. "nullify") is dropped as well.
  const description = openAccess && !String(abstract).includes("null") ? String(abstract) : "";

  return {
    id: wikidataItem.id,
    identifiers: [
      // The DOI always comes first (null when the item has none, so Scholia leads then).
      wikidataItem.DOI ? `doi:${wikidataItem.DOI}` : null,
      `https://scholia.toolforge.org/work/${wikidataItem.id}`,
      `http://www.wikidata.org/entity/${wikidataItem.id}`,
      wikidataItem.URL,
    ],
    title: wikidataItem.title,
    creators: creatorsOf(wikidataItem),
    type: PUBLICATION_TYPES[wikidataItem.type ?? ""] ?? "text",
    date: dateOf(wikidataItem),
    language: wikidataItem.language,
    // Every licence URL Crossref gives is stated (publisher TDM licences too, issue #105);
    // only Creative Commons licences also allow the abstract (above).
    rights: licenseUrl,
    openAccess,
    hypotheses: hypothesesOf(wikidataItem),
    themes: themesOf(wikidataItem),
    keywords: wikidataItem.keyword?.split(","),
    publisher: wikidataItem.publisher || crossrefItem?.publisher || null,
    description,
    coverage: "", // to be filled from the geographic scope (Q112116514) later
  };
}
