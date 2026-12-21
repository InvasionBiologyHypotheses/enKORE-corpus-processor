/**
 * Metadata processor (issue #28): one item from sources to a saved record.
 *
 *   SourceBundle -> RecordMetadata (metadata.ts) -> XML (exporter, #30)
 *   -> flags and validation (quality, #88) -> store (saver, #27)
 *
 * @module
 */

import { exportXml } from "../exporter/xml.ts";
import { getLogger } from "../logger.ts";
import type { FlagCollector } from "../quality/flags.ts";
import { isBlocking, validateRecord } from "../quality/validate.ts";
import type { RecordStore } from "../record-store.ts";
import type { SourceBundle } from "../types.ts";
import { buildMetadata } from "./metadata.ts";

export { buildMetadata } from "./metadata.ts";

const log = getLogger("processor");

/** What happened to a record. */
export type ProcessResult = "written" | "rejected";

/**
 * Turns the sources' data for one item into a record and saves it. A record that
 * is not valid XML or breaks the schema is not written: it would break harvesting,
 * so the previous file (if any) is kept.
 *
 * @param bundle what the sources returned for the item
 * @param deps.store where the record is saved
 * @param deps.flags collects what could not be fixed or failed validation
 */
export async function processItem(
  bundle: SourceBundle,
  { store, flags }: { store: RecordStore; flags: FlagCollector },
): Promise<ProcessResult> {
  const qid = bundle.wikidataItem.id;
  const metadata = buildMetadata(bundle);
  const { xml, issues } = exportXml(metadata);

  // Flag what cleaning could not fix, then validate the record before writing it (#88).
  for (const issue of issues) flags.add({ qid, ...issue });
  const { errors } = validateRecord(xml);
  for (const e of errors) {
    flags.add({ qid, field: e.field ?? "", rule: e.rule, snippet: e.snippet ?? "" });
  }

  if (errors.some(isBlocking)) {
    log.warn(`${qid} failed validation and was not written`);
    flags.add({ qid, rule: "not-written", snippet: "record failed validation; previous file kept" });
    return "rejected";
  }

  await store.save(qid, xml);
  return "written";
}
