# Management API (read-only, v1)

The contract between `packages/server` and the UI in `packages/ui/app`. JSON, under `/api`, GET only.

| Request | Answer |
| --- | --- |
| `/api/status` | `{ repositoryName, records: { total, live, deleted }, earliest, latest }` (times to the second, `null` when empty) |
| `/api/records?state=live\|deleted&q=Q12&after=<qid>&limit=50` | `{ records: [{ qid, identifier, state, datestamp }], next }`; `q` matches Q-ids that start with it; `next` is the `after` of the next page, `null` on the last; `limit` 1-200, default 50 |
| `/api/records/<qid>` | `{ qid, identifier, state, datestamp, hash, xml? }`; `xml` is missing for a deleted record; 404 when unknown |

Records are ordered by Q-id number. Types: `packages/ui/app/src/lib/api.ts`.

## Running the UI

- Build: `cd packages/ui/app && npm ci && npm run build` (output `app/build/`, a static single-page app with a manifest and a service worker, so it can be installed and opens offline).
- Develop: `npm run dev` proxies `/api` to `deno task serve` on port 8080.
