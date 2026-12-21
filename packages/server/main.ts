/**
 * Entry point: `deno task serve` starts the OAI-PMH endpoint over the snapshot and the record files.
 *
 * Needs `outputs.snapshot` in the config (the snapshot is the index), filled by pipeline runs.
 *
 * @module
 */

import { parseArgs } from "@std/cli/parse-args";
import { settings } from "@enkore/core";
import { Snapshot } from "@enkore/store";

import { SnapshotRepository } from "./repository.ts";
import { apiHandler } from "./api.ts";
import { oaiHandler } from "./server.ts";
import { staticHandler } from "./static.ts";

const args = parseArgs(Deno.args, {
  string: ["ui", "host", "port", "snapshot", "dir", "base-url", "admin-email", "name", "page-size"],
  default: { host: "127.0.0.1", port: "8080", name: "enKORE OAI-PMH repository" },
});
const snapshotPath = args.snapshot ?? settings.paths.snapshot;
if (!snapshotPath) {
  console.error("No snapshot: set outputs.snapshot in the config or pass --snapshot <file>.");
  Deno.exit(1);
}
const port = Number(args.port);
const info = {
  repositoryName: args.name,
  baseURL: args["base-url"] ?? `http://localhost:${port}/`,
  adminEmail: args["admin-email"] ?? Deno.env.get("ADMIN_EMAIL") ?? "admin@example.org",
  pageSize: args["page-size"] ? Number(args["page-size"]) : 100,
};
const snapshot = new Snapshot(snapshotPath);
const dir = args.dir ?? settings.paths.processed;
const oai = oaiHandler(new SnapshotRepository(snapshot, dir), info);
const api = apiHandler(snapshot, dir, info.repositoryName);
const ui = args.ui ? staticHandler(args.ui) : undefined;

// /api/* is the management API; with --ui, requests without a `verb` get the UI; the rest is OAI-PMH.
Deno.serve({ hostname: args.host, port }, async (req) => {
  const answer = await api(req);
  if (answer) return answer;
  if (ui && !new URL(req.url).searchParams.has("verb") && req.method !== "POST") return ui(req);
  return oai(req);
});
