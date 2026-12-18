/**
 * Reads a config file in YAML, JSON or TOML (chosen by extension; YAML is the documented
 * format) and validates it.
 *
 * @module
 */

import { parse as parseToml } from "@std/toml";
import { parse as parseYaml } from "@std/yaml";
import { type Config, ConfigError, validateConfig } from "./schema.ts";

/** Parses config text in the format named by `format`. */
export function parseConfig(
  text: string,
  format: "yaml" | "json" | "toml",
  source?: string,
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
  return validateConfig(raw, source);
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

/** Reads and validates a config file. */
export async function loadConfig(path: string): Promise<Config> {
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
  return parseConfig(text, format, path);
}
