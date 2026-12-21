import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { handleOai, type RepositoryInfo } from "@enkore/oai";
import { Snapshot } from "@enkore/store";
import { oaiHandler, SnapshotRepository } from "../packages/server/mod.ts";

const info: RepositoryInfo = { repositoryName: "Test", baseURL: "http://x/oai", adminEmail: "a@b.c", pageSize: 2 };
const NOW = new Date("2026-06-01T00:00:00Z");

async function setup() {
  const dir = (await Deno.makeTempDir({ prefix: "oai-test-" })) + "/";
  const snapshot = new Snapshot(":memory:");
  for (const [qid, state, at] of [
    ["Q1", "live", "2026-01-01T00:00:00.500Z"],
    ["Q2", "live", "2026-01-02T00:00:00.000Z"],
    ["Q3", "deleted", "2026-01-03T00:00:00.000Z"],
    ["Q4", "live", "2026-01-03T00:00:00.900Z"],
    ["Q5", "live", "2026-02-01T00:00:00.000Z"],
  ] as const) {
    if (state === "live") {
      snapshot.markLive(qid, "h", new Date(at));
      await Deno.writeTextFile(`${dir}wikidata-${qid}.xml`, `<?xml version="1.0"?>\n<oai_dc:dc xmlns:oai_dc="x"><title>${qid}</title></oai_dc:dc>`);
    } else snapshot.markDeleted(qid, new Date(at));
  }
  const repo = new SnapshotRepository(snapshot, dir);
  const ask = (q: string) => handleOai(new URLSearchParams(q), repo, info, NOW);
  return { ask, repo, dir };
}

Deno.test("Identify reports the earliest datestamp and persistent deletions", async () => {
  const { ask } = await setup();
  const xml = await ask("verb=Identify");
  assertStringIncludes(xml, "<earliestDatestamp>2026-01-01T00:00:00Z</earliestDatestamp>");
  assertStringIncludes(xml, "<deletedRecord>persistent</deletedRecord>");
  assertStringIncludes(xml, "<responseDate>2026-06-01T00:00:00Z</responseDate>");
});

Deno.test("GetRecord returns metadata without the XML declaration; a tombstone has a deleted header", async () => {
  const { ask } = await setup();
  const live = await ask("verb=GetRecord&identifier=wikidata-Q1&metadataPrefix=oai_dc");
  assertStringIncludes(live, "<metadata><oai_dc:dc");
  assert(!live.includes("<metadata><?xml"));
  const gone = await ask("verb=GetRecord&identifier=wikidata-Q3&metadataPrefix=oai_dc");
  assertStringIncludes(gone, '<header status="deleted"><identifier>wikidata-Q3</identifier>');
  assert(!gone.includes("<metadata>"));
  assertStringIncludes(await ask("verb=GetRecord&identifier=nope&metadataPrefix=oai_dc"), 'code="idDoesNotExist"');
  assertStringIncludes(await ask("verb=GetRecord&identifier=wikidata-Q1&metadataPrefix=mods"), 'code="cannotDisseminateFormat"');
});

Deno.test("ListIdentifiers pages with a stateless resumption token", async () => {
  const { ask } = await setup();
  const first = await ask("verb=ListIdentifiers&metadataPrefix=oai_dc");
  assertEquals([...first.matchAll(/<identifier>(.*?)<\/identifier>/g)].map((m) => m[1]), ["wikidata-Q1", "wikidata-Q2"]);
  const token = first.match(/<resumptionToken cursor="0">(.*?)<\/resumptionToken>/)![1];
  const second = await ask(`verb=ListIdentifiers&resumptionToken=${token}`);
  assertEquals([...second.matchAll(/<identifier>(.*?)<\/identifier>/g)].map((m) => m[1]), ["wikidata-Q3", "wikidata-Q4"]);
  const token2 = second.match(/<resumptionToken cursor="2">(.*?)<\/resumptionToken>/)![1];
  const third = await ask(`verb=ListIdentifiers&resumptionToken=${token2}`);
  assertStringIncludes(third, "wikidata-Q5");
  assertStringIncludes(third, '<resumptionToken cursor="4"/>');
  assertStringIncludes(await ask("verb=ListIdentifiers&resumptionToken=garbage"), 'code="badResumptionToken"');
});

Deno.test("from and until select by datestamp; an empty selection is noRecordsMatch", async () => {
  const { ask } = await setup();
  const jan3 = await ask("verb=ListIdentifiers&metadataPrefix=oai_dc&from=2026-01-03&until=2026-01-03");
  assertStringIncludes(jan3, "wikidata-Q3");
  assertStringIncludes(jan3, "wikidata-Q4");
  assert(!jan3.includes("wikidata-Q5"));
  assertStringIncludes(await ask("verb=ListIdentifiers&metadataPrefix=oai_dc&from=2027-01-01"), 'code="noRecordsMatch"');
  assertStringIncludes(await ask("verb=ListIdentifiers&metadataPrefix=oai_dc&from=2026-02-30"), 'code="badArgument"');
  assertStringIncludes(await ask("verb=ListIdentifiers&metadataPrefix=oai_dc&from=2026-01-01&until=2026-01-02T00:00:00Z"), 'code="badArgument"');
});

Deno.test("ListRecords carries metadata and deletions together", async () => {
  const { ask } = await setup();
  const xml = await ask("verb=ListRecords&metadataPrefix=oai_dc&from=2026-01-02T00:00:00Z&until=2026-01-03T23:59:59Z");
  assertEquals((xml.match(/<record>/g) ?? []).length, 2); // page size 2
  assertStringIncludes(xml, "<resumptionToken");
  assertEquals((xml.match(/status="deleted"/g) ?? []).length, 1);
});

Deno.test("bad verbs, bad arguments, sets and formats", async () => {
  const { ask } = await setup();
  assertStringIncludes(await ask("verb=Nope"), 'code="badVerb"');
  assertStringIncludes(await ask(""), 'code="badVerb"');
  assertStringIncludes(await ask("verb=Identify&x=1"), 'code="badArgument"');
  assertStringIncludes(await ask("verb=ListIdentifiers"), 'code="badArgument"');
  assertStringIncludes(await ask("verb=ListSets"), 'code="noSetHierarchy"');
  assertStringIncludes(await ask("verb=ListMetadataFormats"), "<metadataPrefix>oai_dc</metadataPrefix>");
  assertStringIncludes(await ask("verb=ListMetadataFormats&identifier=wikidata-Q9"), 'code="idDoesNotExist"');
});

Deno.test("the HTTP handler serves GET and form POST as text/xml and refuses other methods", async () => {
  const { repo } = await setup();
  const handle = oaiHandler(repo, info);
  const get = await handle(new Request("http://x/oai?verb=Identify"));
  assertEquals(get.headers.get("content-type"), "text/xml; charset=utf-8");
  assertStringIncludes(await get.text(), "<Identify>");
  const post = await handle(new Request("http://x/oai", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "verb=Identify",
  }));
  assertStringIncludes(await post.text(), "<Identify>");
  assertEquals((await handle(new Request("http://x/oai", { method: "DELETE" }))).status, 405);
});
