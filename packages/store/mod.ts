/**
 * @module
 * @enkore/store: Storage layer: snapshot and change tracking (SQLite first).
 *
 * Holds the file store (one XML per record, zero-byte tombstones). See issue #89.
 */

/** Package name, used by the workspace smoke test. */
export const PACKAGE_NAME = "@enkore/store";

export * from "./file-store.ts";
export * from "./snapshot.ts";
export * from "./snapshot-store.ts";
