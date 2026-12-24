# Static output for simple-oai-pmh

The pipeline writes one XML file per record, which is the layout of
[simple-oai-pmh](https://github.com/opencultureconsulting/simple-oai-pmh) (and of any server that
serves records from a directory):

| simple-oai-pmh | HiK Processor |
| --- | --- |
| directory name = `metadataPrefix` | the directory in `outputs.processed` (e.g. `./corpus/oai_pmh/oai_dc/`) |
| file name = `identifier` | `wikidata-<Q-id>.xml`, so the identifier is `wikidata-<Q-id>` |
| file modification time = datestamp | the time the content last changed |
| 0-byte file = deleted record | records that left the entries, see `outputs.deletedTemplate` |

To serve the corpus, point `outputs.processed` at `<dataDirectory>/oai_dc/` and `$config['dataDirectory']`
of simple-oai-pmh at `<dataDirectory>`.

## Datestamps stay stable

The file store (`packages/store/file-store.ts`) only touches a file when it has to:

- a record whose XML is identical to the file on disk is not rewritten;
- a record that is already a tombstone is not rewritten when it is pruned again.

Harvesters that ask for `from=<last harvest>` therefore get the records that changed, and deletions
once, on the day they happened.

## Exact deletions with a snapshot (optional)

Without a snapshot, a full run turns every record that is not in the entries into a tombstone by
scanning the directory. With `outputs.snapshot: ./corpus/snapshot.sqlite` (SQLite, no extra install)
the store keeps a table of records (`qid`, `live`/`deleted`, content hash, datestamp) and compares it
with the entries of the run (`diffSnapshot` in `packages/store/snapshot.ts`):

| in the snapshot | in the entries | result |
| --- | --- | --- |
| not known | yes | added, saved as usual |
| live | yes | kept |
| live | no | tombstone, once, datestamp = now |
| deleted | yes | revived, saved again |
| deleted | no | nothing to do, keeps its deletion datestamp |

On first use the snapshot takes over the records already on disk without re-dating them.
`Snapshot.changedSince(time)` lists what changed since a time; the DB-backed OAI-PMH server will use it
for incremental harvesting. The snapshot file is a cache of what is on disk and can be rebuilt by deleting it.
