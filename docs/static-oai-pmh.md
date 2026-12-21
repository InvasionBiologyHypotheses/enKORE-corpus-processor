# Static output for simple-oai-pmh

The pipeline writes one XML file per record, which is the layout of
[simple-oai-pmh](https://github.com/opencultureconsulting/simple-oai-pmh) (and of any server that
serves records from a directory):

| simple-oai-pmh | enKORE |
| --- | --- |
| directory name = `metadataPrefix` | the directory in `outputs.processed` (e.g. `./corpus/oai/oai_dc/`) |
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
