# Golden-corpus baseline

The exports from before commit 913fbdc ("remove non valid ASCII chars", 25 Feb 2023) are the closest thing to ground truth for the corpus: they carry the text as Wikidata and Crossref delivered it. The baseline is `corpus/processed` at `913fbdc5^` (last touched 6af6bb8, 6 Feb 2023): 7,654 files. The current corpus has 12,477.

Hand fixes in the current corpus are **not** ground truth. Some are editorial (Chinese titles replaced by English ones, `dc:language` changed from `en` to `zh`), so they are kept as an override list (`tests/fixtures/baseline/overrides.json`) instead of being treated as errors. Nothing in `corpus/` was changed.

Regenerate everything (needs a full clone, `git fetch --unshallow`):

```
deno run --allow-read --allow-write --allow-env --allow-run=git,tar scripts/baseline-report.ts \
  --out report.md --overrides tests/fixtures/baseline/overrides.json --fixtures tests/fixtures/baseline
```

`--old-ref` / `--old-dir` pick another baseline; `--json` writes the counts. Classification lives in `packages/core/quality/baseline.ts`; `tests/baseline_test.ts` runs against the committed fixtures (`tests/fixtures/baseline/*.old.xml` and `*.current.xml`, plus `manifest.json`).

## Differences by category

- **Data lost by the "_" substitution**: 188 field values in 181 records (50 titles, 18 creators, 120 descriptions). Mostly no-break spaces, accented letters and symbols turned into `_`, e.g. `Aedes_mosquitoes`, `Cichlidae),_an`. One value had the characters dropped instead (`dropped`). These are the cases the current cleaner (#88) now keeps; the fixtures check that the old text cleans into a valid record without losing letters. The count is a lower bound: values that also changed in some other way fall under `other`.
- **Editorial overrides**: 29 entries in `overrides.json`. Six Chinese values replaced by English text (5 titles, 1 description), with `dc:language` changed from `en` to `zh` on three of them, plus about 20 hand edits to titles, `dc:type` and similar that are real content changes (e.g. taxon names that were missing upstream and were added by hand, `Aster­lanceolatus` fixed, `text` vs `journal article`). Creators such as `Tian-Yin, 胡天印/HU` shortened to `胡天印` are counted under `other` (not in the override list).
- **Markup**: 115 values are identical in both but would still be changed by the cleaner (escaped `<i>`, `<sub>`, entities, double spaces), mostly titles (94). 1,076 old descriptions carry JATS or HTML tags that the current pipeline strips (`restored-or-cleaned`); that is an intended pipeline change, not a loss.
- **Other**: 1,002 values. The largest groups: descriptions that now start with a glued `Abstract` (`AbstractBiological ...`, 301 here, 576 in the whole current corpus; the cleaner only strips the heading when whitespace follows it), trailing dots added to or removed from titles and creators (upstream Wikidata edits), publisher or subject case changes, and `dc:rights` changes.
- **Pipeline changes, not errors**: a `scholia` identifier added in about 7,100 records, extra `dc:subject` values, `dc:rights` dropped in 2,805 records and `dc:description` in 916. Both are intended: since 9 Feb 2023 (d07051a9) `dc:rights` and the abstract are only written for Creative Commons licenses, and none of the 2,805 had a CC license in the 2023 export (they were publisher TDM licenses such as Elsevier, Springer and Wiley). The glued `Abstract` heading is fixed in the cleaner (#104).
- **Emptied since the baseline** (#103): 503 records that had content in 2023 are zero-byte tombstones now (500 journal articles). Five were empty in 2023 as well. Not a pipeline fault: a run that pulls the entry list blanks every record whose item is not in it, and these items stopped matching the entry query because of edits on Wikidata. Checked against QLever on 2026-12-19 (`scripts/emptied-report.ts`, facts in `tests/fixtures/baseline/emptied.json`, classification in `packages/core/quality/emptied.ts`):
  - 371 left WikiProject Invasion Biology (P6104). Tombstone is right.
  - 10 lost their DOI. Tombstone is right.
  - 99 are still in the project but have no topic (P921) any more. Worth a look on Wikidata; if the topic was removed by mistake, adding it brings the record back.
  - 4 have a DOI and a topic, but none the query accepts and no Creative Commons licence.
  - 19 match the query again. The next real run writes them back, nothing to change in the code.
  - 170 were already blank in March 2023, before the Sep 2023 entry list. The other 333 were in `corpus/reduced_entries.json` (Sep 2023), so the claim that none was in any entries file was wrong: they were emptied by the Dec 2023 and Jan/Feb 2024 runs, whose live pulls (not committed) no longer returned them.

## Numbers (generated)

Old exports: 913fbdc5^ (7654 files). Current: corpus/processed (12477 files).

## Records

| What | Records |
| --- | --- |
| Compared (non-empty in both) | 7146 |
| Empty now, non-empty in the old export | 503 |
| Empty in the old export | 5 |
| In the old export, file gone now | 0 |
| New since the old export | 4823 |

## Field values, by category

| Category | Values | Records |
| --- | --- | --- |
| same | 78184 |  |
| same-needs-cleaning | 115 | 102 |
| underscore | 188 | 181 |
| dropped | 1 | 1 |
| restored-or-cleaned | 1076 | 1075 |
| editorial-candidate | 6 | 6 |
| other | 1002 | 926 |

## By field

| Field | same | same-needs-cleaning | underscore | dropped | restored-or-cleaned | editorial-candidate | other |
| --- | --- | --- | --- | --- | --- | --- | --- |
| dc:creator | 34686 | 14 | 18 | 0 | 0 | 0 | 92 |
| dc:date | 7145 | 0 | 0 | 0 | 0 | 0 | 0 |
| dc:description | 925 | 3 | 120 | 1 | 1075 | 1 | 677 |
| dc:language | 6415 | 0 | 0 | 0 | 0 | 0 | 3 |
| dc:publisher | 7096 | 1 | 0 | 0 | 0 | 0 | 21 |
| dc:rights | 3432 | 0 | 0 | 0 | 0 | 0 | 49 |
| dc:subject | 4455 | 3 | 0 | 0 | 0 | 0 | 48 |
| dc:title | 6887 | 94 | 50 | 0 | 1 | 5 | 109 |
| dc:type | 7143 | 0 | 0 | 0 | 0 | 0 | 3 |

## Fields whose value count changed

| Change | Records |
| --- | --- |
| dc:identifier: 2 -> 3 | 5836 |
| dc:rights: 1 -> 0 | 2805 |
| dc:identifier: 3 -> 4 | 1309 |
| dc:description: 1 -> 0 | 916 |
| dc:subject: 4 -> 5 | 625 |
| dc:subject: 3 -> 4 | 536 |
| dc:subject: 5 -> 6 | 436 |
| dc:subject: 4 -> 6 | 380 |
| dc:subject: 3 -> 5 | 376 |
| dc:subject: 5 -> 7 | 297 |
| dc:subject: 2 -> 4 | 249 |
| dc:subject: 6 -> 7 | 228 |
| dc:subject: 2 -> 3 | 221 |
| dc:subject: 1 -> 2 | 203 |
| dc:subject: 4 -> 7 | 158 |

