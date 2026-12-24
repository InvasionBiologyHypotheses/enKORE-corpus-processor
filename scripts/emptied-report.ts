/**
 * Explains the records that had content in the 2023 baseline and are blank now (#103).
 *
 *   deno run --allow-read --allow-write --allow-env --allow-net --allow-run=git,tar scripts/emptied-report.ts \
 *     [--old-ref 913fbdc5^] [--new-dir corpus/oai_pmh/oai_dc] [--out <facts.json>]
 *
 * Asks QLever (not the Wikidata endpoint, which is slow and blocked in some places) what each record's item
 * looks like now and classifies it with src/quality/emptied.ts. QLever shares a query budget between
 * clients, so a 429 is retried after a pause. Nothing in corpus/ is changed.
 */
import { parseArgs } from "node:util";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyEmptied, type ItemFacts } from "../src/quality/emptied.ts";

const { values: o } = parseArgs({
  options: {
    "old-ref": { type: "string", default: "913fbdc5^" },
    "new-dir": { type: "string", default: "corpus/oai_pmh/oai_dc" },
    out: { type: "string" },
    endpoint: { type: "string", default: "https://qlever.dev/api/wikidata" },
  },
});

const tmp = mkdtempSync(join(tmpdir(), "emptied-"));
const archive = new Deno.Command("git", {
  args: ["archive", o["old-ref"]!, "corpus/processed"],
  stdout: "piped",
})
  .outputSync();
if (!archive.success) {
  throw new Error("git archive failed; is the clone shallow?");
}
const tar = new Deno.Command("tar", { args: ["-x", "-C", tmp], stdin: "piped" })
  .spawn();
const w = tar.stdin.getWriter();
await w.write(archive.stdout);
await w.close();
if (!(await tar.status).success) throw new Error("tar failed");
const oldDir = join(tmp, "corpus/processed");

const size = (f: string) => readFileSync(f).length;
const qids = readdirSync(oldDir).filter((f) =>
  f.endsWith(".xml") && size(join(oldDir, f)) > 0
)
  .filter((f) => {
    try {
      return size(join(o["new-dir"]!, f)) === 0;
    } catch {
      return false;
    }
  }).map((f) => f.replace(/^wikidata-|\.xml$/g, "")).sort();

const PREFIXES =
  `PREFIX wd: <http://www.wikidata.org/entity/>\nPREFIX wdt: <http://www.wikidata.org/prop/direct/>\n`;
const values = (ids: string[]) => ids.map((q) => `wd:${q}`).join(" ");
// Same conditions as the entries query in config/enkore.yaml.
const QUERY_MATCH = (ids: string[]) =>
  `${PREFIXES}SELECT DISTINCT ?item WHERE { VALUES ?item { ${values(ids)} }
 ?item wdt:P6104 wd:Q56241615; wdt:P356 ?doi ; wdt:P921 ?topic .
 {?topic wdt:P31 wd:Q41719 .} UNION {VALUES ?topic { wd:Q109467185 wd:Q112148709 wd:Q111525751 wd:Q113019190}}
 UNION {?item wdt:P275 ?license . ?license wdt:P31*/wdt:P279* wd:Q30939938 .} }`;
const QUERY_FACTS = (ids: string[]) =>
  `${PREFIXES}SELECT ?item (BOUND(?p) AS ?inProject) (COUNT(DISTINCT ?doi) AS ?dois) (BOUND(?topic) AS ?hasTopic) WHERE {
 VALUES ?item { ${values(ids)} }
 OPTIONAL { ?item wdt:P6104 ?p . FILTER(?p = wd:Q56241615) }
 OPTIONAL { ?item wdt:P356 ?doi } OPTIONAL { ?item wdt:P921 ?topic } } GROUP BY ?item ?p ?topic`;

async function ask(
  query: string,
): Promise<Record<string, { value: string }>[]> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(o.endpoint!, {
      method: "POST",
      headers: {
        "content-type": "application/sparql-query",
        accept: "application/sparql-results+json",
      },
      body: query,
    });
    if (res.ok) return (await res.json()).results.bindings;
    await res.body?.cancel();
    if (res.status !== 429) throw new Error(`endpoint answered ${res.status}`);
    await new Promise((r) => setTimeout(r, 30_000 * (attempt + 1)));
  }
  throw new Error("endpoint kept answering 429");
}
const qid = (b: Record<string, { value: string }>) =>
  b.item.value.split("/").pop()!;

const matching = new Set((await ask(QUERY_MATCH(qids))).map(qid));
const facts = new Map<string, ItemFacts>();
for (const q of qids) {
  facts.set(q, {
    inProject: false,
    dois: 0,
    hasTopic: false,
    inQuery: matching.has(q),
  });
}
for (const b of await ask(QUERY_FACTS(qids))) {
  const f = facts.get(qid(b))!;
  f.inProject ||= b.inProject.value === "true";
  f.dois = Math.max(f.dois, Number(b.dois.value));
  f.hasTopic ||= b.hasTopic.value === "true";
}

const counts: Record<string, number> = {};
const records = qids.map((q) => {
  const f = facts.get(q)!;
  const reason = classifyEmptied(f);
  counts[reason] = (counts[reason] ?? 0) + 1;
  return { qid: q, ...f };
});
console.log(`${qids.length} emptied records since ${o["old-ref"]}`, counts);
if (o.out) {
  writeFileSync(
    o.out,
    JSON.stringify(
      {
        checkedAt: new Date().toISOString().slice(0, 10),
        source: o.endpoint,
        records,
      },
      null,
      0,
    ),
  );
  console.log(`wrote ${o.out}`);
}
