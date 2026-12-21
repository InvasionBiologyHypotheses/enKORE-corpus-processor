/**
 * Snapshot store: remembers which records exist, in SQLite (`node:sqlite`).
 *
 * The snapshot is what makes deletions exact. A run compares the items it was given (the
 * current entries) with the records the snapshot holds as live. Only records that left the
 * entries since the last run become tombstones, and each of them only once, so a tombstone
 * keeps the datestamp of the day it appeared. See {@linkcode diffSnapshot}.
 *
 * @module
 */

import { DatabaseSync } from "node:sqlite";

/** State of a record in the snapshot. */
export type RecordState = "live" | "deleted";

/** One row of the snapshot. */
export interface SnapshotRow {
  qid: string;
  state: RecordState;
  /** SHA-256 of the record's XML; empty for a deleted record. */
  hash: string;
  /** ISO time the record last changed state or content: its datestamp. */
  changedAt: string;
}

/** What changed between the snapshot and a new list of items. */
export interface SnapshotDiff {
  /** Items not in the snapshot yet. */
  added: string[];
  /** Live in the snapshot and still in the items. */
  kept: string[];
  /** Live in the snapshot, gone from the items: these become tombstones now. */
  deleted: string[];
  /** Deleted in the snapshot, back in the items. */
  revived: string[];
  /** Deleted in the snapshot and still gone. */
  stillDeleted: string[];
}

/**
 * Compares the snapshot with the current items. Pure, so the rule is easy to test.
 *
 * @param previous state of every record the snapshot knows
 * @param current Q-ids of the items now in the entries
 */
export function diffSnapshot(previous: ReadonlyMap<string, RecordState>, current: ReadonlySet<string>): SnapshotDiff {
  const diff: SnapshotDiff = { added: [], kept: [], deleted: [], revived: [], stillDeleted: [] };
  for (const qid of current) {
    const state = previous.get(qid);
    if (state === undefined) diff.added.push(qid);
    else if (state === "live") diff.kept.push(qid);
    else diff.revived.push(qid);
  }
  for (const [qid, state] of previous) {
    if (current.has(qid)) continue;
    if (state === "live") diff.deleted.push(qid);
    else diff.stillDeleted.push(qid);
  }
  for (const list of Object.values(diff)) list.sort();
  return diff;
}

