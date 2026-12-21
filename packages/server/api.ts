/**
 * Management API, read-only v1 (contract: docs/management-api.md): JSON under `/api`.
 *
 * @module
 */

import { recordFilename } from "@enkore/core";
import type { RecordState, Snapshot, SnapshotRow } from "@enkore/store";

import { identifierOf } from "./repository.ts";

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

const stamp = (iso: string): string => iso.length > 20 ? `${iso.slice(0, 19)}Z` : iso;

function summary(r: SnapshotRow) {
  return { qid: r.qid, identifier: identifierOf(r.qid), state: r.state, datestamp: stamp(r.changedAt) };
}

/** Handles `/api/...`. Returns undefined for paths that are not the API. */
export function apiHandler(snapshot: Snapshot, dir: string, repositoryName: string): (req: Request) => Promise<Response | undefined> {
  return async (req) => {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return undefined;
    if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

    if (url.pathname === "/api/status") {
      const { total, live, deleted, earliest, latest } = snapshot.stats();
      return json({ repositoryName, records: { total, live, deleted }, earliest, latest });
    }

    if (url.pathname === "/api/records") {
      const stateParam = url.searchParams.get("state");
      if (stateParam !== null && stateParam !== "live" && stateParam !== "deleted") {
        return json({ error: "state must be live or deleted" }, 400);
      }
      const q = (url.searchParams.get("q") ?? "").trim().toUpperCase();
      if (q && !/^Q\d*$/.test(q)) return json({ error: "q must look like Q123" }, 400);
      const after = url.searchParams.get("after") ?? undefined;
      if (after && !/^Q\d+$/.test(after)) return json({ error: "after must be a Q-id" }, 400);
      const asked = Number(url.searchParams.get("limit") ?? 50);
      const limit = Number.isInteger(asked) ? Math.min(200, Math.max(1, asked)) : 50;
      // one more than a page tells whether there is a next page
      const rows = snapshot.browse({ state: (stateParam as RecordState | null) ?? undefined, prefix: q || undefined, after, limit: limit + 1 });
      const page = rows.slice(0, limit);
      return json({ records: page.map(summary), next: rows.length > limit ? page[page.length - 1].qid : null });
    }

    const one = url.pathname.match(/^\/api\/records\/(Q\d+)$/);
    if (one) {
      const row = snapshot.get(one[1]);
      if (!row) return json({ error: "No such record" }, 404);
      let xml: string | undefined;
      if (row.state === "live") {
        try {
          xml = await Deno.readTextFile(`${dir}${recordFilename(row.qid)}`);
        } catch {
          xml = undefined; // the snapshot knows it but the file is gone
        }
      }
      return json({ ...summary(row), hash: row.hash, ...(xml === undefined ? {} : { xml }) });
    }
    return json({ error: "Not found" }, 404);
  };
}
