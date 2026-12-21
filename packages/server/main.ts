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
import { oaiHandler } from "./server.ts";

const args = parseArgs(Deno.args, {
  string: ["host", "port", "snapshot", "dir", "base-url", "admin-email", "name", "page-size"],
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
const repo = new SnapshotRepository(new Snapshot(snapshotPath), args.dir ?? settings.paths.processed);
Deno.serve({ hostname: args.host, port }, oaiHandler(repo, info));
