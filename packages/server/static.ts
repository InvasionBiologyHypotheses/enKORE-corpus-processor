/**
 * Serves the built UI (`packages/ui/app/build`) as a single-page app: unknown paths get index.html.
 *
 * @module
 */

import { extname, join, normalize } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/** A handler for the files of `root`; paths outside `root` and missing files fall back to index.html. */
export function staticHandler(root: string): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    const path = normalize(decodeURIComponent(new URL(req.url).pathname));
    // normalize() resolves "..", so a path that still climbs out is refused
    const wanted = path.includes("..") ? "/index.html" : path === "/" ? "/index.html" : path;
    for (const candidate of [wanted, "/index.html"]) {
      try {
        const file = join(root, candidate);
        const body = await Deno.readFile(file);
        const type = TYPES[extname(file)] ?? "application/octet-stream";
        // hashed build files never change; the shell and the service worker must stay fresh
        const cache = candidate.includes("/_app/immutable/") ? "public, max-age=31536000, immutable" : "no-cache";
        return new Response(req.method === "HEAD" ? null : body, { headers: { "content-type": type, "cache-control": cache } });
      } catch {
        // try the fallback
      }
    }
    return new Response("UI not built: run npm run build in packages/ui/app", { status: 404 });
  };
}
