// Guards for issue #87: no Node require()/createRequire in the processor, and
// every import in the import map pinned to a version or commit.
import { assert, assertEquals } from "@std/assert";

const root = new URL("../", import.meta.url);
const sources: string[] = [];
async function collect(dir: string) {
  for await (const e of Deno.readDir(new URL(dir, root))) {
    if (e.isDirectory && ["node_modules", "build", ".svelte-kit"].includes(e.name)) continue; // the UI app and its output
    if (e.isDirectory) await collect(`${dir}${e.name}/`);
    else if (e.name.endsWith(".ts")) sources.push(`${dir}${e.name}`);
  }
}
await collect("packages/");

/** Source text without line comments, so commented-out history doesn't count. */
async function code(path: string) {
  const text = await Deno.readTextFile(new URL(path, root));
  return text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
}

Deno.test("no require() or createRequire in the processor", async () => {
  for (const path of sources) {
    const text = await code(path);
    assert(!/\brequire\s*\(/.test(text), `${path} calls require()`);
    assert(!text.includes("createRequire"), `${path} uses createRequire`);
    assert(!/from\s+["']node:fs/.test(text), `${path} imports node:fs`);
    assert(!/import\(\s*["']node:fs/.test(text), `${path} imports node:fs`);
  }
});

Deno.test("no direct deno.land/std imports remain", async () => {
  for (const path of sources) {
    assert(!(await code(path)).includes("deno.land/std"), `${path} imports deno.land/std`);
  }
});

Deno.test("every import map entry is pinned", async () => {
  const { imports } = JSON.parse(await Deno.readTextFile(new URL("import_map.json", root))) as {
    imports: Record<string, string>;
  };
  const unpinned = Object.entries(imports).filter(([, spec]) => {
    if (spec.startsWith("./")) return false; // a file in this repository (e.g. packages/core/sources/wikidata-sdk-compat.ts)
    if (spec.startsWith("npm:") || spec.startsWith("jsr:")) {
      // npm:@scope/name@1.2.3 or jsr:@std/x@1.2.3[/sub]
      return !/^(npm|jsr):(@[^/]+\/)?[^@/]+@\d+\.\d+\.\d+/.test(spec);
    }
    if (spec.startsWith("https://raw.githubusercontent.com/")) {
      // owner/repo/<40-char commit>/path
      return !/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[0-9a-f]{40}\//.test(spec);
    }
    if (spec.startsWith("https://deno.land/x/")) {
      return !/^https:\/\/deno\.land\/x\/[^/@]+@v?\d+\.\d+\.\d+\//.test(spec);
    }
    return true;
  });
  assertEquals(unpinned, []);
});

Deno.test("tasks don't use the removed --unstable flag", async () => {
  const text = await Deno.readTextFile(new URL("deno.jsonc", root));
  assert(!text.includes("--unstable"), "deno.jsonc still passes --unstable");
});
