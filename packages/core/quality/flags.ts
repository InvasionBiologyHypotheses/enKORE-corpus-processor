/**
 * Flags report (issue #88).
 *
 * Collects everything the pipeline could not fix reliably, one entry per
 * record, field and rule, and writes it to logs/flags.json. The run summary
 * (and the GitHub job summary when GITHUB_STEP_SUMMARY is set) shows the
 * counts, and a CI warning is printed if the total rose since the last run.
 *
 * @module
 */

import type { CorpusValidation } from "./validate.ts";
import type { Flag } from "../types.ts";

/** The content of logs/flags.json. */
export interface FlagsReport {
  /** ISO time the report was made. */
  generated: string;
  /** Number of flags. */
  total: number;
  /** Number of records with at least one flag. */
  records: number;
  /** Flags per rule. */
  byRule: Record<string, number>;
  flags: Flag[];
  /** Result of validating the corpus, when known. */
  validation?: Pick<CorpusValidation, "valid" | "invalid" | "deleted">;
}

/** Identifies a flag: one per record, field and rule. */
const keyOf = (f: { qid: string; field: string; rule: string }) =>
  `${f.qid}\u0000${f.field}\u0000${f.rule}`;

/** Collects the flags of a run. A flag with the same record, field and rule as an earlier one is ignored. */
export class FlagCollector {
  flags: Flag[] = [];
  private seen = new Set<string>();

  /** Adds a flag unless that record, field and rule already has one. */
  add({ qid, field = "", rule, snippet = "" }: {
    qid: string;
    field?: string;
    rule: string;
    snippet?: string;
  }): void {
    const flag = { qid, field, rule, snippet };
    const key = keyOf(flag);
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.flags.push(flag);
  }

  /** Drop earlier flags for a record, e.g. before it is validated again. */
  clearRecord(qid: string): void {
    this.flags = this.flags.filter((f) => f.qid !== qid);
    this.seen = new Set(this.flags.map(keyOf));
  }

  /** Number of flags per rule, sorted by rule name. */
  countsByRule(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const f of this.flags) counts[f.rule] = (counts[f.rule] ?? 0) + 1;
    return Object.fromEntries(Object.entries(counts).sort());
  }

  /** The report, with the flags sorted by Q-id, field and rule. */
  toReport(): FlagsReport {
    const flags = [...this.flags].sort((a, b) =>
      a.qid.localeCompare(b.qid, "en", { numeric: true }) ||
      a.field.localeCompare(b.field) || a.rule.localeCompare(b.rule)
    );
    return {
      generated: new Date().toISOString(),
      total: flags.length,
      records: new Set(flags.map((f) => f.qid)).size,
      byRule: this.countsByRule(),
      flags,
    };
  }
}

/** Q-id from a record file name such as "wikidata-Q123.xml". */
export function qidFromFilename(file: string): string {
  return file.match(/Q\d+/)?.[0] ?? file;
}

/**
 * Writes the report, compares it with the previous one and prints the summary.
 * Also appends the summary to the GitHub job summary when `GITHUB_STEP_SUMMARY`
 * is set, and prints a CI warning if the total rose.
 *
 * @param collector the flags of the run
 * @param options.path where to write the report
 * @param options.validation the corpus validation to include
 */
export async function writeFlagsReport(
  collector: FlagCollector,
  { path = "./logs/flags.json", validation }: {
    path?: string;
    validation?: FlagsReport["validation"] | null;
  } = {},
): Promise<{ report: FlagsReport; previousTotal: number | null; markdown: string }> {
  let previousTotal: number | null = null;
  try {
    previousTotal = JSON.parse(await Deno.readTextFile(path)).total ?? null;
  } catch {
    // no earlier report
  }

  const report = collector.toReport();
  if (validation) report.validation = validation;
  await Deno.writeTextFile(path, JSON.stringify(report, null, 2) + "\n");

  const markdown = summaryMarkdown(report, previousTotal);
  console.log(markdown);

  const summaryFile = Deno.env.get("GITHUB_STEP_SUMMARY");
  if (summaryFile) {
    await Deno.writeTextFile(summaryFile, markdown + "\n", { append: true });
  }

  if (previousTotal !== null && report.total > previousTotal) {
    // GitHub Actions annotation: must stay on stdout, unformatted.
    console.log(
      `::warning title=Record flags increased::Flags rose from ${previousTotal} to ${report.total}. See logs/flags.json.`,
    );
  }
  return { report, previousTotal, markdown };
}

/**
 * The summary of a report as Markdown.
 *
 * @param report the report to summarise
 * @param previousTotal the total of the previous run, shown for comparison
 */
export function summaryMarkdown(
  report: FlagsReport,
  previousTotal: number | null = null,
): string {
  const lines = ["## Record cleaning and validation", ""];
  if (report.validation) {
    const v = report.validation;
    lines.push(
      `- Valid records: ${v.valid}`,
      `- Invalid records: ${v.invalid}`,
      `- Deletion markers (empty files, skipped): ${v.deleted}`,
    );
  }
  const change = previousTotal === null
    ? ""
    : ` (previous run: ${previousTotal})`;
  lines.push(
    `- Flags: ${report.total} in ${report.records} records${change}`,
    "",
  );
  if (report.total) {
    lines.push("| Rule | Count |", "| --- | --- |");
    for (const [rule, n] of Object.entries(report.byRule)) {
      lines.push(`| ${rule} | ${n} |`);
    }
    lines.push("", "Details are in `logs/flags.json`.");
  }
  return lines.join("\n");
}
