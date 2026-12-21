/**
 * Polite HTTP for Wikidata, CrossRef and the abstract services (issue #93).
 *
 * installPoliteFetch() wraps globalThis.fetch once, so the Wikidata, CrossRef,
 * PubMed and citation.js requests all get (1) a descriptive User-Agent, as the
 * Wikimedia User-Agent policy asks, and (2) back-off with retries on 429 and
 * transient 5xx answers, honouring Retry-After.
 *
 * @module
 */

/** The User-Agent sent when none is configured. */
export const DEFAULT_USER_AGENT =
  "enKORE-corpus-processor/1.0 (https://github.com/InvasionBiologyHypotheses/enKORE-corpus-processor)";

/** Seconds from a Retry-After header (delay-seconds or HTTP-date), or null. */
export function parseRetryAfter(
  value: string | null | undefined,
  now: number = Date.now(),
): number | null {
  if (value == null || value === "") return null;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

/** Wait before retry number `attempt` (0-based): Retry-After, else exponential with jitter. */
export function backoffMs(
  attempt: number,
  retryAfterMs: number | null | undefined,
  { baseMs = 2000, maxMs = 120000, random = Math.random }: {
    baseMs?: number;
    maxMs?: number;
    random?: () => number;
  } = {},
): number {
  const exp = Math.min(maxMs, baseMs * 2 ** attempt);
  const wait = retryAfterMs ?? exp * (0.5 + random() / 2);
  return Math.min(maxMs, Math.max(0, wait));
}

/** Answers that are retried: rate limiting and transient server errors. */
const RETRY_STATUS = new Set([429, 502, 503, 504]);

/** What is passed to `onRetry` before each wait. */
export interface RetryInfo {
  url: string;
  status: number;
  attempt: number;
  waitMs: number;
}

/** Options for {@linkcode makePoliteFetch}. */
export interface PoliteFetchOptions {
  /** Sent when the request has no User-Agent. */
  userAgent?: string;
  /** Retries before the last answer is returned (default 6). */
  retries?: number;
  /** First back-off wait in milliseconds, doubled each attempt (default 2000). */
  baseMs?: number;
  /** Longest wait in milliseconds (default 120000). */
  maxMs?: number;
  /** Replaces the wait; tests pass a stand-in. */
  sleep?: (ms: number) => Promise<void>;
  /** Called before each wait. */
  onRetry?: (info: RetryInfo) => void;
}

/**
 * Wraps a fetch function so that requests get a User-Agent and are retried with
 * back-off on 429, 502, 503 and 504. Requests with a body are not retried, as the
 * body can be read only once.
 *
 * @param baseFetch the fetch to wrap
 */
export function makePoliteFetch(
  baseFetch: typeof fetch,
  opts: PoliteFetchOptions = {},
): typeof fetch {
  const {
    userAgent = DEFAULT_USER_AGENT,
    retries = 6,
    baseMs = 2000,
    maxMs = 120000,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    onRetry = () => {},
  } = opts;

  return async function politeFetch(input, init) {
    const request = new Request(input, init);
    if (!request.headers.has("user-agent")) request.headers.set("user-agent", userAgent);
    // A Request body can be read once, so keep a clone for every retry.
    const canRetry = request.body === null;
    for (let attempt = 0;; attempt++) {
      const response = await baseFetch(request.clone());
      if (!RETRY_STATUS.has(response.status) || attempt >= retries || !canRetry) return response;
      const wait = backoffMs(attempt, parseRetryAfter(response.headers.get("retry-after")), { baseMs, maxMs });
      onRetry({ url: request.url, status: response.status, attempt: attempt + 1, waitMs: wait });
      await response.body?.cancel();
      await sleep(wait);
    }
  };
}

/** Whether globalThis.fetch has been replaced already. */
let installed = false;

/** Replace globalThis.fetch with the polite version (idempotent). Returns the User-Agent in use. */
export function installPoliteFetch(opts: PoliteFetchOptions = {}): string {
  const userAgent = opts.userAgent ?? DEFAULT_USER_AGENT;
  if (!installed) {
    globalThis.fetch = makePoliteFetch(globalThis.fetch.bind(globalThis), { ...opts, userAgent });
    installed = true;
  }
  return userAgent;
}
