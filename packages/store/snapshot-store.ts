/**
 * Record store with a snapshot (roadmap pathway D): files on disk plus a SQLite snapshot.
 *
 * Records are written by {@linkcode FileRecordStore}, so the static simple-oai-pmh layout
 * does not change. The snapshot adds exact deletions: `prune` compares the snapshot with the
 * items of the run and turns only the records that left the entries into tombstones.
 *
 * @module
 */

import type { CountResult, PruneResult, RecordStore } from "@enkore/core";
import { recordFilename } from "@enkore/core";

import type { FileRecordStore } from "./file-store.ts";
import { diffSnapshot, sha256, type Snapshot } from "./snapshot.ts";

/** A {@linkcode RecordStore} that tracks its records in a {@linkcode Snapshot}. */
export class SnapshotRecordStore implements RecordStore {
  private seeded = false;

  constructor(private files: FileRecordStore, readonly snapshot: Snapshot) {}

  /** The first time, takes over the records that are already on disk (one-off, keeps their state). */
  private async ensureSeeded(): Promise<void> {
    if (this.seeded) return;
    this.seeded = true;
    if (this.snapshot.size() > 0) return;
    const now = new Date().toISOString();
    this.snapshot.seed(
      (await this.files.list()).map(({ qid, deleted }) => ({
        qid,
        state: deleted ? "deleted" as const : "live" as const,
        // no hash yet: the first save of a record with the same content records it
        hash: "",
        changedAt: now,
      })),
    );
  }

  async save(qid: string, xml: string): Promise<void> {
    await this.ensureSeeded();
    await this.files.save(qid, xml);
    this.snapshot.markLive(qid, await sha256(xml));
  }

  async prune(keep: Set<string>): Promise<PruneResult> {
    await this.ensureSeeded();
    const diff = diffSnapshot(this.snapshot.states(), keep);
    const emptied: string[] = [];
    for (const qid of diff.deleted) {
      await this.files.tombstone(qid);
      this.snapshot.markDeleted(qid);
      emptied.push(recordFilename(qid));
    }
    return {
      total: this.snapshot.size(),
      emptied,
      alreadyEmpty: diff.stillDeleted.length,
      kept: diff.kept.length,
    };
  }

  count(): Promise<CountResult> {
    return this.files.count();
  }
}
