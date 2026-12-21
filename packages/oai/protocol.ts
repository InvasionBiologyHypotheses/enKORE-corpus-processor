/**
 * OAI-PMH 2.0 protocol layer (pathway D): answers the six verbs from a repository interface.
 *
 * Pure: it knows nothing about files or SQLite. A {@linkcode OaiRepository} supplies records,
 * {@linkcode handleOai} turns a request into the XML response. Resumption tokens are stateless
 * (the cursor is inside the token), so the server keeps no state between requests.
 * Deleted records are reported with `<header status="deleted">` (persistent deletedRecord).
 *
 * @module
 */

const NS = "http://www.openarchives.org/OAI/2.0/";
const XSI = "http://www.w3.org/2001/XMLSchema-instance";

/** A record header, plus the XML of the metadata when the record is not deleted. */
export interface OaiRecord {
  identifier: string;
  /** UTC, second granularity: `YYYY-MM-DDThh:mm:ssZ`. */
  datestamp: string;
  deleted: boolean;
  /** The oai_dc XML of the record. Only called for ListRecords and GetRecord. */
  xml?: () => Promise<string>;
}

/** Where to continue a list. */
export interface Cursor {
  datestamp: string;
  identifier: string;
}

/** Selection for {@linkcode OaiRepository.list}. Records are ordered by datestamp, then identifier. */
export interface ListQuery {
  from?: string;
  until?: string;
  /** Return only records after this cursor. */
  after?: Cursor;
  limit: number;
}

/** What the protocol layer needs from a store. */
export interface OaiRepository {
  /** The earliest datestamp of any record, or undefined when empty. */
  earliestDatestamp(): Promise<string | undefined>;
  get(identifier: string): Promise<OaiRecord | undefined>;
  list(query: ListQuery): Promise<OaiRecord[]>;
}

/** What Identify reports. */
export interface RepositoryInfo {
  repositoryName: string;
  baseURL: string;
  adminEmail: string;
  /** Prefix of oai identifiers in the sample, e.g. `wikidata-Q1`. */
  sampleIdentifier?: string;
  /** Records per page of a list. */
  pageSize?: number;
}

/** The one metadata format served. */
export const OAI_DC = {
  prefix: "oai_dc",
  schema: "http://www.openarchives.org/OAI/2.0/oai_dc.xsd",
  namespace: "http://www.openarchives.org/OAI/2.0/oai_dc/",
};

const VERBS: Record<string, { required: string[]; optional: string[] }> = {
  Identify: { required: [], optional: [] },
  ListMetadataFormats: { required: [], optional: ["identifier"] },
  ListSets: { required: [], optional: ["resumptionToken"] },
  GetRecord: { required: ["identifier", "metadataPrefix"], optional: [] },
  ListIdentifiers: { required: ["metadataPrefix"], optional: ["from", "until", "set", "resumptionToken"] },
  ListRecords: { required: ["metadataPrefix"], optional: ["from", "until", "set", "resumptionToken"] },
};

/** An OAI-PMH error: code and message. */
class OaiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export const escapeXml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** A date or a UTC datetime to second granularity, or undefined when it is not valid. */
function parseStamp(value: string, endOfDay: boolean): string | undefined {
  let iso: string;
  if (DATE.test(value)) iso = `${value}T${endOfDay ? "23:59:59" : "00:00:00"}Z`;
  else if (DATETIME.test(value)) iso = value;
  else return undefined;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 19) + "Z" !== iso ? undefined : iso;
}

