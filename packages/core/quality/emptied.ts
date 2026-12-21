/**
 * Why a record that had content in the 2023 baseline is a zero-byte tombstone now (#103).
 *
 * A record is blanked ("pruned") when its Q-id is not in the entry list of a run that pulled the
 * list. The entry query selects items that are in WikiProject Invasion Biology (P6104), have a DOI
 * (P356) and a topic (P921) that is an invasion-biology topic or a Creative Commons licence.
 * An item that stops matching, because someone edited it on Wikidata, therefore ends as a
 * tombstone. That is what the pipeline is meant to do, but nothing recorded why. This module
 * names the reason from facts about the item, so the 503 records can be told apart from a real
 * pipeline fault; scripts/emptied-report.ts gathers the facts.
 *
 * @module
 */

/** What Wikidata says about an item now. */
export interface ItemFacts {
  /** Has P6104 = Q56241615 (WikiProject Invasion Biology). */
  inProject: boolean;
  /** Number of DOI (P356) statements. */
  dois: number;
  /** Has any topic (P921) statement. */
  hasTopic: boolean;
  /** Is returned by the entry query now. */
  inQuery: boolean;
}

export type EmptiedReason =
  /** The item matches the query again: the next real run writes the record back. */
  | "matches-again"
  /** The item was taken out of the WikiProject. A tombstone is right. */
  | "left-project"
  /** Still in the project, but the DOI was removed. A tombstone is right (no DOI, no record). */
  | "lost-doi"
  /** Still in the project, but the topic statement was removed. Worth a look on Wikidata. */
  | "lost-topic"
  /** In the project with DOI and topic, but no topic or licence the query accepts. */
  | "topic-not-accepted";

/** The reason a record with content in 2023 is blank now. */
export function classifyEmptied(f: ItemFacts): EmptiedReason {
  if (f.inQuery) return "matches-again";
  if (!f.inProject) return "left-project";
  if (f.dois === 0) return "lost-doi";
  if (!f.hasTopic) return "lost-topic";
  return "topic-not-accepted";
}

/** Reasons for which a tombstone is the expected outcome. */
export const EXPECTED_TOMBSTONE: ReadonlySet<EmptiedReason> = new Set([
  "left-project",
  "lost-doi",
]);
