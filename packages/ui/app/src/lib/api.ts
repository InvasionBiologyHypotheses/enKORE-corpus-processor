/**
 * Client for the read-only management API of @enkore/server (contract: docs/management-api.md).
 * Plain functions over `fetch`, so they can be tested without a browser.
 */

export type RecordState = "live" | "deleted";

export interface Status {
  repositoryName: string;
  records: { total: number; live: number; deleted: number };
  /** ISO times to the second, or null when the snapshot is empty. */
  earliest: string | null;
  latest: string | null;
}

export interface RecordSummary {
  qid: string;
  identifier: string;
  state: RecordState;
  datestamp: string;
}

export interface RecordPage {
  records: RecordSummary[];
  /** Pass as `after` to get the next page; null on the last page. */
  next: string | null;
}

export interface RecordDetail extends RecordSummary {
  /** The oai_dc XML; absent for a deleted record. */
  xml?: string;
}

export type Fetch = (url: string) => Promise<Response>;

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function getJson<T>(f: Fetch, url: string): Promise<T> {
  const res = await f(url);
  if (!res.ok) throw new ApiError(res.status, `${url}: ${res.status} ${res.statusText}`);
  return await res.json() as T;
}

export const getStatus = (f: Fetch): Promise<Status> => getJson(f, "/api/status");

/** Builds the URL of a records page; empty options are left out. */
export function recordsUrl(opts: { state?: RecordState; q?: string; after?: string; limit?: number } = {}): string {
  const p = new URLSearchParams();
  if (opts.state) p.set("state", opts.state);
  if (opts.q?.trim()) p.set("q", opts.q.trim());
  if (opts.after) p.set("after", opts.after);
  if (opts.limit) p.set("limit", String(opts.limit));
  const query = p.toString();
  return `/api/records${query ? `?${query}` : ""}`;
}

export const getRecords = (f: Fetch, opts?: Parameters<typeof recordsUrl>[0]): Promise<RecordPage> =>
  getJson(f, recordsUrl(opts));

export const getRecord = (f: Fetch, qid: string): Promise<RecordDetail> =>
  getJson(f, `/api/records/${encodeURIComponent(qid)}`);

/** The same time in the reader's locale, or the text itself when it is not a date. */
export function formatStamp(iso: string | null): string {
  if (!iso) return "none yet";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
