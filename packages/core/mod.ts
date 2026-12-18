/**
 * @module
 * @enkore/core: Processor library: entries, sources, cleaning, validation, record building.
 *
 * Currently holds the config system (`config/`): schema, validation and YAML/JSON/TOML loading. See issue #89.
 */

/** Package name, used by the workspace smoke test. */
export const PACKAGE_NAME = "@enkore/core";

export * from "./config/schema.ts";
export * from "./config/load.ts";
