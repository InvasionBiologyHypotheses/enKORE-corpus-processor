/**
 * @module
 * @enkore/ui: Static PWA front end (read-only first), served by the server.
 *
 * The app is in `app/` (SvelteKit, adapter-static): `cd packages/ui/app && npm ci && npm run build`
 * writes `app/build/`. It reads the management API (docs/management-api.md); see issue #89.
 */

/** Package name, used by the workspace smoke test. */
export const PACKAGE_NAME = "@enkore/ui";
