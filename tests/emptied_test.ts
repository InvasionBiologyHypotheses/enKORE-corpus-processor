// #103: the 503 records that had content in the 2023 baseline and are blank now.
// tests/fixtures/baseline/emptied.json holds what Wikidata (via QLever) said about each
// of them on 2026-12-19, plus whether each was in the Sep 2023 entry list (corpus/reduced_entries.json).
// scripts/emptied-report.ts gathers the Wikidata facts again (it does not add inSep2023List).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
  classifyEmptied,
  type EmptiedReason,
  type ItemFacts,
} from "@hik/core";

const fixture = JSON.parse(
  readFileSync(
    new URL("./fixtures/baseline/emptied.json", import.meta.url),
    "utf8",
  ),
) as { records: (ItemFacts & { qid: string; inSep2023List: boolean })[] };

test("classifyEmptied names the reason in order of what was lost", () => {
  const base = { inProject: true, dois: 1, hasTopic: true, inQuery: false };
  assert.equal(classifyEmptied({ ...base, inQuery: true }), "matches-again");
  assert.equal(classifyEmptied({ ...base, inProject: false }), "left-project");
  assert.equal(classifyEmptied({ ...base, dois: 0 }), "lost-doi");
  assert.equal(classifyEmptied({ ...base, hasTopic: false }), "lost-topic");
  assert.equal(classifyEmptied(base), "topic-not-accepted");
});

test("the 503 emptied records, by what Wikidata says about them now", () => {
  const counts: Record<string, number> = {};
  for (const r of fixture.records) {
    const reason = classifyEmptied(r);
    counts[reason] = (counts[reason] ?? 0) + 1;
  }
  assert.equal(fixture.records.length, 503);
  const expected: Record<EmptiedReason, number> = {
    "matches-again": 19,
    "left-project": 371,
    "lost-doi": 10,
    "lost-topic": 99,
    "topic-not-accepted": 4,
  };
  assert.deepEqual(counts, expected);
});

// Needs a checkout of the corpus repository at ./corpus (CI checks it out; see docs/corpus-repo.md).
const corpusDir = new URL("../corpus/oai_pmh/oai_dc/", import.meta.url);
test("every emptied record has a baseline export (blank unless it matches again), and 333 were in the Sep 2023 entry list", { skip: !existsSync(corpusDir) && "no corpus checkout at ./corpus" }, () => {
  const dir = corpusDir;
  for (const r of fixture.records) {
    const f = new URL(`wikidata-${r.qid}.xml`, dir);
    assert.ok(existsSync(f), `${r.qid} has no file`);
    // The ones that match the query again are written back by a run; the rest stay blank.
    if (r.inQuery) {
      assert.ok(statSync(f).size > 0, `${r.qid} matches again but is blank`);
    } else {
      assert.equal(statSync(f).size, 0, `${r.qid} is not a tombstone`);
    }
  }
  assert.equal(fixture.records.filter((r) => r.inSep2023List).length, 333);
});
