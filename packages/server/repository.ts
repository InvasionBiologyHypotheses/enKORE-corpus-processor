/**
 * The snapshot as an OAI-PMH repository: headers come from SQLite, record XML from the files.
 *
 * @module
 */

import type { Cursor, ListQuery, OaiRecord, OaiRepository } from "@enkore/oai";
import { recordFilename } from "@enkore/core";
import type { Snapshot, SnapshotRow } from "@enkore/store";

const PREFIX = "wikidata-";

/** The OAI identifier of a Q-id, the same as the file name without `.xml`: `wikidata-Q1`. */
export const identifierOf = (qid: string): string => `${PREFIX}${qid}`;

/** The Q-id of an OAI identifier, or undefined when it is not one of ours. */
export const qidOf = (identifier: string): string | undefined => identifier.match(/^wikidata-(Q\d+)$/)?.[1];

/** Serves the records of a {@linkcode Snapshot}, with their XML read from `dir`. */
export class SnapshotRepository implements OaiRepository {
  constructor(private snapshot: Snapshot, private dir: string) {}

  private toRecord(row: SnapshotRow): OaiRecord {
    const deleted = row.state === "deleted";
    return {
      identifier: identifierOf(row.qid),
      datestamp: row.changedAt.length > 20 ? `${row.changedAt.slice(0, 19)}Z` : row.changedAt,
      deleted,
      xml: deleted ? undefined : () => Deno.readTextFile(`${this.dir}${recordFilename(row.qid)}`),
    };
  }

  earliestDatestamp(): Promise<string | undefined> {
    return Promise.resolve(this.snapshot.earliest());
  }

  get(identifier: string): Promise<OaiRecord | undefined> {
    const qid = qidOf(identifier);
    const row = qid ? this.snapshot.get(qid) : undefined;
    return Promise.resolve(row ? this.toRecord(row) : undefined);
  }

  list(query: ListQuery): Promise<OaiRecord[]> {
    const after = query.after && cursorQid(query.after);
    return Promise.resolve(
      this.snapshot.page({ from: query.from, until: query.until, after, limit: query.limit }).map((r) => this.toRecord(r)),
    );
  }
}

function cursorQid(c: Cursor): { datestamp: string; qid: string } | undefined {
  const qid = qidOf(c.identifier);
  return qid ? { datestamp: c.datestamp, qid } : undefined;
}
