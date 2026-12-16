/** Thin client for the Citecache REST API (https://citecache.com/openapi.json). Uses the global fetch, no dependencies. */

export const DEFAULT_API_URL = "https://citecache.com";

export interface Claim {
  id?: string;
  claim: string;
  evidence_kind?: string;
  peer_review?: string;
  poc?: string;
  standing?: string;
  confidence?: string;
  date?: string;
}

export interface Hit {
  id: string;
  title: string;
  one_line: string;
  standing: string;
  confidence: string;
  dominant_evidence?: string;
  sources_count: number;
  freshness: { as_of: string; age_days: number; stale: boolean };
  seed?: boolean;
  top_claims?: Claim[];
}

export interface SearchResult {
  query: string;
  hits: Hit[];
  miss: boolean;
  queued?: { status: "queued"; query_norm: string; times_requested: number; reason: "miss" | "stale" };
  note?: string;
}

export interface RequestResult {
  status: "queued";
  query_norm: string;
  times_requested: number;
  note?: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface ClientOptions {
  baseUrl?: string;
  apiKey?: string;
  fetch?: typeof fetch;
  userAgent?: string;
}

export function createClient(opts: ClientOptions = {}) {
  const base = (opts.baseUrl || DEFAULT_API_URL).replace(/\/+$/, "");
  const doFetch = opts.fetch ?? globalThis.fetch;
  const headers: Record<string, string> = { "user-agent": opts.userAgent ?? "citecache-cli", accept: "application/json, text/markdown" };
  if (opts.apiKey) headers.authorization = `Bearer ${opts.apiKey}`;

  async function call(path: string, init: RequestInit = {}): Promise<{ status: number; text: string }> {
    let r: Response;
    try {
      r = await doFetch(base + path, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } });
    } catch (e) {
      throw new ApiError(`cannot reach ${base}: ${(e as Error).message}`, 0);
    }
    const text = await r.text();
    if (r.status === 404) return { status: 404, text };
    if (!r.ok) {
      let msg = text.slice(0, 300);
      try {
        const j = JSON.parse(text) as { error?: string; upgrade?: string };
        if (j.error) msg = j.error + (j.upgrade ? ` (${j.upgrade})` : "");
      } catch {
        /* not JSON */
      }
      throw new ApiError(`Citecache API ${r.status}: ${msg}`, r.status);
    }
    return { status: r.status, text };
  }

  return {
    baseUrl: base,
    async search(query: string, o: { limit?: number; maxAgeDays?: number } = {}): Promise<SearchResult> {
      const qs = new URLSearchParams({ q: query });
      if (o.limit) qs.set("limit", String(o.limit));
      if (o.maxAgeDays !== undefined) qs.set("max_age_days", String(o.maxAgeDays));
      const r = await call(`/api/search?${qs}`);
      if (r.status === 404) throw new ApiError(`Citecache API 404 on /api/search: is ${base} a Citecache server?`, 404);
      return JSON.parse(r.text) as SearchResult;
    },
    /** Returns the brief as text (Markdown or JSON string), or null when no brief has this id. */
    async get(id: string, o: { maxChars?: number; format?: "markdown" | "json" } = {}): Promise<string | null> {
      const qs = new URLSearchParams();
      if (o.maxChars) qs.set("max_chars", String(o.maxChars));
      if (o.format) qs.set("format", o.format);
      const q = qs.toString();
      const r = await call(`/api/evidence/${encodeURIComponent(id)}${q ? `?${q}` : ""}`);
      return r.status === 404 ? null : r.text;
    },
    async request(query: string, context?: string): Promise<RequestResult> {
      const r = await call(`/api/requests`, { method: "POST", body: JSON.stringify(context ? { query, context } : { query }), headers: { "content-type": "application/json" } });
      return JSON.parse(r.text) as RequestResult;
    },
  };
}

export type Client = ReturnType<typeof createClient>;
