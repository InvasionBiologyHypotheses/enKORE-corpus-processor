# OAI-PMH server

`deno task serve` answers OAI-PMH 2.0 requests from the snapshot (SQLite, see `static-oai-pmh.md`) and the
record files, so it needs `outputs.snapshot` in the config and a pipeline run that filled it.

```
deno task serve --port 8080 --base-url https://example.org/oai --admin-email you@example.org
```

Flags: `--host` (default 127.0.0.1; put a reverse proxy in front), `--port`, `--snapshot`, `--dir` (record
files, default `outputs.processed`), `--base-url`, `--admin-email` (or `ADMIN_EMAIL`), `--name`, `--page-size`.

- Identifier = file name without `.xml`, e.g. `wikidata-Q100233387`, the same as with simple-oai-pmh.
- Datestamp = when the record last changed in the snapshot, to the second, so `from`/`until` give incremental
  harvests (`Snapshot.page`). Deleted records are listed with `<header status="deleted">` (persistent).
- Resumption tokens are stateless: the cursor (datestamp, identifier) is inside the token.
- One format, `oai_dc`. Sets are not supported (`noSetHierarchy`).
- Layers: `@enkore/oai` is the protocol (pure, over an `OaiRepository`), `@enkore/server` adapts the snapshot and
  serves HTTP.

## Management API and UI

`deno task serve --ui packages/ui/app/build` also serves the read-only UI (build it with `npm ci && npm run build` in
`packages/ui/app`) and the JSON API under `/api` (contract: `management-api.md`). A request with a `verb` parameter
is always OAI-PMH, so the same address works as the OAI base URL.