const encodeToken = (t: object): string => btoa(JSON.stringify(t)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function decodeToken(token: string): Record<string, unknown> {
  try {
    const t = JSON.parse(atob(token.replace(/-/g, "+").replace(/_/g, "/")));
    if (t && typeof t === "object") return t;
  } catch {
    // falls through
  }
  throw new OaiError("badResumptionToken", "The resumption token is invalid.");
}

/** Removes the XML declaration so the record can sit inside `<metadata>`. */
export function stripDeclaration(xml: string): string {
  return xml.replace(/^\uFEFF?\s*<\?xml[^>]*\?>\s*/, "").trim();
}

function header(r: OaiRecord): string {
  return `<header${r.deleted ? ' status="deleted"' : ""}><identifier>${escapeXml(r.identifier)}</identifier>` +
    `<datestamp>${r.datestamp}</datestamp></header>`;
}

async function recordXml(r: OaiRecord): Promise<string> {
  if (r.deleted || !r.xml) return `<record>${header(r)}</record>`;
  return `<record>${header(r)}<metadata>${stripDeclaration(await r.xml())}</metadata></record>`;
}

function envelope(now: Date, request: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<OAI-PMH xmlns="${NS}" xmlns:xsi="${XSI}" ` +
    `xsi:schemaLocation="${NS} http://www.openarchives.org/OAI/2.0/OAI-PMH.xsd">` +
    `<responseDate>${now.toISOString().slice(0, 19)}Z</responseDate>${request}${body}</OAI-PMH>`;
}

/** The response to one request: `params` are the query (GET) or form (POST) parameters. */
export async function handleOai(
  params: URLSearchParams,
  repo: OaiRepository,
  info: RepositoryInfo,
  now: Date = new Date(),
): Promise<string> {
  const base = escapeXml(info.baseURL);
  const verb = params.get("verb") ?? "";
  const known = Object.hasOwn(VERBS, verb);
  // the request element only echoes the arguments when the verb and arguments are valid
  const echo = (): string => {
    const attrs = [...params].map(([k, v]) => ` ${escapeXml(k)}="${escapeXml(v)}"`).join("");
    return `<request${attrs}>${base}</request>`;
  };
  try {
    if (!known) throw new OaiError("badVerb", "Illegal OAI verb.");
    const seen = new Set<string>();
    for (const [key] of params) {
      if (key === "verb") continue;
      const spec = VERBS[verb];
      if (!spec.required.includes(key) && !spec.optional.includes(key)) {
        throw new OaiError("badArgument", `Illegal argument: ${key}.`);
      }
      if (seen.has(key)) throw new OaiError("badArgument", `Repeated argument: ${key}.`);
      seen.add(key);
    }
    if (params.getAll("verb").length > 1) throw new OaiError("badVerb", "Repeated verb.");
    const body = await run(verb, params, repo, info);
    return envelope(now, echo(), `<${verb}>${body}</${verb}>`);
  } catch (error) {
    if (!(error instanceof OaiError)) throw error;
    const request = error.code === "badVerb" || error.code === "badArgument" ? `<request>${base}</request>` : echo();
    return envelope(now, request, `<error code="${error.code}">${escapeXml(error.message)}</error>`);
  }
}

async function run(verb: string, params: URLSearchParams, repo: OaiRepository, info: RepositoryInfo): Promise<string> {
  const need = (name: string) => {
    const v = params.get(name);
    if (!v) throw new OaiError("badArgument", `Missing argument: ${name}.`);
    return v;
  };
  const checkPrefix = (prefix: string) => {
    if (prefix !== OAI_DC.prefix) throw new OaiError("cannotDisseminateFormat", `Format ${prefix} is not supported.`);
  };

  switch (verb) {
    case "Identify": {
      const earliest = await repo.earliestDatestamp() ?? "1970-01-01T00:00:00Z";
      return `<repositoryName>${escapeXml(info.repositoryName)}</repositoryName><baseURL>${escapeXml(info.baseURL)}</baseURL>` +
        `<protocolVersion>2.0</protocolVersion><adminEmail>${escapeXml(info.adminEmail)}</adminEmail>` +
        `<earliestDatestamp>${earliest}</earliestDatestamp><deletedRecord>persistent</deletedRecord>` +
        `<granularity>YYYY-MM-DDThh:mm:ssZ</granularity>`;
    }
    case "ListMetadataFormats": {
      const id = params.get("identifier");
      if (id && !await repo.get(id)) throw new OaiError("idDoesNotExist", "No such record.");
      return `<metadataFormat><metadataPrefix>${OAI_DC.prefix}</metadataPrefix><schema>${OAI_DC.schema}</schema>` +
        `<metadataNamespace>${OAI_DC.namespace}</metadataNamespace></metadataFormat>`;
    }
    case "ListSets":
      if (params.get("resumptionToken")) throw new OaiError("badResumptionToken", "The resumption token is invalid.");
      throw new OaiError("noSetHierarchy", "This repository does not support sets.");
    case "GetRecord": {
      const id = need("identifier");
      checkPrefix(need("metadataPrefix"));
      const record = await repo.get(id);
      if (!record) throw new OaiError("idDoesNotExist", "No such record.");
      return await recordXml(record);
    }
    default:
      return await list(verb === "ListRecords", params, repo, info, need, checkPrefix);
  }
}

async function list(
  full: boolean,
  params: URLSearchParams,
  repo: OaiRepository,
  info: RepositoryInfo,
  need: (name: string) => string,
  checkPrefix: (prefix: string) => void,
): Promise<string> {
  const size = info.pageSize ?? 100;
  let from: string | undefined;
  let until: string | undefined;
  let after: Cursor | undefined;
  let position = 0;

  const token = params.get("resumptionToken");
  if (token !== null) {
    if (params.size > 2) throw new OaiError("badArgument", "resumptionToken is an exclusive argument.");
    const t = decodeToken(token);
    const c = t.after as Cursor | undefined;
    if (!c || typeof c.datestamp !== "string" || typeof c.identifier !== "string" || typeof t.n !== "number") {
      throw new OaiError("badResumptionToken", "The resumption token is invalid.");
    }
    after = c;
    position = t.n;
    from = typeof t.from === "string" ? t.from : undefined;
    until = typeof t.until === "string" ? t.until : undefined;
  } else {
    checkPrefix(need("metadataPrefix"));
    if (params.has("set")) throw new OaiError("noSetHierarchy", "This repository does not support sets.");
    const f = params.get("from");
    const u = params.get("until");
    if (f !== null) from = parseStamp(f, false);
    if (u !== null) until = parseStamp(u, true);
    if ((f !== null && !from) || (u !== null && !until)) throw new OaiError("badArgument", "Illegal date format.");
    if (f !== null && u !== null && (DATE.test(f) !== DATE.test(u))) {
      throw new OaiError("badArgument", "from and until must have the same granularity.");
    }
    if (from && until && from > until) throw new OaiError("badArgument", "from is later than until.");
  }

  // one more than a page tells whether a resumption token is needed
  const rows = await repo.list({ from, until, after, limit: size + 1 });
  if (rows.length === 0) throw new OaiError("noRecordsMatch", "No records match the request.");
  const page = rows.slice(0, size);
  const parts = full ? await Promise.all(page.map(recordXml)) : page.map(header);

  let resumption = "";
  if (rows.length > size) {
    const last = page[page.length - 1];
    const next = encodeToken({ from, until, n: position + page.length, after: { datestamp: last.datestamp, identifier: last.identifier } });
    resumption = `<resumptionToken cursor="${position}">${next}</resumptionToken>`;
  } else if (token !== null) {
    resumption = `<resumptionToken cursor="${position}"/>`;
  }
  return parts.join("") + resumption;
}
