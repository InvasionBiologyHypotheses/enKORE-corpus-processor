# Comunica against QLever and the Wikidata Query Service

Pathway D, step c1. Findings from streaming the corpus `entries` query (`config/enkore.yaml`) through
Comunica 4 against QLever's Wikidata endpoint and against the Wikidata Query Service (WDQS). Run on
2026-12-18 from a WSL machine, Deno 2.9.9, `npm:@comunica/query-sparql@4.4.0`. Code is in
`spikes/comunica/`; it is throwaway and not wired into the pipeline.

## Short answer

- **QLever answers the query as written, in about 2.5 s, with data that is seconds old.** It exposes
  `schema:dateModified` (last revision timestamp) and `schema:version` (revision id) on every item.
- **WDQS cannot answer the query as written.** The main endpoint returns 8 items. Scholarly articles
  moved to `query-scholarly.wikidata.org`, but the topic and licence items the query tests stay on
  the main graph, so no single WDQS endpoint can join them. Split into two steps (ids from main,
  articles from scholarly) it reproduces QLever's 13,179 items exactly, in about 28 s.
- **A stable per-item modified datestamp is available** on QLever and both WDQS endpoints and equals the
  item's latest revision timestamp. That is enough for OAI-PMH datestamps and for change tracking.
- **Recommendation:** keep QLever as the primary source, with WDQS (split) as a fallback. Use
  `schema:dateModified` as the record datestamp and `schema:version` to detect change.

## Results

| | QLever | WDQS main | WDQS scholarly | WDQS two-step |
| --- | --- | --- | --- | --- |
| Endpoint | `qlever.dev/api/wikidata` | `query.wikidata.org/sparql` | `query-scholarly.wikidata.org/sparql` | main, then scholarly |
| Items for the unchanged query | 13,179 | 8 | 8,670 | 13,171 (+8 from main = 13,179) |
| First result | 1.9 s | 19.5 s | 1.3 s | 0.6 s (article step) |
| Total | 2.5 s | 19.5 s | 2.5 s | 28.7 s (5.6 + 1.1 s for 636 topics and 205 licences, 21.9 s for the article query) |
| HTTP requests | 1 | 1 | 1 | 3 |
| Result lag behind live edits | seconds | about 2 h at test time | about 1 min | main for ids only |

Comunica forwarded the whole query to the endpoint in a single request on every endpoint, so it adds
no client-side join cost. The streaming API works (`queryBindings`), but both servers send the result
as one JSON document, so "first result" is dominated by server time to first byte, not by Comunica.

### Overlap with the current entries list

The only committed list is `corpus/entries_log1.json`, from the run of 2023-09-21 (9,283 unique
items). `config/enkore.yaml` points at `entries_log2.json`, which does not exist in the checkout.

- 8,870 of the 9,283 are still returned by QLever.
- QLever returns 4,309 items that are not in the 2023 list (13,179 − 8,870).
- The 413 that dropped out still exist but no longer carry `P6104 = Q56241615` (checked three of them
  by hand); they were removed from the project on Wikidata, they are not a QLever gap.
- QLever and the WDQS two-step agree on every item and every datestamp (13,179 of 13,179).
- The 4,509 items QLever has and the scholarly endpoint alone does not: 8 are not typed as scholarly
  article (for example `P31 = Q191067`, article) and live on the main graph, the rest are lost
  because the topic or licence lookup is on the main graph (see below).

### Why the scholarly endpoint alone is not enough

Wikidata's graph split put scholarly articles on their own endpoint. The query tests properties of
other items: `?topic wdt:P31 wd:Q41719` and `?license wdt:P31*/wdt:P279* wd:Q30939938`. Those topic and
licence items are in the main graph, so on the scholarly endpoint only the `VALUES ?topic` branch and
whatever licence items it happens to hold match. Hence 8,670 instead of 13,179.

`split.ts` works around it:

1. Main endpoint: the 636 topic ids (`P31 Q41719`) and 205 licence ids (`P31*/P279* Q30939938`).
2. Scholarly endpoint: the article match with those ids inlined as `VALUES` (an 11 KB query; Comunica
   sends it without trouble).
