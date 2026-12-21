/**
 * File record store (issue #27): records on the file system.
 *
 * One XML file per Wikidata item in corpus/processed/, named wikidata-<Q-id>.xml.
 * A zero-byte file (the content of the deleted-record template) marks a deleted
 * record for the OAI-PMH server. A database store implements the same
 * RecordStore interface (see @enkore/core).
 *
 * @module
 */

import {
  type CountResult,
  listFiles,
  type PruneResult,
  type RecordStore,
  recordFilename,
  settings,
  writeTXT,
} from "@enkore/core";

/** A {@linkcode RecordStore} that keeps one XML file per record in a directory. */
export class FileRecordStore implements RecordStore {
  constructor(
    private dir: string = settings.paths.processed,
    private deletedTemplatePath: string = settings.paths.deletedTemplate,
  ) {}

  /**
   * Writes the record to `<dir>/wikidata-<Q-id>.xml`. A record whose content has not changed is
   * left alone: simple-oai-pmh takes the file's modification time as the record's datestamp, so
   * rewriting identical content would make every record look updated on every run.
   */
  async save(qid: string, xml: string): Promise<void> {
    const path = `${this.dir}${recordFilename(qid)}`;
    try {
      if (await Deno.readTextFile(path) === xml) return;
    } catch {
      // no record yet
    }
    await writeTXT(path, xml);
  }

  /** Content of a deleted record: the template's, or nothing when there is no template. */
  private async deletedContent(): Promise<string> {
    try {
      return await Deno.readTextFile(this.deletedTemplatePath);
    } catch {
      return "";
    }
  }

  /** The XML files in the directory. */
  private async recordFiles(): Promise<string[]> {
    return (await listFiles(this.dir)).filter((f) => f.endsWith(".xml"));
  }

  /** Every record in the directory with its Q-id and whether it is a tombstone. */
  async list(): Promise<{ qid: string; deleted: boolean }[]> {
    const deletedSize = new TextEncoder().encode(await this.deletedContent()).length;
    const out: { qid: string; deleted: boolean }[] = [];
    for (const file of await this.recordFiles()) {
      const size = (await Deno.stat(`${this.dir}${file}`)).size;
      out.push({ qid: file.match(/Q\d+/)?.[0] ?? file, deleted: size === deletedSize });
    }
    return out;
  }

  /** Turns one record into a tombstone. Returns false when it already was one (its datestamp stays). */
  async tombstone(qid: string): Promise<boolean> {
    const path = `${this.dir}${recordFilename(qid)}`;
    const content = await this.deletedContent();
    try {
      if ((await Deno.stat(path)).size === new TextEncoder().encode(content).length) return false;
    } catch {
      // no file: write the tombstone so the deletion is visible to harvesters
    }
    await writeTXT(path, content);
    return true;
  }

  /** Writes the deleted-record content over every record whose Q-id is not in `keep`. */
  async prune(keep: Set<string>): Promise<PruneResult> {
    const keepFiles = new Set([...keep].map(recordFilename));
    const content = await this.deletedContent();
    const deletedSize = new TextEncoder().encode(content).length;
    const files = await this.recordFiles();
    const result: PruneResult = { total: files.length, emptied: [], alreadyEmpty: 0, kept: 0 };

    for (const file of files) {
      if (keepFiles.has(file)) {
        result.kept++;
        continue;
      }
      const path = `${this.dir}${file}`;
      if ((await Deno.stat(path)).size === deletedSize) {
        // already a tombstone: keep its modification time, which is the deletion's datestamp
        result.alreadyEmpty++;
        continue;
      }
      result.emptied.push(file);
      await writeTXT(path, content);
    }
    return result;
  }

  /** Counts records by whether they hold the deleted-record content. */
  async count(): Promise<CountResult> {
    const deletedSize = new TextEncoder().encode(await this.deletedContent()).length;
    const files = await this.recordFiles();
    const result: CountResult = { total: files.length, content: 0, empty: 0, emptyFiles: [] };
    for (const file of files) {
      if ((await Deno.stat(`${this.dir}${file}`)).size === deletedSize) {
        result.empty++;
        result.emptyFiles.push(file);
      } else {
        result.content++;
      }
    }
    return result;
  }
}
