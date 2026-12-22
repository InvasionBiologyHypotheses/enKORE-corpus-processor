import { assert, assertEquals, assertRejects } from "@std/assert";
import { ConfigError, parseConfig, withCorpus } from "@enkore/core";
import { publishCorpus, registerPublisher } from "../packages/cli/publish.ts";

async function git(cwd: string, ...args: string[]): Promise<string> {
  const o = await new Deno.Command("git", {
    args: ["-c", "user.name=t", "-c", "user.email=t@example.org", ...args],
    cwd,
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!o.success) throw new Error(new TextDecoder().decode(o.stderr));
  return new TextDecoder().decode(o.stdout);
}

async function corpusRepo(): Promise<{ dir: string; remote: string }> {
  const remote = await Deno.makeTempDir();
  await git(remote, "init", "-q", "--bare", "-b", "main");
  const dir = await Deno.makeTempDir();
  await git(dir, "init", "-q", "-b", "main");
  await Deno.mkdir(`${dir}/processed`);
  await Deno.writeTextFile(`${dir}/processed/wikidata-Q1.xml`, "<a/>");
  await Deno.writeTextFile(`${dir}/processed/wikidata-Q2.xml`, "<b/>");
  await git(dir, "add", "-A");
  await git(dir, "commit", "-q", "-m", "start");
  await git(dir, "remote", "add", "origin", remote);
  await git(dir, "push", "-q", "origin", "main");
  return { dir, remote };
}

const when = new Date("2026-12-22T10:00:00Z");

Deno.test("{corpus} in a path is replaced by the directory", () => {
  assertEquals(
    withCorpus("{corpus}/processed/", "../data/"),
    "../data/processed/",
  );
  assertEquals(withCorpus("./x.json", "../data"), "./x.json");
});

Deno.test("commit mode commits new, changed and tombstoned records with the convention", async () => {
  const { dir } = await corpusRepo();
  await Deno.writeTextFile(`${dir}/processed/wikidata-Q1.xml`, ""); // tombstone
  await Deno.writeTextFile(`${dir}/processed/wikidata-Q2.xml`, "<b2/>"); // changed
  await Deno.writeTextFile(`${dir}/processed/wikidata-Q3.xml`, "<c/>"); // new
  const result = await publishCorpus({
    dir,
    config: { mode: "commit" },
    items: 3,
    processorVersion: "abc123",
    now: when,
  });
  assert(result.changed);
  assertEquals(result.summary, "1 new, 1 changed, 1 tombstoned");
  const msg = await git(dir, "log", "-1", "--format=%B");
  assertEquals(
    msg.trim(),
    "corpus: update 2026-12-22 (1 new, 1 changed, 1 tombstoned)\n\nSource: wikidata\nProcessor-Version: abc123\nItems-Processed: 3",
  );
});

Deno.test("nothing changed means no commit", async () => {
  const { dir } = await corpusRepo();
  const result = await publishCorpus({
    dir,
    config: { mode: "commit" },
    items: 0,
    now: when,
  });
  assertEquals(result.changed, false);
  assertEquals((await git(dir, "rev-list", "--count", "HEAD")).trim(), "1");
});

Deno.test("push mode rebases on what another writer pushed, then pushes", async () => {
  const { dir, remote } = await corpusRepo();
  // another writer adds a different file
  const other = await Deno.makeTempDir();
  await git(other, "clone", "-q", remote, ".");
  await Deno.writeTextFile(`${other}/processed/wikidata-Q9.xml`, "<z/>");
  await git(other, "add", "-A");
  await git(other, "commit", "-q", "-m", "editor fix");
  await git(other, "push", "-q", "origin", "main");

  await Deno.writeTextFile(`${dir}/processed/wikidata-Q2.xml`, "<b2/>");
  Deno.env.set("GIT_AUTHOR_NAME", "t");
  Deno.env.set("GIT_AUTHOR_EMAIL", "t@example.org");
  Deno.env.set("GIT_COMMITTER_NAME", "t");
  Deno.env.set("GIT_COMMITTER_EMAIL", "t@example.org");
  await publishCorpus({
    dir,
    config: { mode: "push", branch: "main" },
    items: 1,
    now: when,
  });
  const log = await git(remote, "log", "--format=%s", "main");
  assert(
    log.includes("editor fix") && log.includes("corpus: update 2026-12-22"),
  );
});

Deno.test("an unknown mode is an error and publishers can be registered", async () => {
  await assertRejects(
    () =>
      publishCorpus({ dir: ".", config: { mode: "carrier-pigeon" }, items: 0 }),
    Error,
    "Unknown",
  );
  let called = 0;
  registerPublisher("test-custom", () => {
    called++;
    return Promise.resolve({ changed: false });
  });
  await publishCorpus({ dir: ".", config: { mode: "test-custom" }, items: 0 });
  assertEquals(called, 1);
});

Deno.test("config: mode pr needs a repository; token names are strings", () => {
  const base = Deno.readTextFileSync("config/enkore.yaml");
  const bad = base.replace("mode: none", "mode: pr");
  try {
    parseConfig(bad, "yaml");
    throw new Error("should have failed");
  } catch (e) {
    assert(e instanceof ConfigError);
    assert(
      e.issues.some((i) =>
        i.includes("corpus.publish.repository: required when mode is pr")
      ),
    );
  }
  parseConfig(bad.replace("# repository:", "repository:"), "yaml");
});
