import { assertEquals } from "@std/assert";
import { Snapshot } from "@enkore/store";
import { apiHandler, staticHandler } from "../packages/server/mod.ts";

async function setup() {
  const dir = (await Deno.makeTempDir({ prefix: "api-test-" })) + "/";
  const snapshot = new Snapshot(":memory:");
  snapshot.markLive("Q2", "h", new Date("2026-01-02T00:00:00Z"));
  snapshot.markLive("Q10", "h", new Date("2026-01-03T00:00:00Z"));
  snapshot.markLive("Q100", "h", new Date("2026-01-04T00:00:00Z"));
  snapshot.markDeleted("Q3", new Date("2026-01-05T00:00:00Z"));
  await Deno.writeTextFile(`${dir}wikidata-Q2.xml`, "<a/>");
  const api = apiHandler(snapshot, dir, "Test");
  const get = async (path: string) => {
    const res = (await api(new Request(`http://x${path}`)))!;
    return { status: res.status, body: await res.json() };
  };
  return { get, api };
}

Deno.test("status counts records by state", async () => {
  const { get } = await setup();
  const { status, body } = await get("/api/status");
  assertEquals(status, 200);
  assertEquals(body, {
    repositoryName: "Test",
    records: { total: 4, live: 3, deleted: 1 },
    earliest: "2026-01-02T00:00:00Z",
    latest: "2026-01-05T00:00:00Z",
  });
});

Deno.test("records are ordered by Q-id number and page with a cursor", async () => {
  const { get } = await setup();
  const first = (await get("/api/records?limit=2")).body;
  assertEquals(first.records.map((r: { qid: string }) => r.qid), ["Q2", "Q3"]);
  assertEquals(first.next, "Q3");
  const second = (await get("/api/records?limit=2&after=Q3")).body;
  assertEquals(second.records.map((r: { qid: string }) => r.qid), ["Q10", "Q100"]);
  assertEquals(second.next, null);
  assertEquals(first.records[0], { qid: "Q2", identifier: "wikidata-Q2", state: "live", datestamp: "2026-01-02T00:00:00Z" });
});

Deno.test("records can be filtered by state and Q-id prefix", async () => {
  const { get } = await setup();
  assertEquals((await get("/api/records?state=deleted")).body.records.map((r: { qid: string }) => r.qid), ["Q3"]);
  assertEquals((await get("/api/records?q=q10")).body.records.map((r: { qid: string }) => r.qid), ["Q10", "Q100"]);
  assertEquals((await get("/api/records?q=Q99")).body.records, []);
  assertEquals((await get("/api/records?state=bogus")).status, 400);
  assertEquals((await get("/api/records?q=abc")).status, 400);
  assertEquals((await get("/api/records?after=x")).status, 400);
});

Deno.test("one record: XML for live, none for deleted, 404 when unknown", async () => {
  const { get } = await setup();
  const live = (await get("/api/records/Q2")).body;
  assertEquals([live.state, live.xml, live.hash], ["live", "<a/>", "h"]);
  const gone = (await get("/api/records/Q3")).body;
  assertEquals(gone.state, "deleted");
  assertEquals("xml" in gone, false);
  assertEquals((await get("/api/records/Q404")).status, 404);
  assertEquals((await get("/api/nope")).status, 404);
});

Deno.test("the API only answers GET under /api", async () => {
  const { api } = await setup();
  assertEquals(await api(new Request("http://x/?verb=Identify")), undefined);
  assertEquals((await api(new Request("http://x/api/status", { method: "POST" })))!.status, 405);
});

Deno.test("the UI handler serves files, falls back to index.html and stays inside its folder", async () => {
  const root = (await Deno.makeTempDir({ prefix: "ui-test-" })) + "/";
  await Deno.writeTextFile(`${root}index.html`, "<h1>app</h1>");
  await Deno.writeTextFile(`${root}app.js`, "1");
  const ui = staticHandler(root);
  const text = async (path: string) => {
    const res = await ui(new Request(`http://x${path}`));
    return [res.status, res.headers.get("content-type"), await res.text()];
  };
  assertEquals(await text("/"), [200, "text/html; charset=utf-8", "<h1>app</h1>"]);
  assertEquals((await text("/app.js"))[1], "text/javascript; charset=utf-8");
  assertEquals((await text("/records/Q1"))[2], "<h1>app</h1>");
  assertEquals((await text("/../../etc/passwd"))[2], "<h1>app</h1>");
  assertEquals((await text("/%2e%2e/%2e%2e/etc/passwd"))[2], "<h1>app</h1>");
});
