import { assert, assertEquals } from "@std/assert";
import { diffSnapshot, FileRecordStore, Snapshot, SnapshotRecordStore } from "@enkore/store";

Deno.test("diffSnapshot sorts items into added, kept, deleted, revived and still deleted", () => {
  const previous = new Map<string, "live" | "deleted">([
    ["Q1", "live"],
    ["Q2", "live"],
    ["Q3", "deleted"],
    ["Q4", "deleted"],
  ]);
  const diff = diffSnapshot(previous, new Set(["Q1", "Q3", "Q5"]));
  assertEquals(diff, { added: ["Q5"], kept: ["Q1"], deleted: ["Q2"], revived: ["Q3"], stillDeleted: ["Q4"] });
});

async function setup() {
  const dir = (await Deno.makeTempDir({ prefix: "snap-test-" })) + "/";
  const files = new FileRecordStore(dir, `${dir}no-template.txt`);
  const snapshot = new Snapshot(":memory:");
  return { dir, files, snapshot, store: new SnapshotRecordStore(files, snapshot) };
}
const size = async (dir: string, qid: string) => (await Deno.stat(`${dir}wikidata-${qid}.xml`)).size;

Deno.test("only records that left the entries become tombstones, and only once", async () => {
  const { dir, store, snapshot } = await setup();
  await store.save("Q1", "<a/>");
  await store.save("Q2", "<b/>");
  const first = await store.prune(new Set(["Q1"]));
  assertEquals(first.emptied, ["wikidata-Q2.xml"]);
  assertEquals(await size(dir, "Q2"), 0);
  const stamp = snapshot.get("Q2")!.changedAt;

  const second = await store.prune(new Set(["Q1"]));
  assertEquals([second.emptied, second.alreadyEmpty, second.kept], [[], 1, 1]);
  assertEquals(snapshot.get("Q2")!.changedAt, stamp);
});

Deno.test("a deleted record that returns is live again with a new datestamp", async () => {
  const { dir, store, snapshot } = await setup();
  await store.save("Q1", "<a/>");
  await store.prune(new Set());
  assertEquals(snapshot.get("Q1")!.state, "deleted");
  await store.save("Q1", "<a/>");
  assertEquals(snapshot.get("Q1")!.state, "live");
  assertEquals(await Deno.readTextFile(`${dir}wikidata-Q1.xml`), "<a/>");
});

Deno.test("records on disk are taken over on the first use without being re-dated", async () => {
  const dir = (await Deno.makeTempDir({ prefix: "snap-seed-" })) + "/";
  const files = new FileRecordStore(dir, `${dir}no-template.txt`);
  await files.save("Q1", "<a/>");
  await files.save("Q2", "");
  const old = new Date("2024-01-02T03:04:05Z");
  await Deno.utime(`${dir}wikidata-Q1.xml`, old, old);

  const snapshot = new Snapshot(":memory:");
  const store = new SnapshotRecordStore(files, snapshot);
  await store.save("Q1", "<a/>");
  assertEquals(snapshot.size(), 2);
  assertEquals(snapshot.get("Q2")!.state, "deleted");
  assertEquals((await Deno.stat(`${dir}wikidata-Q1.xml`)).mtime!.getTime(), old.getTime());
  const before = snapshot.get("Q1")!.changedAt;
  await store.save("Q1", "<a/>");
  assertEquals(snapshot.get("Q1")!.changedAt, before);
  // the hash is noted without moving the datestamp
  assert(snapshot.get("Q1")!.hash.length === 64);
});

Deno.test("changedSince lists what an incremental harvest needs", () => {
  const snapshot = new Snapshot(":memory:");
  snapshot.markLive("Q1", "h1", new Date("2026-01-01T00:00:00Z"));
  snapshot.markLive("Q2", "h2", new Date("2026-02-01T00:00:00Z"));
  snapshot.markDeleted("Q1", new Date("2026-03-01T00:00:00Z"));
  assertEquals(snapshot.changedSince("2026-02-01T00:00:00Z").map((r) => [r.qid, r.state]), [["Q2", "live"], ["Q1", "deleted"]]);
});
