// deno-lint-ignore-file no-import-prefix -- throwaway spike; keeps Comunica out of the root import map
/**
 * Spike (Pathway D, step c1): streams the corpus `entries` SPARQL query through Comunica against
 * a SPARQL endpoint and reports counts and timings. Not part of the pipeline.
 *
 *   deno run --no-lock -A spikes/comunica/stream.ts --endpoint qlever|wdqs [--mode plain|modified] [--out file]
 *
 * "plain" runs the query from config/enkore.yaml unchanged. "modified" adds ?modified (the
 * schema:dateModified of the item's entity document) for the same item set.
 */
import { QueryEngine } from "npm:@comunica/query-sparql@4.4.0";
import { parseArgs } from "jsr:@std/cli@1.0.32/parse-args";
import { loadConfig, selectProject } from "@enkore/core";

const ENDPOINTS = {
  qlever: "https://qlever.dev/api/wikidata",
  wdqs: "https://query.wikidata.org/sparql",
  // Since the 2025 graph split, scholarly articles live only on this one.
  scholarly: "https://query-scholarly.wikidata.org/sparql",
} as const;

const args = parseArgs(Deno.args, {
  string: ["endpoint", "mode", "out", "config"],
  default: {
    endpoint: "qlever",
    mode: "plain",
    config: "config/enkore.yaml",
  },
});
const url = ENDPOINTS[args.endpoint as keyof typeof ENDPOINTS];
if (!url) throw new Error(`unknown endpoint ${args.endpoint}`);

const config = await loadConfig(args.config);
const { project } = selectProject(config);
const base = project.sources.entries.query;

/** Adds the modified datestamp (schema:dateModified on the item, on all three endpoints). */
function withModified(query: string): string {
  const pattern = "?item schema:dateModified ?modified .";
  return query
    .replace("SELECT DISTINCT ?item", "SELECT DISTINCT ?item ?modified")
    .replace(/\}\s*$/, `  ${pattern}\n}`)
    .replace("PREFIX wd:", "PREFIX schema: <http://schema.org/>\nPREFIX wd:");
}
const query = args.mode === "modified" ? withModified(base) : base;

const requests: { url: string; status: number; ms: number }[] = [];
const loggingFetch: typeof fetch = async (input, init) => {
  const t = performance.now();
  const headers = new Headers(init?.headers);
  headers.set("User-Agent", "enKORE-spike/0.1 (steph@bootsa.net)");
  // Under Deno 2.9 Comunica fails to parse the br/gzip response ("Unexpected x"), so ask for plain.
  headers.set("Accept-Encoding", "identity");
  const res = await fetch(input, { ...init, headers });
  requests.push({
    url: String(input instanceof Request ? input.url : input).slice(0, 120),
    status: res.status,
    ms: Math.round(performance.now() - t),
  });
  return res;
};

const engine = new QueryEngine();
const t0 = performance.now();
let first: number | undefined;
const items = new Map<string, string | null>();
const stream = await engine.queryBindings(query, {
  sources: [{ type: "sparql", value: url }],
  fetch: loggingFetch,
});
let rows = 0;
for await (const b of stream) {
  first ??= performance.now() - t0;
  rows++;
  items.set(
    b.get("item")!.value.split("/").pop()!,
    b.get("modified")?.value ?? null,
  );
}
const total = performance.now() - t0;

const summary = {
  endpoint: args.endpoint,
  mode: args.mode,
  rows,
  uniqueItems: items.size,
  firstResultMs: Math.round(first ?? -1),
  totalMs: Math.round(total),
  httpRequests: requests.length,
  requests: requests.slice(0, 5),
};
console.log(JSON.stringify(summary, null, 2));
if (args.out) {
  await Deno.writeTextFile(
    args.out,
    JSON.stringify({ summary, items: Object.fromEntries(items) }),
  );
}
