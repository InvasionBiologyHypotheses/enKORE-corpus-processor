/**
 * HTTP endpoint for OAI-PMH: GET and POST on one path, answers with `text/xml`.
 *
 * @module
 */

import { handleOai, type OaiRepository, type RepositoryInfo } from "@enkore/oai";

/** A request handler for Deno.serve. Anything but GET and POST gets 405. */
export function oaiHandler(repo: OaiRepository, info: RepositoryInfo): (req: Request) => Promise<Response> {
  return async (req) => {
    let params: URLSearchParams;
    if (req.method === "GET") params = new URL(req.url).searchParams;
    else if (req.method === "POST") {
      const type = req.headers.get("content-type") ?? "";
      if (!type.startsWith("application/x-www-form-urlencoded")) return new Response("Unsupported media type", { status: 415 });
      params = new URLSearchParams(await req.text());
    } else return new Response("Method not allowed", { status: 405, headers: { allow: "GET, POST" } });
    const xml = await handleOai(params, repo, info);
    return new Response(xml, { headers: { "content-type": "text/xml; charset=utf-8" } });
  };
}
