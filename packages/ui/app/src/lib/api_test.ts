import { assertEquals, assertRejects } from "@std/assert";
import { ApiError, formatStamp, getRecord, getRecords, getStatus, recordsUrl } from "./api.ts";

Deno.test("recordsUrl leaves out empty options", () => {
  assertEquals(recordsUrl(), "/api/records");
  assertEquals(recordsUrl({ state: "deleted", q: "  Q12 ", after: "Q5", limit: 20 }), "/api/records?state=deleted&q=Q12&after=Q5&limit=20");
  assertEquals(recordsUrl({ q: "   " }), "/api/records");
});

Deno.test("the client reads JSON and turns HTTP errors into ApiError", async () => {
  const seen: string[] = [];
  const ok = (url: string) => {
    seen.push(url);
    return Promise.resolve(Response.json({ qid: "Q1" }));
  };
  assertEquals((await getRecord(ok, "Q1")).qid, "Q1");
  await getRecords(ok, { state: "live" });
  await getStatus(ok);
  assertEquals(seen, ["/api/records/Q1", "/api/records?state=live", "/api/status"]);

  const missing = () => Promise.resolve(new Response("no", { status: 404, statusText: "Not Found" }));
  const error = await assertRejects(() => getRecord(missing, "Q9"), ApiError);
  assertEquals(error.status, 404);
});

Deno.test("formatStamp copes with missing and odd values", () => {
  assertEquals(formatStamp(null), "none yet");
  assertEquals(formatStamp("not a date"), "not a date");
});
