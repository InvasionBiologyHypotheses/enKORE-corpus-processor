// Issue #93: User-Agent and back-off on 429.
import { assert, assertEquals } from "@std/assert";
import { backoffMs, makePoliteFetch, parseRetryAfter } from "../src/util/http.ts";

const noSleep = () => {
  const waits: number[] = [];
  return { waits, sleep: (ms: number) => { waits.push(ms); return Promise.resolve(); } };
};

Deno.test("parseRetryAfter reads seconds and HTTP dates", () => {
  assertEquals(parseRetryAfter("7"), 7000);
  assertEquals(parseRetryAfter(null), null);
  assertEquals(parseRetryAfter("soon"), null);
  const now = Date.parse("2026-01-01T00:00:00Z");
  assertEquals(parseRetryAfter("Thu, 01 Jan 2026 00:00:30 GMT", now), 30000);
});

Deno.test("backoffMs grows, is capped, and Retry-After wins", () => {
  const fixed = { baseMs: 1000, maxMs: 10000, random: () => 1 };
  assertEquals(backoffMs(0, null, fixed), 1000);
  assertEquals(backoffMs(2, null, fixed), 4000);
  assertEquals(backoffMs(9, null, fixed), 10000);
  assertEquals(backoffMs(0, 3000, fixed), 3000);
  assertEquals(backoffMs(0, 99999, fixed), 10000);
});

Deno.test("retries 429 with Retry-After, then returns the good answer", async () => {
  const answers = [
    new Response("slow down", { status: 429, headers: { "retry-after": "2" } }),
    new Response("slow down", { status: 429 }),
    new Response("ok", { status: 200 }),
  ];
  const seen: (string | null)[] = [];
  const base = ((req: Request) => { seen.push(req.headers.get("user-agent")); return Promise.resolve(answers.shift()!); }) as unknown as typeof fetch;
  const { waits, sleep } = noSleep();
  const retries: number[] = [];
  const f = makePoliteFetch(base, { userAgent: "test-agent/1", sleep, onRetry: (i) => retries.push(i.status) });
  const res = await f("https://example.org/x");
  assertEquals(await res.text(), "ok");
  assertEquals(seen, ["test-agent/1", "test-agent/1", "test-agent/1"]);
  assertEquals(waits[0], 2000);
  assert(waits[1] > 0);
  assertEquals(retries, [429, 429]);
});

Deno.test("gives up after the retry limit and returns the last response", async () => {
  let calls = 0;
  const base = (() => { calls++; return Promise.resolve(new Response("no", { status: 429 })); }) as unknown as typeof fetch;
  const f = makePoliteFetch(base, { retries: 2, sleep: () => Promise.resolve() });
  const res = await f("https://example.org/x");
  assertEquals(res.status, 429);
  assertEquals(calls, 3);
  await res.body?.cancel();
});

Deno.test("does not retry 404 and keeps a caller's User-Agent", async () => {
  let calls = 0;
  let ua: string | null | undefined;
  const base = ((req: Request) => { calls++; ua = req.headers.get("user-agent"); return Promise.resolve(new Response("", { status: 404 })); }) as unknown as typeof fetch;
  const f = makePoliteFetch(base, { userAgent: "ours" });
  const res = await f("https://example.org/x", { headers: { "user-agent": "theirs" } });
  assertEquals(res.status, 404);
  assertEquals([calls, ua], [1, "theirs"]);
});
