export declare const DEFAULT_API_URL: string;
export declare const DEFAULT_TIMEOUT_MS: number;

export interface Suggestion {
  id: string;
  title: string;
  one_line: string;
  standing: string;
  confidence: string;
  sources_count: number;
  as_of: string;
  stale: boolean;
}
export interface SuggestResult {
  query: string;
  suggestions: Suggestion[];
  miss: boolean;
  queued?: { status: "queued"; query_norm: string; times_requested: number; reason: "suggest" | "stale" };
}
export interface SuggestOptions {
  apiUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
  limit?: number;
  userAgent?: string;
  fetch?: typeof fetch;
}
type Env = Record<string, string | undefined>;

export declare function suggestEnabled(env?: Env): boolean;
export declare function optionsFromEnv(env?: Env): { apiUrl: string; apiKey?: string; timeoutMs: number };
export declare function isSearchTool(name: unknown): boolean;
export declare function queryFromInput(input: unknown): string | null;
export declare function fetchSuggest(query: string, opts?: SuggestOptions): Promise<SuggestResult | null>;
export declare function formatSuggest(r: SuggestResult | null, opts?: { how?: string }): string;
export declare function claudeCodeHook(stdin: string, env?: Env, fetchImpl?: typeof fetch): Promise<string>;
export declare function opencodeV2After(event: { tool: string; status: string; input?: unknown; result?: { content?: unknown; output?: unknown; metadata?: unknown } }, env?: Env, fetchImpl?: typeof fetch): Promise<boolean>;
export declare function opencodeAfter(input: { tool: string; args?: unknown }, output: { output: string }, env?: Env, fetchImpl?: typeof fetch): Promise<boolean>;
