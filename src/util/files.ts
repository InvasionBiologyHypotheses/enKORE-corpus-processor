// File helpers built on Deno's own file APIs (issues #87, #23).
//
// These replace the Node built-ins (fs, fs/promises) that process.js used to
// load through createRequire from deno.land/std@0.177.1.

/**
 * Names of the entries in a directory, sorted so that runs are repeatable.
 * Deno.readDir, like Node's readdirSync, gives no order of its own.
 */
export async function listFiles(dir: string | URL): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of Deno.readDir(dir)) names.push(entry.name);
  return names.sort();
}

// The four helpers below replace the ones process.js imported from
// deno.land/x/flat@0.0.15. They behave the same, but flat pulled in std
// 0.92 and 0.110 (including std/node), which do not run on Deno 2.

/**
 */
// deno-lint-ignore no-explicit-any
export async function readJSON(path: string | URL): Promise<any> {
  return JSON.parse(await Deno.readTextFile(path));
}

/**
 * @param args the arguments for JSON.stringify (value, replacer, space)
 */
export async function writeJSON(
  path: string | URL,
  ...args: Parameters<typeof JSON.stringify>
): Promise<void> {
  await Deno.writeTextFile(path, JSON.stringify(...args));
}

/**
 */
// deno-lint-ignore no-explicit-any
export async function readJSONFromURL(url: string | URL): Promise<any> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText} from ${url}`);
  }
  return await response.json();
}

/**
 */
export async function writeTXT(
  path: string | URL,
  text: string,
  options?: Deno.WriteFileOptions,
): Promise<void> {
  await Deno.writeTextFile(path, text, options);
}
