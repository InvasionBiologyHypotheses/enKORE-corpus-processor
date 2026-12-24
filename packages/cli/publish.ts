/**
 * Publishing the corpus repository after a run.
 *
 * The corpus (the XML records) is its own git repository; the processor only changes files in
 * it. A publisher decides what happens next: nothing, a commit, a push, or a pull request.
 * Publishers are looked up by the `corpus.publish.mode` of the config, so others (an upload,
 * a webhook, ...) can be added with {@linkcode registerPublisher}.
 *
 * Commit messages: `corpus: update <date> (<n> new, <n> changed, <n> tombstoned)`, a blank
 * line, then trailers `Source`, `Processor-Version` and `Items-Processed`.
 *
 * @module
 */

import type { PublishConfig } from "@hik/core";
import { getLogger } from "@hik/core";

const log = getLogger("publish");

/** What a publisher is told about the run. */
export interface PublishContext {
  /** The corpus checkout. */
  dir: string;
  config: PublishConfig;
  /** Items the run processed. */
  items: number;
  /** Processor version (git revision), when known. */
  processorVersion?: string;
  /** Overrides the clock, for tests. */
  now?: Date;
}

/** What a publisher did. */
export interface PublishResult {
  /** False when there was nothing to publish. */
  changed: boolean;
  commit?: string;
  pullRequest?: string;
  summary?: string;
}

/** Something that hands the corpus changes on. */
export type Publisher = (ctx: PublishContext) => Promise<PublishResult>;

