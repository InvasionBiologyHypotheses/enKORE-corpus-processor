/**
 * Reads a config file in YAML, JSON or TOML (chosen by extension; YAML is the documented
 * format) and validates it.
 *
 * @module
 */

import { parse as parseToml } from "@std/toml";
import { parse as parseYaml } from "@std/yaml";
import { type Config, ConfigError, validateConfig } from "./schema.ts";

const PLACEHOLDER = /\$\$\{|\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

/**
 * Replaces `${VAR}` and `${VAR:-default}` in every string of a parsed config with the
 * environment variable's value. `$${` stays as a literal `${`. A variable that is not set
 * and has no default is an error; all of them are reported together. Secrets belong here
 * (in the environment) rather than in the file.
 *
 * @param raw the parsed document
 * @param env looks up a variable; defaults to the process environment
 * @param source a file name for error messages
 * @throws {ConfigError} listing every unset variable
 */
export function interpolateEnv(
  raw: unknown,
  env: (name: string) => string | undefined = (n) => Deno.env.get(n),
  source?: string,
): unknown {
  const missing: string[] = [];
  const walk = (value: unknown, path: string): unknown => {
    if (typeof value === "string") {
      return value.replace(PLACEHOLDER, (all, name, fallback) => {
        if (all === "$${") return "${";
        const found = env(name);
        if (found !== undefined && found !== "") return found;
        if (fallback !== undefined) return fallback;
        missing.push(`${path}: environment variable ${name} is not set`);
        return all;
      });
    }
    if (Array.isArray(value)) {
      return value.map((v, i) => walk(v, `${path}[${i}]`));
    }
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, walk(v, `${path}.${k}`)]),
      );
    }
    return value;
  };
  const result = walk(raw, "config");
  if (missing.length) throw new ConfigError(missing, source);
  return result;
}

/**
 * Parses config text in the format named by `format`. `${VAR}` placeholders are filled from
 * `env` (see {@linkcode interpolateEnv}) before the config is validated.
 */
export function parseConfig(
  text: string,
  format: "yaml" | "json" | "toml",
  source?: string,
  env?: (name: string) => string | undefined,
): Config {
  let raw: unknown;
  try {
    raw = format === "json"
      ? JSON.parse(text)
      : format === "toml"
      ? parseToml(text)
      : parseYaml(text);
  } catch (error) {
    throw new ConfigError([
      `not valid ${format.toUpperCase()}: ${(error as Error).message}`,
    ], source);
  }
  return validateConfig(interpolateEnv(raw, env, source), source);
}

/** The format for a file name, from its extension. */
export function formatOf(path: string): "yaml" | "json" | "toml" {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "yaml" || ext === "yml") return "yaml";
  if (ext === "json") return "json";
  if (ext === "toml") return "toml";
  throw new ConfigError([
    `unsupported config extension ${
      JSON.stringify(ext)
    } (use .yaml, .yml, .json or .toml)`,
  ], path);
}

/** Reads and validates a config file; `${VAR}` placeholders are filled from the environment. */
export async function loadConfig(
  path: string,
  env?: (name: string) => string | undefined,
): Promise<Config> {
  const format = formatOf(path);
  let text: string;
  try {
    text = await Deno.readTextFile(path);
  } catch (error) {
    throw new ConfigError(
      [`cannot read file: ${(error as Error).message}`],
      path,
    );
  }
  return parseConfig(text, format, path, env);
}
