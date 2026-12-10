// Flags report (issue #88).
//
// Collects everything the pipeline could not fix reliably, one entry per
// record, field and rule, and writes it to logs/flags.json. The run summary
// (and the GitHub job summary when GITHUB_STEP_SUMMARY is set) shows the
// counts, and a CI warning is printed if the total rose since the last run.

export class FlagCollector {
  constructor() {
    /** @type {{ qid: string, field: string, rule: string, snippet: string }[]} */
    this.flags = [];
    this._seen = new Set();
  }

  add({ qid, field = "", rule, snippet = "" }) {
    const key = `${qid}\u0000${field}\u0000${rule}`;
    if (this._seen.has(key)) return;
    this._seen.add(key);
    this.flags.push({ qid, field, rule, snippet });
  }

  /** Drop earlier flags for a record, e.g. before it is validated again. */
  clearRecord(qid) {
    this.flags = this.flags.filter((f) => f.qid !== qid);
    this._seen = new Set(
      this.flags.map((f) => `${f.qid}\u0000${f.field}\u0000${f.rule}`),
    );
  }

  countsByRule() {
    const counts = {};
    for (const f of this.flags) counts[f.rule] = (counts[f.rule] ?? 0) + 1;
    return Object.fromEntries(Object.entries(counts).sort());
  }

  toReport() {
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

/** Shared collector for one pipeline run. */
export const runFlags = new FlagCollector();

/** Q-id from a record file name such as "wikidata-Q123.xml". */
export function qidFromFilename(file) {
  return file.match(/Q\d+/)?.[0] ?? file;
}

/**
 * Write the report, compare with the previous one and print the summary.
 * @param {FlagCollector} collector
 * @param {{ path?: string, validation?: { valid: number, invalid: number, deleted: number } }} [options]
 * @returns {Promise<{ report: object, previousTotal: number | null, markdown: string }>}
 */
export async function writeFlagsReport(
  collector,
  { path = "./logs/flags.json", validation } = {},
) {
  const fs = await import("node:fs/promises");
  let previousTotal = null;
  try {
    previousTotal = JSON.parse(await fs.readFile(path, "utf8")).total ?? null;
  } catch {
    // no earlier report
  }

  const report = collector.toReport();
  if (validation) report.validation = validation;
  await fs.writeFile(path, JSON.stringify(report, null, 2) + "\n");

  const markdown = summaryMarkdown(report, previousTotal);
  console.log(markdown);

  const summaryFile = globalThis.process?.env?.GITHUB_STEP_SUMMARY ??
    globalThis.Deno?.env.get("GITHUB_STEP_SUMMARY");
  if (summaryFile) await fs.appendFile(summaryFile, markdown + "\n");

  if (previousTotal !== null && report.total > previousTotal) {
    console.log(
      `::warning title=Record flags increased::Flags rose from ${previousTotal} to ${report.total}. See logs/flags.json.`,
    );
  }
  return { report, previousTotal, markdown };
}

export function summaryMarkdown(report, previousTotal = null) {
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