/** Runs git in `cwd`. Returns stdout; throws with stderr (token-free) on failure. */
async function git(
  cwd: string,
  args: string[],
  env: Record<string, string> = {},
): Promise<string> {
  const out = await new Deno.Command("git", {
    args,
    cwd,
    env,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = (b: Uint8Array) => new TextDecoder().decode(b);
  if (!out.success) {
    throw new Error(`git ${args.join(" ")} failed: ${text(out.stderr).trim()}`);
  }
  return text(out.stdout);
}

/** Counts of what a run changed in the corpus, from `git status`. */
async function changes(
  dir: string,
): Promise<{ added: number; modified: number; tombstoned: number }> {
  const status =
    (await git(dir, ["status", "--porcelain", "-z", "--untracked-files=all"]))
      .split("\0")
      .filter(Boolean);
  let added = 0, modified = 0, tombstoned = 0;
  for (const entry of status) {
    const code = entry.slice(0, 2);
    const file = entry.slice(3);
    let size = -1;
    try {
      size = (await Deno.stat(`${dir}/${file}`)).size;
    } catch { /* deleted */ }
    if (code === "??" || code.includes("A")) added++;
    else if (size === 0 || code.includes("D")) tombstoned++;
    else modified++;
  }
  return { added, modified, tombstoned };
}

/**
 * The author for commits when the checkout has no git identity of its own (a container or CI
 * runner). A configured `user.name` / `user.email` always wins.
 */
async function identity(dir: string): Promise<Record<string, string>> {
  const has = async (key: string) => {
    try {
      return (await git(dir, ["config", "--get", key])).trim() !== "";
    } catch {
      return false;
    }
  };
  const env: Record<string, string> = {};
  if (!(await has("user.name"))) {
    env.GIT_AUTHOR_NAME = env.GIT_COMMITTER_NAME = "HiK Processor";
  }
  if (!(await has("user.email"))) {
    env.GIT_AUTHOR_EMAIL =
      env.GIT_COMMITTER_EMAIL =
        "hik-processor@users.noreply.github.com";
  }
  return env;
}

/** Commits everything changed in the corpus. Returns null when nothing changed. */
export async function commitCorpus(
  ctx: PublishContext,
): Promise<PublishResult | null> {
  const { added, modified, tombstoned } = await changes(ctx.dir);
  if (added + modified + tombstoned === 0) {
    log.info("Corpus: nothing changed, nothing to commit");
    return null;
  }
  const date = (ctx.now ?? new Date()).toISOString().slice(0, 10);
  const summary = `${added} new, ${modified} changed, ${tombstoned} tombstoned`;
  const message = [
    `corpus: update ${date} (${summary})`,
    "",
    "Source: wikidata",
    ctx.processorVersion ? `Processor-Version: ${ctx.processorVersion}` : "",
    `Items-Processed: ${ctx.items}`,
  ].filter((l, i, a) => l !== "" || i === 1 || a[i - 1] !== "").join("\n") +
    "\n";
  await git(ctx.dir, ["add", "-A"]);
  await git(ctx.dir, ["commit", "-q", "-m", message], await identity(ctx.dir));
  const commit = (await git(ctx.dir, ["rev-parse", "--short", "HEAD"])).trim();
  log.info(`Corpus: committed ${commit} (${summary})`);
  return { changed: true, commit, summary };
}

/** Git arguments that send the token as an HTTP header, so it is not in a URL, the config or the logs. */
function auth(config: PublishConfig): string[] {
  const token = config.tokenEnv ? Deno.env.get(config.tokenEnv) : undefined;
  if (config.tokenEnv && !token) {
    throw new Error(`${config.tokenEnv} is not set`);
  }
  if (!token) return [];
  const basic = btoa(`x-access-token:${token}`);
  return ["-c", `http.extraHeader=Authorization: Basic ${basic}`];
}

const none: Publisher = () => Promise.resolve({ changed: false });

const commit: Publisher = async (ctx) =>
  (await commitCorpus(ctx)) ?? { changed: false };

const push: Publisher = async (ctx) => {
  const { remote = "origin", branch = "main" } = ctx.config;
  const result = await commitCorpus(ctx);
  if (!result) return { changed: false };
  // Other writers may have pushed meanwhile; their files are different files, so this rebases cleanly.
  await git(ctx.dir, [
    ...auth(ctx.config),
    "pull",
    "-q",
    "--rebase",
    remote,
    branch,
  ]);
  await git(ctx.dir, [
    ...auth(ctx.config),
    "push",
    "-q",
    remote,
    `HEAD:${branch}`,
  ]);
  log.info(`Corpus: pushed to ${remote}/${branch}`);
  return result;
};

const pr: Publisher = async (ctx) => {
  const {
    remote = "origin",
    branch = "corpus-update",
    base = "main",
    repository,
  } = ctx.config;
  if (!repository) {
    throw new Error("corpus.publish.repository is required for mode pr");
  }
  const token = ctx.config.tokenEnv
    ? Deno.env.get(ctx.config.tokenEnv)
    : undefined;
  if (!token) {
    throw new Error(
      `${ctx.config.tokenEnv ?? "corpus.publish.tokenEnv"} is not set`,
    );
  }
  // The run's changes move to the PR branch, which starts from the current base.
  await git(ctx.dir, [...auth(ctx.config), "fetch", "-q", remote, base]);
  await git(ctx.dir, [
    "checkout",
    "-q",
    "-B",
    branch,
    `${remote}/${base}`,
    "--no-track",
  ]).catch(() => git(ctx.dir, ["checkout", "-q", "-B", branch]));
  const result = await commitCorpus(ctx);
  if (!result) return { changed: false };
  await git(ctx.dir, [
    ...auth(ctx.config),
    "push",
    "-q",
    "--force",
    remote,
    `${branch}:${branch}`,
  ]);
  const api = `https://api.github.com/repos/${repository}/pulls`;
  const headers = {
    "Authorization": `Bearer ${token}`,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const owner = repository.split("/")[0];
  const open = await (await fetch(`${api}?head=${owner}:${branch}&state=open`, {
    headers,
  })).json();
  if (Array.isArray(open) && open.length > 0) {
    log.info(`Corpus: pull request already open: ${open[0].html_url}`);
    return { ...result, pullRequest: open[0].html_url };
  }
  const res = await fetch(api, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title: `Corpus update ${
        (ctx.now ?? new Date()).toISOString().slice(0, 10)
      } (${result.summary})`,
      head: branch,
      base,
      body:
        `Automatic corpus update by the enKORE corpus processor.\n\n${result.summary}.\nProcessor version: ${
          ctx.processorVersion ?? "unknown"
        }`,
    }),
  });
  if (!res.ok) {
    throw new Error(
      `Opening the pull request failed: HTTP ${res.status} ${await res.text()}`,
    );
  }
  const created = await res.json();
  log.info(`Corpus: opened pull request ${created.html_url}`);
  return { ...result, pullRequest: created.html_url };
};

const publishers = new Map<string, Publisher>([
  ["none", none],
  ["commit", commit],
  ["push", push],
  ["pr", pr],
]);

/** Adds (or replaces) a publisher under the name used by `corpus.publish.mode`. */
export function registerPublisher(name: string, publisher: Publisher): void {
  publishers.set(name, publisher);
}

/** Runs the publisher the config names. */
export function publishCorpus(
  ctx: PublishContext,
): Promise<PublishResult> {
  const publisher = publishers.get(ctx.config.mode);
  if (!publisher) {
    return Promise.reject(
      new Error(
        `Unknown corpus.publish.mode ${
          JSON.stringify(ctx.config.mode)
        } (known: ${[...publishers.keys()].join(", ")})`,
      ),
    );
  }
  return publisher(ctx);
}

/** The processor's own git revision, for commit trailers. Undefined when it can't be found. */
export async function processorVersion(): Promise<string | undefined> {
  try {
    return (await git(".", ["rev-parse", "--short", "HEAD"])).trim() ||
      undefined;
  } catch {
    return undefined;
  }
}
