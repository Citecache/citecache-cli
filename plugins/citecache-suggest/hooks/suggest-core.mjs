// Citecache suggest mode: shared by the Claude Code hook, the OpenCode plugin and `citecache suggest`.
// Zero dependencies, no build step: this file is copied as-is next to each hook. Types: suggest-core.d.mts.
// When an agent starts a web search, ask Citecache whether a cached evidence brief already covers it.
// Never blocks the search: every failure (network, timeout, quota, bad input) returns nothing.

export const DEFAULT_API_URL = "https://citecache.com";
export const DEFAULT_TIMEOUT_MS = 2500;

/** Suggest mode is on unless CITECACHE_SUGGEST is 0, false, off or no. */
export function suggestEnabled(env = {}) {
  const v = String(env.CITECACHE_SUGGEST ?? "").trim().toLowerCase();
  return !["0", "false", "off", "no"].includes(v);
}

export function optionsFromEnv(env = {}) {
  const api = env.CITECACHE_API_URL;
  return {
    apiUrl: api && api !== "local" ? api : DEFAULT_API_URL,
    apiKey: env.CITECACHE_API_KEY || undefined,
    timeoutMs: Number(env.CITECACHE_SUGGEST_TIMEOUT_MS) > 0 ? Number(env.CITECACHE_SUGGEST_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS,
  };
}

/** True for tools that run a web search: Claude Code WebSearch, OpenCode websearch, search-like MCP tools (not Citecache's own). */
export function isSearchTool(name) {
  if (typeof name !== "string" || !name) return false;
  if (/citecache/i.test(name)) return false;
  if (name === "WebSearch" || name === "websearch" || name === "web_search") return true;
  return /(^|[_.-])(web_?search|search|exa|tavily|perplexity|brave|serp)/i.test(name) && !/(code|file|grep|glob|symbol|repo|issue|memory)/i.test(name);
}

/** The search text from a tool's arguments, or null. */
export function queryFromInput(input) {
  if (!input || typeof input !== "object") return null;
  for (const key of ["query", "q", "search_query", "searchQuery", "search"]) {
    const v = input[key];
    if (typeof v === "string" && v.trim().length >= 3) return v.trim().slice(0, 200);
  }
  return null;
}

/** GET /api/suggest. Resolves to the parsed answer, or null on any error, timeout or non-200 answer. */
export async function fetchSuggest(query, opts = {}) {
  const doFetch = opts.fetch ?? globalThis.fetch;
  if (!doFetch || !query) return null;
  const base = String(opts.apiUrl || DEFAULT_API_URL).replace(/\/+$/, "");
  const headers = { accept: "application/json", "user-agent": opts.userAgent ?? "citecache-suggest" };
  if (opts.apiKey) headers.authorization = `Bearer ${opts.apiKey}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const qs = new URLSearchParams({ q: query.slice(0, 200), limit: String(opts.limit ?? 3) });
    const r = await doFetch(`${base}/api/suggest?${qs}`, { headers, signal: ctrl.signal });
    if (!r.ok) return null;
    const j = await r.json();
    return j && Array.isArray(j.suggestions) ? j : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** A short block for the agent's context, or "" when there is nothing to suggest (a miss stays silent). */
export function formatSuggest(r, opts = {}) {
  if (!r || !Array.isArray(r.suggestions) || r.suggestions.length === 0) return "";
  const how = opts.how ?? "citecache get <id> (CLI) or the get_evidence MCP tool";
  const lines = [`Citecache has cached evidence briefs for this search (sourced, graded, dated):`];
  for (const s of r.suggestions) {
    const meta = [s.standing, `${s.confidence} confidence`, `${s.sources_count} sources`, `as of ${s.as_of}`, s.stale ? "STALE" : null].filter(Boolean).join(", ");
    lines.push(`- ${s.id}: ${s.title} (${meta})`);
    if (s.one_line) lines.push(`  ${s.one_line}`);
  }
  lines.push(`Read the best one before web pages: ${how}. Cite only the sources it gives.${r.miss ? " Every match is stale: say it may be outdated." : ""}`);
  return lines.join("\n");
}

/**
 * Claude Code PreToolUse hook. Takes the hook's stdin JSON, returns the stdout JSON (additionalContext
 * next to the search result), or "" to stay silent. Never denies or changes the search.
 */
export async function claudeCodeHook(stdin, env = {}, fetchImpl) {
  if (!suggestEnabled(env)) return "";
  let input;
  try {
    input = JSON.parse(stdin);
  } catch {
    return "";
  }
  if (!input || !isSearchTool(input.tool_name)) return "";
  const query = queryFromInput(input.tool_input);
  if (!query) return "";
  const r = await fetchSuggest(query, { ...optionsFromEnv(env), fetch: fetchImpl, userAgent: "citecache-suggest/claude-code" });
  const text = formatSuggest(r);
  if (!text) return "";
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: text } });
}

async function opencodeBlock(query, env, fetchImpl) {
  if (!query) return "";
  const r = await fetchSuggest(query, { ...optionsFromEnv(env), fetch: fetchImpl, userAgent: "citecache-suggest/opencode" });
  const text = formatSuggest(r, { how: "the get_evidence MCP tool, or npx -y citecache get <id>" });
  return text ? `\n\n<citecache-suggestions>\n${text}\n</citecache-suggestions>` : "";
}

/** OpenCode 1.x `tool.execute.after(input, output)`: appends the suggestion block to a web search tool's output text. */
export async function opencodeAfter(input, output, env = {}, fetchImpl) {
  if (!suggestEnabled(env) || !input || !isSearchTool(input.tool) || !output || typeof output.output !== "string") return false;
  const block = await opencodeBlock(queryFromInput(input.args), env, fetchImpl);
  if (!block) return false;
  output.output += block;
  return true;
}

/**
 * OpenCode 2.x `ctx.tool.hook("execute.after", event)`: appends the block to the result the model reads
 * (`result.content`: a string for websearch, or a list of content parts).
 */
export async function opencodeV2After(event, env = {}, fetchImpl) {
  if (!suggestEnabled(env) || !event || event.status !== "completed" || !isSearchTool(event.tool) || !event.result) return false;
  const block = await opencodeBlock(queryFromInput(event.input), env, fetchImpl);
  if (!block) return false;
  const content = event.result.content;
  if (typeof content === "string") event.result = { ...event.result, content: content + block };
  else if (Array.isArray(content)) event.result = { ...event.result, content: [...content, { type: "text", text: block.trimStart() }] };
  else if (typeof event.result.output === "string") event.result = { ...event.result, output: event.result.output + block };
  else event.result = { ...event.result, content: block.trimStart() };
  return true;
}
