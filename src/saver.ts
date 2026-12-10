// Metadata saver module (issue #27): records on the file system.
//
// One XML file per Wikidata item in corpus/processed/, named wikidata-<Q-id>.xml.
// A zero-byte file (the content of the deleted-record template) marks a deleted
// record for the OAI-PMH server. A database store can implement the same
// RecordStore interface later.

import { settings } from "./config.ts";
import { listFiles, writeTXT } from "./util/files.ts";

/** Where records go. The pipeline only uses this interface. */
export interface RecordStore {
  /** Writes (or replaces) the record of an item. */
  save(qid: string, xml: string): Promise<void>;
  /** Blanks every record whose Q-id is not in `keep`. */
  prune(keep: Set<string>): Promise<PruneResult>;
  /** Counts the records that have content and the deleted-record markers. */
  count(): Promise<CountResult>;
}

export interface PruneResult {
  total: number;
  /** Files blanked now. */
  emptied: string[];
  /** Files that were blank already. */
  alreadyEmpty: number;
  /** Files that stay because their item is in the entries. */
  kept: number;
}

export interface CountResult {
  total: number;
  content: number;
  empty: number;
  emptyFiles: string[];
}

export const recordFilename = (qid: string): string => `wikidata-${qid}.xml`;

export class FileRecordStore implements RecordStore {
  constructor(
    private dir: string = settings.paths.processed,
    private deletedTemplatePath: string = settings.paths.deletedTemplate,
  ) {}

  async save(qid: string, xml: string): Promise<void> {
    await writeTXT(`${this.dir}${recordFilename(qid)}`, xml);
  }

  /** Content of a deleted record: the template's, or nothing when there is no template. */
  private async deletedContent(): Promise<string> {
    try {
      return await Deno.readTextFile(this.deletedTemplatePath);
    } catch {
      return "";
    }
  }

  private async recordFiles(): Promise<string[]> {
    return (await listFiles(this.dir)).filter((f) => f.endsWith(".xml"));
  }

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
        result.alreadyEmpty++;
      } else {
        result.emptied.push(file);
      }
      await writeTXT(path, content);
    }
    return result;
  }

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
