/**
 * Run report: logs/report.html.
 *
 * The report is built from the numbers of the run itself. It used to read them back
 * out of the text logs with lastIndexOf("#v1[").
 *
 * @module
 */

import { settings } from "./settings.ts";
import { getLogger, timestamp } from "./logger.ts";

const log = getLogger("report");

export interface RunSummary {
  /** Seconds the run took. */
  seconds: number;
  /** Records in corpus/processed/: all, with content, and deleted-record markers. */
  files: { total: number; content: number; empty: number };
  /** Result of validating the corpus. */
  validation: { valid: number; invalid: number; deleted: number } | null;
  /** Records blanked in this run (0 unless the run pruned). */
  emptied: number;
  /** Counters from Metrics. */
  metrics: Record<string, number>;
}

/** Rounds to a number of decimal places. */
const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/** The report page as HTML, built from the numbers of the run. */
export function renderReport(summary: RunSummary): string {
  const { seconds, files, validation, emptied, metrics } = summary;
  const row = (label: string, value: string | number) => `<p> ${label}: ${value} </p>`;
  const hr = `<hr style="height:2px; background-color: #fff;">`;

  const sections = [
    [
      row("Lastest process completed at date-UTC", timestamp()),
      row("Total processing time (in hours)", round(seconds / 3600, 3)),
      row("Total processing time (in minutes)", round(seconds / 60, 2)),
      row("Total processing time (in seconds)", round(seconds, 1)),
    ],
    [row("Processing with file reduction", "true")],
    [
      row("Total XLM files", files.total),
      row("Total XLM files (non-empty)", files.content),
      row("Total XLM files (empty)", files.empty),
    ],
    validation
      ? [
        row("Total XLM files (valid non-empty)", validation.valid),
        row("Total XLM files (valid empty)", validation.deleted),
        row("Total XLM files (non-valid)", validation.invalid),
      ]
      : [],
    [
      row("Total XLM files (emptied)", emptied),
      ...Object.entries(metrics).map(([name, value]) => row(name, value)),
    ],
  ];

  return `<!DOCTYPE html>
<head>
<title>HiK Processor report</title>
</head>
<style>
body {background-color:#06a94d; background-image:linear-gradient(to bottom, #06a94d, #07da63, #06a94d);background-attachment: fixed;}
h1 {color: #fff;}
p {color: #fff;}
</style>
<body>
<h1>HiK Processor report</h1>
${sections.filter((s) => s.length).map((s) => hr + s.join("")).join("")}
</body>
</html>
`;
}

/** Writes logs/report.html, and copies it to the public folder when that exists (Toolforge). */
export async function writeReport(summary: RunSummary): Promise<void> {
  const path = `${settings.paths.logs}report.html`;
  await Deno.writeTextFile(path, renderReport(summary));
  try {
    await Deno.copyFile(path, settings.paths.publicReport);
    log.info("Running inside Toolforge: report.html was copied to public_html");
  } catch {
    log.debug("Running outside Toolforge: no public_html to copy report.html to");
  }
}
