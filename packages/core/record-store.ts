/**
 * Record store contract (issue #27): where the pipeline puts finished records.
 *
 * One XML per Wikidata item, named wikidata-<Q-id>.xml. A zero-byte record is a
 * deleted-record tombstone for the OAI-PMH server. The implementations live in
 * @enkore/store (files now, SQLite next).
 *
 * @module
 */

/** Where records go. The pipeline only uses this interface. */
export interface RecordStore {
  /** Writes (or replaces) the record of an item. */
  save(qid: string, xml: string): Promise<void>;
  /** Blanks every record whose Q-id is not in `keep`. */
  prune(keep: Set<string>): Promise<PruneResult>;
  /** Counts the records that have content and the deleted-record markers. */
  count(): Promise<CountResult>;
}

/** What {@linkcode RecordStore.prune} did. */
export interface PruneResult {
  /** Records found. */
  total: number;
  /** Files blanked now. */
  emptied: string[];
  /** Files that were blank already. */
  alreadyEmpty: number;
  /** Files that stay because their item is in the entries. */
  kept: number;
}

/** What {@linkcode RecordStore.count} found. */
export interface CountResult {
  total: number;
  /** Records with content. */
  content: number;
  /** Deleted-record markers. */
  empty: number;
  /** File names of the deleted-record markers. */
  emptyFiles: string[];
}

/** File name of an item's record: `wikidata-<Q-id>.xml`. */
export const recordFilename = (qid: string): string => `wikidata-${qid}.xml`;
