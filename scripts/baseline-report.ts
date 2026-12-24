/**
 * Compares the exports from before the ASCII filter (default: the commit before
 * 913fbdc) with the current corpus and prints a report by category.
 *
 *   deno run --allow-read --allow-write --allow-env --allow-run=git,tar scripts/baseline-report.ts \
 *     [--old-ref <git ref>] [--old-dir <dir>] [--new-dir corpus/oai_pmh/oai_dc] \
 *     [--out <report.md>] [--overrides <overrides.json>] [--json <summary.json>]
 *
 * Nothing in corpus/ is changed. The old exports come from `git archive` into
 * a temporary directory (needs a full clone, not a shallow one) or from --old-dir.
 */
import { parseArgs } from "node:util";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Category,
  compareRecords,
  type FieldDiff,
} from "../src/quality/baseline.ts";

const { values: o } = parseArgs({
  options: {
    "old-ref": { type: "string", default: "913fbdc5^" },
    "old-dir": { type: "string" },
    "new-dir": { type: "string", default: "corpus/oai_pmh/oai_dc" },
    out: { type: "string" },
    overrides: { type: "string" },
    json: { type: "string" },
    fixtures: { type: "string" },
  },
});

let oldDir = o["old-dir"];
let tmp: string | undefined;
if (!oldDir) {
  tmp = mkdtempSync(join(tmpdir(), "baseline-"));
  const archive = new Deno.Command("git", {
    args: ["archive", o["old-ref"]!, "corpus/processed"],
    stdout: "piped",
  }).outputSync();
  if (!archive.success) {
    throw new Error("git archive failed; is the clone shallow?");
  }
  const tar = new Deno.Command("tar", {
    args: ["-x", "-C", tmp],
    stdin: "piped",
  }).spawn();
  const w = tar.stdin.getWriter();
  await w.write(archive.stdout);
  await w.close();
  if (!(await tar.status).success) throw new Error("tar failed");
  oldDir = join(tmp, "corpus/processed");
}
const newDir = o["new-dir"]!;

const files = (d: string) =>
  new Set(readdirSync(d).filter((f) => f.endsWith(".xml")));
const oldFiles = files(oldDir);
const newFiles = files(newDir);

const counts: Record<Category, number> = {
  same: 0,
  "same-needs-cleaning": 0,
  underscore: 0,
  dropped: 0,
  "restored-or-cleaned": 0,
  "editorial-candidate": 0,
  other: 0,
};
const byField: Record<string, Record<string, number>> = {};
const examples: Record<string, { qid: string; diff: FieldDiff }[]> = {};
const recordsWith: Record<string, Set<string>> = {};
const countChanges: Record<string, number> = {};
let newTombstones = 0, oldTombstones = 0, missingNow = 0, compared = 0;
// Smallest records per category, for the fixture set (--fixtures).
const picks: Record<string, { qid: string; size: number }[]> = {};
const pick = (cat: string, qid: string, size: number) =>
  (picks[cat] ??= []).push({ qid, size });
const overrides: {
  qid: string;
  field: string;
  category: Category;
  old: string;
  current: string;
}[] = [];

for (const f of [...oldFiles].sort()) {
  const qid = f.replace(/^wikidata-|\.xml$/g, "");
  const oldXml = readFileSync(join(oldDir, f), "utf8");
  if (!oldXml.trim()) {
    oldTombstones++;
    continue;
  }
  if (!newFiles.has(f)) {
    missingNow++;
    continue;
  }
  const curXml = readFileSync(join(newDir, f), "utf8");
  if (!curXml.trim()) {
    newTombstones++;
    pick("emptied-now", qid, oldXml.length);
    continue;
  }
  compared++;
  const cmp = compareRecords(oldXml, curXml);
  const size = oldXml.length + curXml.length;
  for (const cat of new Set(cmp.diffs.map((d) => d.category))) {
    pick(cat, qid, size);
  }
  for (const c of cmp.countChanges) {
    const key = `${c.field}: ${c.old} -> ${c.current}`;
    countChanges[key] = (countChanges[key] ?? 0) + 1;
  }
  for (const d of cmp.diffs) {
    counts[d.category]++;
    (byField[d.field] ??= {})[d.category] =
      (byField[d.field][d.category] ?? 0) + 1;
    if (d.category === "same") continue;
    (recordsWith[d.category] ??= new Set()).add(qid);
    const ex = (examples[d.category] ??= []);
    if (ex.length < 5) ex.push({ qid, diff: d });
    // Override list: editorial candidates, and real changes to title, language
    // and type. Trailing dots, case and spacing are upstream noise, not overrides.
    const trivial = (x: string) => x.toLowerCase().replace(/[\s.]+/g, "");
    if (
      d.category === "editorial-candidate" ||
      (d.category === "other" &&
        ["dc:title", "dc:language", "dc:type"].includes(d.field) &&
        trivial(d.old) !== trivial(d.current))
    ) {
      overrides.push({
        qid,
        field: d.field,
        category: d.category,
        old: d.old,
        current: d.current,
      });
    }
  }
}
const newOnly = [...newFiles].filter((f) => !oldFiles.has(f)).length;

