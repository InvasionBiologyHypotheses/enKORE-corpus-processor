/**
 * @module
 * @enkore/oai: OAI-PMH protocol layer: verbs, records, resumption tokens.
 *
 * Pure protocol logic over an `OaiRepository`; the server in @enkore/server supplies the
 * records from the snapshot. Sets are not supported (noSetHierarchy).
 */

/** Package name, used by the workspace smoke test. */
export const PACKAGE_NAME = "@enkore/oai";

export * from "./protocol.ts";
