# HiK Processor (Hi Knowledge Data Processor)

A containerisable pipeline that turns Wikibase records into OAI-PMH records and other formats. The `enKORE` project (config/enkore.yaml, corpus/) is its first use. Repository folder and URLs still say enKORE-corpus-processor until the repo is renamed.


## Dependencies

git clone this repo:

`git clone https://github.com/InvasionBiologyHypotheses/enKORE-corpus-processor.git`

install Deno 2 - see https://docs.deno.com/runtime/getting_started/installation/

## Running locally

To run the corpus locally, clone this repo, install deno and run:

`deno task process`

There are various flags that can be used to control the processor.

`deno run --allow-read --allow-write --allow-net --allow-env ./packages/cli/main.ts -f ./corpus/entries.json`

Flags (see `packages/core/settings.ts`): `-p false` reads the entries from `-f <file>` instead of pulling them, `-i "<url>|<url>"` processes just those items, `-s`/`-o`/`-d` set the batch size, first item and rest between batches (ms), `--prune` blanks the records that are not in the entries even when not pulling, and `--cron "<expr>"` repeats the run on a schedule (cron expression with seconds). Set `USER_AGENT` in `.env` to add contact details to every request.

### Configuration from the environment

- `HIK_CONFIG` and `HIK_PROJECT` choose the config file and project (the `--config` and `--project` flags win).
- Any string in the config can use `${VAR}` or `${VAR:-default}`, and `$${` writes a literal `${`. A variable that is unset and has no default stops the run and lists every such value by its path. Keep secrets such as access tokens in the environment, not in the file.

Run the tests with `deno task test` and type-check with `deno task check`.

## How the code is organised

The pipeline is TypeScript, run directly by Deno. Each step is a module that knows nothing about the others; `packages/cli/controller.ts` calls them in order.

| Module | Issue | What it does |
| --- | --- | --- |
| `packages/cli/controller.ts` | #24 | Orders the steps of a run and owns its state (flags, metrics, run logs). |
| `packages/core/settings.ts` | #24 | Settings (SPARQL query, services, paths, pacing) and command-line flags. |
| `packages/core/entries/fetcher.ts` | #25 | Gets the entries from the SPARQL endpoint or a saved file, checks and de-duplicates them. |
| `packages/core/sources/` | #26 | One module per metadata source (Wikidata through citation.js, Crossref, abstracts); `mod.ts` gathers them. |
| `packages/core/processor/` | #28 | Turns what the sources returned into one standard `RecordMetadata`, then runs the export, checks and save for each item. |
| `packages/core/exporter/` | #30 | `RecordMetadata` to oai_dc XML; `textclean.ts` cleans every value. |
| `packages/core/quality/` | #88 | Record validation and the flags report. |
| `packages/store/file-store.ts` | #27 | Records on the file system (`RecordStore`), deleted-record markers and pruning. |
| `packages/core/logger.ts` | #29 | Scoped log messages, run counters (`Metrics`) and the text logs in `logs/`. |
| `packages/core/report.ts` | #29 | `logs/report.html`, built from the numbers of the run. |
| `packages/cli/scheduler.ts` | #24 | Runs a job once or on a cron schedule. |

Types shared by the modules are in `packages/core/types.ts`.

## Wiki-manual
https://github.com/InvasionBiologyHypotheses/enKORE-corpus-processor/wiki

## Cleaning, validation and flags

Every field value is cleaned before the record is built (`packages/core/exporter/textclean.ts`): HTML entities are decoded to UTF-8, inline HTML/JATS/MathML tags are stripped (keeping their text), UTF-8 that was read as Latin-1 is repaired where that is unambiguous, text is normalised to NFC, characters XML forbids are removed and whitespace is collapsed. Characters outside ASCII are kept.

Each record is then validated (`packages/core/quality/validate.ts`): well-formed XML, the oai_dc schema, and a title, an identifier and at least one creator or date. A record that is not well formed or breaks the schema is not written, and the previous file is kept.

Anything that can't be fixed reliably (likely mojibake, unknown entities or markup, replacement characters, missing fields, invalid records) goes into `logs/flags.json` with the Q-id, field, rule and a snippet. The counts are printed at the end of a run and added to the GitHub job summary, with a warning if the total went up since the last run.

Zero-byte files in `corpus/processed/` are deletion markers for the OAI-PMH server. Validation skips them and they are not flagged.

Tests: `deno task test`. Schema check with xmllint: `scripts/xsd-validate.sh [files or directories]` (uses the local copies in `schemas/`).

## Configuration

Settings (sources, outputs, endpoints, schedules, processing) live in [`config/enkore.yaml`](config/enkore.yaml), validated by `@hik/core` (`packages/core/config`). The file can hold several project setups under `projects:`. YAML is the documented format; `.json` and `.toml` files with the same structure work too.

```
deno task process --config my-setup.yaml --project other
```

Without `--config` the shipped default is used, which reproduces the previous built-in settings. Invalid files fail with every problem listed together with its path, e.g. `projects.enkore.sources.entries.minShare: expected a number between 0 and 1, got 5`.

## Packages

The code is a Deno workspace: `packages/core` (pipeline steps, settings, config system), `packages/store` (record stores: files now, SQLite next), `packages/cli` (entry point, controller, scheduler). `packages/oai`, `server` and `ui` are still skeletons.
