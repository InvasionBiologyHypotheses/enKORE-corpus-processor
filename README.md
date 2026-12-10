# enKORE-corpus-processor

## Dependencies

git clone this repo:

`git clone https://github.com/InvasionBiologyHypotheses/enKORE-corpus-processor.git`

install Deno 2 - see https://docs.deno.com/runtime/getting_started/installation/

## Running locally

To run the corpus locally, clone this repo, install deno and run:

`deno task process`

There are various flags that can be used to control the processor.

`deno run --allow-read --allow-write --allow-net --allow-env ./process.js -f ./corpus/entries.json`

Run the tests with `deno task test`.

## Wiki-manual
https://github.com/InvasionBiologyHypotheses/enKORE-corpus-processor/wiki

## Cleaning, validation and flags

Every field value is cleaned before the record is built (`lib/textclean.js`): HTML entities are decoded to UTF-8, inline HTML/JATS/MathML tags are stripped (keeping their text), UTF-8 that was read as Latin-1 is repaired where that is unambiguous, text is normalised to NFC, characters XML forbids are removed and whitespace is collapsed. Characters outside ASCII are kept.

Each record is then validated (`lib/recordvalidate.js`): well-formed XML, the oai_dc schema, and a title, an identifier and at least one creator or date. A record that is not well formed or breaks the schema is not written, and the previous file is kept.

Anything that can't be fixed reliably (likely mojibake, unknown entities or markup, replacement characters, missing fields, invalid records) goes into `logs/flags.json` with the Q-id, field, rule and a snippet. The counts are printed at the end of a run and added to the GitHub job summary, with a warning if the total went up since the last run.

Zero-byte files in `corpus/processed/` are deletion markers for the OAI-PMH server. Validation skips them and they are not flagged.

Tests: `deno task test`. Schema check with xmllint: `scripts/xsd-validate.sh [files or directories]` (uses the local copies in `schemas/`).
