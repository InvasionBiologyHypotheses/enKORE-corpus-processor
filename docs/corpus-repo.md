# The corpus as its own repository

The records live in a separate, public git repository,
[enKORE-corpus](https://github.com/InvasionBiologyHypotheses/enKORE-corpus), so that the processor and
other writers (editors, other tools) can update the data independently. This page describes the
processor's side. Clone that repository to `./corpus` (it is git-ignored here) or point
`corpus.dir` / `HIK_CORPUS_DIR` at a checkout elsewhere. Records are in `oai_pmh/oai_dc/`; the entry
lists and the tombstone template are at its root. The earlier history of `corpus/` stays in this
repository's git history. The processor's own test lists are in `tests/fixtures/entries/`.

CI: the test workflow checks the corpus repository out into `corpus/` (the "emptied records" test
and the schema check read it; the test is skipped when there is no checkout). The processor workflow
needs a secret `CORPUS_TOKEN` with write access to the corpus repository; it opens the update PR there.

## Where the corpus is

`corpus.dir` in the config (default `./corpus`) is a checkout of the corpus repository. Paths in
`outputs` and `sources.entries.file` write `{corpus}` for it, e.g. `"{corpus}/processed/"`. The
environment variable `HIK_CORPUS_DIR` (formerly `ENKORE_CORPUS_DIR`, still read) overrides `corpus.dir`, which is how a container or CI
points the processor at a mounted checkout without editing the config.

## What happens after a run: `corpus.publish.mode`

| mode     | does                                                                                   |
| -------- | -------------------------------------------------------------------------------------- |
| `none`   | nothing (default)                                                                      |
| `commit` | one commit in `corpus.dir`; nothing if no file changed                                 |
| `push`   | commit, `git pull --rebase` the remote branch, push to `branch`                        |
| `pr`     | commit on `branch` (default `corpus-update`), push it, open a pull request into `base` |

`push` and `pr` read an access token from the environment variable named in `tokenEnv`. The token
is sent as an HTTP header for the git call and a bearer token for the GitHub API; it is never
written to the config, the remote URL or the logs. `pr` needs `repository: owner/name`.
Start with `pr` (the changes are reviewed); `push` is for when you trust the run.

Commit message convention, so the history of the corpus stays readable:

```
corpus: update 2026-12-22 (12 new, 340 changed, 5 tombstoned)

Source: wikidata
Processor-Version: <git revision of the processor>
Items-Processed: 13179
```

`tombstoned` counts files that are now zero bytes. Other writers (editors) are free to use their own
messages; the files are one per record, so two writers only collide when they edit the same record.

## Other publishers

Publishers are looked up by `mode` in `packages/cli/publish.ts`. `registerPublisher(name, fn)` adds
one (an upload, a webhook, a different output format step) without touching the controller.
