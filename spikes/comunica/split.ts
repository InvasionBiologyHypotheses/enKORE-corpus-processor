// deno-lint-ignore-file no-import-prefix -- throwaway spike; keeps Comunica out of the root import map
/**
 * Spike: the entries query cannot run on the scholarly WDQS endpoint alone, because the topic and
 * licence items it tests live in the main graph. This runs it as two steps: topic and licence
 * ids from the main endpoint, then the article match on the scholarly endpoint with VALUES.
 *
 *   deno run --no-lock -A spikes/comunica/split.ts [--out file]
 */
import { QueryEngine } from "npm:@comunica/query-sparql@4.4.0";
import { parseArgs } from "jsr:@std/cli@1.0.32/parse-args";

const args = parseArgs(Deno.args, { string: ["out"] });
const MAIN = "https://query.wikidata.org/sparql";
const SCHOLARLY = "https://query-scholarly.wikidata.org/sparql";
const PREFIXES = `PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX schema: <http://schema.org/>
`;

const engine = new QueryEngine();
const plainFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("User-Agent", "enKORE-spike/0.1 (steph@bootsa.net)");
  headers.set("Accept-Encoding", "identity");
  return fetch(input, { ...init, headers });
};

async function column(source: string, query: string, v: string) {
  const out: string[] = [];
  const stream = await engine.queryBindings(PREFIXES + query, {
    sources: [{ type: "sparql", value: source }],
    fetch: plainFetch,
  });
  for await (const b of stream) out.push(b.get(v)!.value.split("/").pop()!);
  return out;
}

const t0 = performance.now();
const topics = await column(
  MAIN,
  "SELECT DISTINCT ?topic WHERE { ?topic wdt:P31 wd:Q41719 }",
  "topic",
);
const t1 = performance.now();
const licences = await column(
  MAIN,
  "SELECT DISTINCT ?license WHERE { ?license wdt:P31*/wdt:P279* wd:Q30939938 }",
  "license",
);
const t2 = performance.now();
const values = (xs: string[]) => xs.map((x) => `wd:${x}`).join(" ");
const query = `${PREFIXES}SELECT DISTINCT ?item ?modified WHERE {
  ?item wdt:P6104 wd:Q56241615 ; wdt:P356 ?doi ; schema:dateModified ?modified .
  { ?item wdt:P921 ?topic . VALUES ?topic { ${
  values(topics)
} wd:Q109467185 wd:Q112148709 wd:Q111525751 wd:Q113019190 } }
  UNION
  { ?item wdt:P921 ?topic ; wdt:P275 ?license . VALUES ?license { ${
  values(licences)
} } }
}`;
const items: Record<string, string> = {};
let first: number | undefined;
const t3 = performance.now();
const stream = await engine.queryBindings(query, {
  sources: [{ type: "sparql", value: SCHOLARLY }],
  fetch: plainFetch,
});
for await (const b of stream) {
  first ??= performance.now() - t3;
  items[b.get("item")!.value.split("/").pop()!] = b.get("modified")!.value;
}
const summary = {
  topics: topics.length,
  licences: licences.length,
  topicsMs: Math.round(t1 - t0),
  licencesMs: Math.round(t2 - t1),
  articleQueryBytes: query.length,
  articleFirstMs: Math.round(first ?? -1),
  articleTotalMs: Math.round(performance.now() - t3),
  items: Object.keys(items).length,
};
console.log(summary);
if (args.out) {
  await Deno.writeTextFile(args.out, JSON.stringify({ summary, items }));
}