/** SHA-256 of a text, as hex. */
export async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The snapshot database. Use ":memory:" as the path for tests. */
export class Snapshot {
  private db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    // the server reads while a run writes
    if (path !== ":memory:") this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS records (
        qid TEXT PRIMARY KEY,
        state TEXT NOT NULL CHECK (state IN ('live', 'deleted')),
        hash TEXT NOT NULL DEFAULT '',
        changed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS records_changed ON records (changed_at);
    `);
  }

  /** Number of records the snapshot knows. */
  size(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM records").get() as { n: number }).n;
  }

  /** State of every record. */
  states(): Map<string, RecordState> {
    const rows = this.db.prepare("SELECT qid, state FROM records").all() as { qid: string; state: RecordState }[];
    return new Map(rows.map((r) => [r.qid, r.state]));
  }

  /** One record, or undefined. */
  get(qid: string): SnapshotRow | undefined {
    const r = this.db.prepare("SELECT qid, state, hash, changed_at AS changedAt FROM records WHERE qid = ?").get(qid);
    return r as SnapshotRow | undefined;
  }

  /** Records that changed at or after `since` (ISO time), oldest first: what an incremental harvest needs. */
  changedSince(since: string): SnapshotRow[] {
    return this.db.prepare(
      "SELECT qid, state, hash, changed_at AS changedAt FROM records WHERE changed_at >= ? ORDER BY changed_at, qid",
    ).all(new Date(since).toISOString()) as unknown as SnapshotRow[];
  }

  /** Earliest datestamp (second granularity, `...Z`), or undefined when empty. */
  earliest(): string | undefined {
    const r = this.db.prepare("SELECT MIN(substr(changed_at, 1, 19)) AS d FROM records").get() as { d: string | null };
    return r.d ? `${r.d}Z` : undefined;
  }

  /**
   * One page of records ordered by datestamp (to the second), then Q-id. `from` and `until` are
   * inclusive second-granularity ISO times; `after` continues behind a record.
   */
  page(
    q: { from?: string; until?: string; after?: { datestamp: string; qid: string }; limit: number },
  ): SnapshotRow[] {
    const stamp = "substr(changed_at, 1, 19) || 'Z'";
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.from) (where.push(`${stamp} >= ?`), args.push(q.from));
    if (q.until) (where.push(`${stamp} <= ?`), args.push(q.until));
    if (q.after) {
      where.push(`(${stamp} > ? OR (${stamp} = ? AND qid > ?))`);
      args.push(q.after.datestamp, q.after.datestamp, q.after.qid);
    }
    const sql = `SELECT qid, state, hash, ${stamp} AS changedAt FROM records` +
      (where.length ? ` WHERE ${where.join(" AND ")}` : "") + ` ORDER BY ${stamp}, qid LIMIT ?`;
    return this.db.prepare(sql).all(...args, q.limit) as unknown as SnapshotRow[];
  }

  /** Counts by state, and the earliest and latest datestamps (second granularity). */
  stats(): { total: number; live: number; deleted: number; earliest: string | null; latest: string | null } {
    const r = this.db.prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(state = 'live'), 0) AS live,
              COALESCE(SUM(state = 'deleted'), 0) AS deleted,
              MIN(substr(changed_at, 1, 19)) AS earliest,
              MAX(substr(changed_at, 1, 19)) AS latest
       FROM records`,
    ).get() as { total: number; live: number; deleted: number; earliest: string | null; latest: string | null };
    return {
      ...r,
      earliest: r.earliest ? `${r.earliest}Z` : null,
      latest: r.latest ? `${r.latest}Z` : null,
    };
  }

  /**
   * Records for browsing, ordered by the number in the Q-id. `prefix` keeps Q-ids that start with
   * it; `after` continues behind a Q-id.
   */
  browse(q: { state?: RecordState; prefix?: string; after?: string; limit: number }): SnapshotRow[] {
    const num = "CAST(substr(qid, 2) AS INTEGER)";
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.state) (where.push("state = ?"), args.push(q.state));
    if (q.prefix) (where.push("qid LIKE ? ESCAPE '\\'"), args.push(`${q.prefix.replace(/[\\%_]/g, "\\$&")}%`));
    if (q.after) (where.push(`${num} > CAST(substr(?, 2) AS INTEGER)`), args.push(q.after));
    const sql = `SELECT qid, state, hash, changed_at AS changedAt FROM records` +
      (where.length ? ` WHERE ${where.join(" AND ")}` : "") + ` ORDER BY ${num} LIMIT ?`;
    return this.db.prepare(sql).all(...args, q.limit) as unknown as SnapshotRow[];
  }

  /** Notes a saved record. Its datestamp moves only when the content or the state changed. */
  markLive(qid: string, hash: string, now: Date = new Date()): void {
    const row = this.get(qid);
    if (row && row.state === "live" && row.hash === hash) return;
    // a record taken over from disk has no hash yet: note it, the datestamp stays
    if (row && row.state === "live" && row.hash === "") {
      this.db.prepare("UPDATE records SET hash = ? WHERE qid = ?").run(hash, qid);
      return;
    }
    this.upsert(qid, "live", hash, now);
  }

  /** Notes a deleted record. Its datestamp moves only when it was not deleted already. */
  markDeleted(qid: string, now: Date = new Date()): void {
    if (this.get(qid)?.state === "deleted") return;
    this.upsert(qid, "deleted", "", now);
  }

  /** Fills an empty snapshot from records that already exist, so the first run does not re-date them. */
  seed(rows: { qid: string; state: RecordState; hash: string; changedAt: string }[]): void {
    const insert = this.db.prepare("INSERT OR IGNORE INTO records (qid, state, hash, changed_at) VALUES (?, ?, ?, ?)");
    this.db.exec("BEGIN");
    try {
      for (const r of rows) insert.run(r.qid, r.state, r.hash, r.changedAt);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  private upsert(qid: string, state: RecordState, hash: string, now: Date): void {
    this.db.prepare(
      `INSERT INTO records (qid, state, hash, changed_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(qid) DO UPDATE SET state = excluded.state, hash = excluded.hash, changed_at = excluded.changed_at`,
    ).run(qid, state, hash, now.toISOString());
  }
}