const md: string[] = [];
const row = (...c: (string | number)[]) => `| ${c.join(" | ")} |`;
md.push("# Golden-corpus baseline report", "");
md.push(
  `Old exports: ${
    o["old-dir"] ?? o["old-ref"]
  } (${oldFiles.size} files). Current: ${newDir} (${newFiles.size} files).`,
  "",
);
md.push("## Records", "", row("What", "Records"), row("---", "---"));
md.push(row("Compared (non-empty in both)", compared));
md.push(row("Empty now, non-empty in the old export", newTombstones));
md.push(row("Empty in the old export", oldTombstones));
md.push(row("In the old export, file gone now", missingNow));
md.push(row("New since the old export", newOnly), "");
md.push(
  "## Field values, by category",
  "",
  row("Category", "Values", "Records"),
  row("---", "---", "---"),
);
for (const [k, v] of Object.entries(counts)) {
  md.push(row(k, v, recordsWith[k]?.size ?? (k === "same" ? "" : 0)));
}
md.push(
  "",
  "## By field",
  "",
  row("Field", ...Object.keys(counts)),
  row("---", ...Object.keys(counts).map(() => "---")),
);
for (const f of Object.keys(byField).sort()) {
  md.push(row(f, ...Object.keys(counts).map((k) => byField[f][k] ?? 0)));
}
md.push(
  "",
  "## Fields whose value count changed",
  "",
  row("Change", "Records"),
  row("---", "---"),
);
for (
  const [k, v] of Object.entries(countChanges).sort((a, b) => b[1] - a[1])
    .slice(0, 15)
) md.push(row(k, v));
md.push("", "## Examples", "");
for (const [cat, list] of Object.entries(examples)) {
  md.push(`### ${cat}`, "");
  for (const { qid, diff } of list) {
    md.push(
      `- ${qid} ${diff.field}: old \`${diff.old.slice(0, 100)}\` / now \`${
        diff.current.slice(0, 100)
      }\``,
    );
  }
  md.push("");
}
const text = md.join("\n");
if (o.out) writeFileSync(o.out, text);
else console.log(text);
if (o.overrides) {
  writeFileSync(o.overrides, JSON.stringify(overrides, null, 1) + "\n");
}
if (o.json) {
  writeFileSync(
    o.json,
    JSON.stringify(
      {
        compared,
        newTombstones,
        oldTombstones,
        missingNow,
        newOnly,
        counts,
        byField,
        countChanges,
      },
      null,
      2,
    ) + "\n",
  );
}
if (o.fixtures) {
  const manifest: Record<string, string[]> = {};
  const used = new Set<string>();
  for (const [cat, list] of Object.entries(picks)) {
    const n = cat === "same" || cat === "other" ? 3 : 4;
    const chosen = list.filter((p) => !used.has(p.qid) || cat === "same")
      .sort((a, b) => a.size - b.size || a.qid.localeCompare(b.qid)).slice(
        0,
        n,
      );
    manifest[cat] = chosen.map((p) => p.qid).sort();
    for (const { qid } of chosen) {
      used.add(qid);
      mkdirSync(o.fixtures, { recursive: true });
      for (const [suffix, dir] of [["old", oldDir!], ["current", newDir]]) {
        writeFileSync(
          join(o.fixtures, `${qid}.${suffix}.xml`),
          readFileSync(join(dir, `wikidata-${qid}.xml`)),
        );
      }
    }
  }
  writeFileSync(
    join(o.fixtures, "manifest.json"),
    JSON.stringify(manifest, null, 1) + "\n",
  );
}
if (tmp) rmSync(tmp, { recursive: true });
