// File helpers built on Deno's own file APIs (issue #87).
//
// These replace the Node built-ins (fs, fs/promises) that process.js used to
// load through createRequire from deno.land/std@0.177.1.

/**
 * Names of the entries in a directory, sorted so that runs are repeatable.
 * Deno.readDir, like Node's readdirSync, gives no order of its own.
 * @param {string | URL} dir
 * @returns {Promise<string[]>}
 */
export async function listFiles(dir) {
  const names = [];
  for await (const entry of Deno.readDir(dir)) names.push(entry.name);
  return names.sort();
}

// The four helpers below replace the ones process.js imported from
// deno.land/x/flat@0.0.15. They behave the same, but flat pulled in std
// 0.92 and 0.110 (including std/node), which do not run on Deno 2.

/**
 * @param {string | URL} path
 * @returns {Promise<any>}
 */
export async function readJSON(path) {
  return JSON.parse(await Deno.readTextFile(path));
}

/**
 * @param {string | URL} path
 * @param {...any} args the arguments for JSON.stringify (value, replacer, space)
 */
export async function writeJSON(path, ...args) {
  await Deno.writeTextFile(path, JSON.stringify(...args));
}

/**
 * @param {string | URL} url
 * @returns {Promise<any>}
 */
export async function readJSONFromURL(url) {
  const response = await fetch(url);
  return await response.json();
}

/**
 * @param {string | URL} path
 * @param {string} text
 * @param {Deno.WriteFileOptions} [options]
 */
export async function writeTXT(path, text, options) {
  await Deno.writeTextFile(path, text, options);
}
