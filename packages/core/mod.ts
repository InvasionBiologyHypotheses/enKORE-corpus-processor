/**
 * @module
 * @enkore/core: Processor library: entries, sources, cleaning, validation, record building.
 *
 * Holds the pipeline steps (entries, sources, processor, exporter, quality), the settings and
 * the config system (`config/`: schema, validation, YAML/JSON/TOML loading). See issue #89.
 */

/** Package name, used by the workspace smoke test. */
export const PACKAGE_NAME = "@enkore/core";

export * from "./config/schema.ts";
export * from "./config/load.ts";
export * from "./settings.ts";
export * from "./types.ts";
export * from "./logger.ts";
export * from "./report.ts";
export * from "./record-store.ts";
export * from "./entries/fetcher.ts";
export * from "./sources/mod.ts";
export * from "./sources/citation-fixes.ts";
export * from "./processor/mod.ts";
export * from "./processor/metadata.ts";
export * from "./exporter/xml.ts";
export * from "./exporter/textclean.ts";
export * from "./quality/baseline.ts";
export * from "./quality/emptied.ts";
export * from "./quality/flags.ts";
export * from "./quality/validate.ts";
export * from "./util/files.ts";
export * from "./util/http.ts";