3. Main endpoint: the original query for the few articles that are not typed as scholarly articles
   (8 now).

The cost is a more complex pipeline and a query that must be kept in sync with the config. A federated
`SERVICE` clause between the two endpoints is possible in principle but not tested here.

## Freshness

Checked three ways on 2026-12-18:

- QLever's newest `schema:dateModified` anywhere was 16:50:34Z, the Wikidata API's newest edit was
  16:50:36Z.
- Six items edited at 16:54:00Z through 16:54:08Z all showed the new datestamp on QLever 20 seconds later.
  WDQS main showed their old datestamps (its update marker said 14:53:36Z, about two hours behind).
  The scholarly endpoint's marker said 16:53:33Z.
- For 34 corpus items (the 15 most recently modified and every 700th after that), `dateModified` from
  QLever equalled the latest revision timestamp from the MediaWiki API for 33. For the 34th the API
  returned no revision in my harness, so it was not compared (no mismatch was seen; cause not chased).

WDQS lag varies, and it returned a 502 on one of my probes, so treat its numbers as a snapshot.

## Per-item modified datestamp

On QLever and both WDQS endpoints, each item has:

- `schema:dateModified`: xsd:dateTime of the latest revision (second resolution, UTC).
- `schema:version`: the revision id, the same as the API's `revid`.

Both are on the item itself (`wd:Q…`), not on a separate document node (QLever's
`Special:EntityData/Q…` nodes carry no triples). Adding `?item schema:dateModified ?modified .` to the
`entries` query cost no measurable time on QLever and 6 s on WDQS main (19.5 s to 25.5 s, the 8-row case).

Caveats for change tracking:

- The datestamp changes on any edit to the item, including edits to statements the record does not use.
  For OAI-PMH that is conservative but safe; compare `schema:version` or a hash of the built record if
  spurious updates matter.
- Deleted or redirected items disappear from the result rather than appearing with a tombstone.
  Deletions have to be detected by diffing against the previous list, which the existing
  `minShare` guard already assumes. Items that stop matching because `P6104` was removed look the same.
- A datestamp is not available for the 413-style dropouts once they no longer match; for OAI-PMH
  deleted records the datestamp has to be the time the pipeline noticed (or the item's last
  `dateModified`, fetched separately).

## Problems met with Comunica on Deno

- With the default `deno run`, `npm:@comunica/query-sparql` failed on load: Deno's cache held only
  `browser-polyfill.js` of `cross-fetch@3.2.0`, so `jsonld-context-parser` could not find
  `node-polyfill.js`. Running with `--node-modules-dir=auto` fixes it.
- Responses were rejected by the JSON parser (`Unexpected "x" at position 0`) with Comunica's default
  `Accept-Encoding: br,gzip,deflate` under Deno 2.9.9. The spike sets `Accept-Encoding: identity` through
  a wrapped `fetch`, which also lets it set a descriptive `User-Agent` (Wikimedia asks for one).
- First run pulls about 150 npm packages. The spike keeps them out of the root import map and lockfile
  (`--no-lock`, inline `npm:` specifiers).

## Running it

```sh
deno run --no-lock --node-modules-dir=auto -A spikes/comunica/stream.ts \
  --endpoint qlever|wdqs|scholarly [--mode plain|modified] [--out file.json]
deno run --no-lock --node-modules-dir=auto -A spikes/comunica/split.ts [--out file.json]
deno run --no-lock --node-modules-dir=auto -A spikes/comunica/compare.ts <dir with the --out files> corpus/entries_log1.json
```

`stream.ts` reads the query from `config/enkore.yaml` through `@enkore/core`; `--mode modified` adds
`?item schema:dateModified ?modified`. `compare.ts` expects `qlever-modified.json` and
`scholarly-modified.json` in the directory.

## Open points

- The query is fixed to the 2026-12-18 data; counts will move as the project edits Wikidata.
- Not measured: sustained load, rate limits, QLever availability over time, the QLever `LIMIT`/size
  behaviour on a much larger query, and the SERVICE-federation option.
- `corpus/` was not touched.
