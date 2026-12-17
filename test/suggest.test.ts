import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { EXIT, run } from "../src/main.js";
import { claudeCodeHook, formatSuggest, isSearchTool, opencodeAfter, opencodeV2After, queryFromInput, type SuggestResult } from "../plugins/citecache-suggest/hooks/suggest-core.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const HIT: SuggestResult = {
  query: "chain of thought prompting reasoning",
  miss: false,
  suggestions: [
    { id: "chain-of-thought-prompting-llm-reasoning", title: "Does chain-of-thought prompting improve LLM reasoning?", one_line: "Peer-reviewed evidence supports gains on multi-step benchmarks.", standing: "consensus", confidence: "medium", sources_count: 4, as_of: "2026-12-16", stale: false },
  ],
};
const MISS: SuggestResult = { query: "zebra finch migration", miss: true, suggestions: [], queued: { status: "queued", query_norm: "zebra finch migration", times_requested: 1, reason: "suggest" } };

/** Fake /api/suggest: a hit for "chain of thought", a miss otherwise; records the URLs. */
function fakeFetch(calls: string[], opts: { status?: number; hang?: boolean } = {}) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push(String(url));
    if (opts.hang) {
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    }
    if (opts.status) return new Response(JSON.stringify({ error: "daily quota exceeded" }), { status: opts.status });
    const q = new URL(String(url)).searchParams.get("q") ?? "";
    return new Response(JSON.stringify(/chain of thought/i.test(q) ? HIT : MISS), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

const hookInput = (tool: string, tool_input: unknown) => JSON.stringify({ session_id: "s", hook_event_name: "PreToolUse", tool_name: tool, tool_input });

describe("suggest core", () => {
  it("recognises web search tools, not code or Citecache search", () => {
    for (const t of ["WebSearch", "websearch", "mcp__exa__web_search_exa", "mcp__tavily__tavily-search", "brave_web_search"]) expect(isSearchTool(t), t).toBe(true);
    for (const t of ["Bash", "Grep", "webfetch", "mcp__citecache__search_evidence", "citecache_search_evidence", "mcp__github__search_code", "mcp__memory__memory_search"]) expect(isSearchTool(t), t).toBe(false);
    expect(queryFromInput({ query: "  chain of thought  " })).toBe("chain of thought");
    expect(queryFromInput({ q: "ab" })).toBeNull();
  });

  it("formats a hit as a short block and stays silent on a miss", () => {
    const text = formatSuggest(HIT);
    expect(text).toContain("chain-of-thought-prompting-llm-reasoning: Does chain-of-thought");
    expect(text).toContain("consensus, medium confidence, 4 sources, as of 2026-12-16");
    expect(text.length).toBeLessThan(600);
    expect(formatSuggest(MISS)).toBe("");
    expect(formatSuggest(null)).toBe("");
  });
});

describe("Claude Code hook", () => {
  it("adds context next to a WebSearch that a brief covers, without deciding permissions", async () => {
    const calls: string[] = [];
    const out = JSON.parse(await claudeCodeHook(hookInput("WebSearch", { query: "chain of thought prompting reasoning" }), {}, fakeFetch(calls)));
    expect(calls[0]).toMatch(/^https:\/\/citecache\.com\/api\/suggest\?q=chain\+of\+thought/);
    expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
    expect(out.hookSpecificOutput.additionalContext).toContain("chain-of-thought-prompting-llm-reasoning");
    expect(out.hookSpecificOutput.permissionDecision).toBeUndefined();
  });

  it("is silent on a miss (still asked, so the miss is queued), on errors, other tools and when disabled", async () => {
    const calls: string[] = [];
    expect(await claudeCodeHook(hookInput("WebSearch", { query: "zebra finch migration" }), {}, fakeFetch(calls))).toBe("");
    expect(calls).toHaveLength(1);
    expect(await claudeCodeHook(hookInput("Bash", { command: "ls" }), {}, fakeFetch(calls))).toBe("");
    expect(await claudeCodeHook("not json", {}, fakeFetch(calls))).toBe("");
    expect(await claudeCodeHook(hookInput("WebSearch", { query: "chain of thought" }), { CITECACHE_SUGGEST: "0" }, fakeFetch(calls))).toBe("");
    expect(calls).toHaveLength(1);
    expect(await claudeCodeHook(hookInput("WebSearch", { query: "chain of thought" }), {}, fakeFetch(calls, { status: 429 }))).toBe("");
    const t0 = Date.now();
    expect(await claudeCodeHook(hookInput("WebSearch", { query: "chain of thought" }), { CITECACHE_SUGGEST_TIMEOUT_MS: "50" }, fakeFetch(calls, { hang: true }))).toBe("");
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("uses CITECACHE_API_URL and CITECACHE_API_KEY", async () => {
    let auth = "";
    const f = (async (url: string, init?: RequestInit) => {
      auth = (init?.headers as Record<string, string>).authorization;
      expect(url).toMatch(/^http:\/\/localhost:8787\/api\/suggest/);
      return new Response(JSON.stringify(HIT));
    }) as unknown as typeof fetch;
    await claudeCodeHook(hookInput("WebSearch", { query: "chain of thought" }), { CITECACHE_API_URL: "http://localhost:8787/", CITECACHE_API_KEY: "cc_free_x" }, f);
    expect(auth).toBe("Bearer cc_free_x");
  });

  it("plugin manifest, marketplace entry and hooks.json point at the hook script", () => {
    const read = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
    const entry = read(".claude-plugin/marketplace.json").plugins.find((p: { name: string }) => p.name === "citecache-suggest");
    expect(read(`${entry.source}/.claude-plugin/plugin.json`)).toMatchObject({ name: "citecache-suggest", version: read("package.json").version });
    const hooks = read(`${entry.source}/hooks/hooks.json`).hooks.PreToolUse[0];
    expect(new RegExp(`^(${hooks.matcher})$`).test("WebSearch")).toBe(true);
    expect(hooks.hooks[0].command).toContain("${CLAUDE_PLUGIN_ROOT}/hooks/claude-hook.mjs");
    expect(read("package.json").files).toEqual(expect.arrayContaining(["plugins/citecache-suggest/", "plugins/opencode/"]));
  });
});

describe("OpenCode plugin", () => {
  it("appends suggestions to a websearch result and leaves other tools alone", async () => {
    const calls: string[] = [];
    const out = { title: "", output: "1. Some web result", metadata: {} };
    expect(await opencodeAfter({ tool: "websearch", args: { query: "chain of thought prompting" } }, out, {}, fakeFetch(calls))).toBe(true);
    expect(out.output).toMatch(/^1\. Some web result\n\n<citecache-suggestions>\n/);
    const other = { title: "", output: "file", metadata: {} };
    expect(await opencodeAfter({ tool: "read", args: { query: "chain of thought" } }, other, {}, fakeFetch(calls))).toBe(false);
    expect(other.output).toBe("file");
  });

  it("2.x execute.after appends to the websearch content the model reads, only on completed search calls", async () => {
    const calls: string[] = [];
    const ev: { tool: string; status: string; input: unknown; result: { output: unknown; content: unknown; metadata: unknown } } = {
      tool: "websearch",
      status: "completed",
      input: { query: "chain of thought prompting" },
      result: { output: [{ url: "https://example.com" }], content: "## [Example](https://example.com)", metadata: { provider: "exa" } },
    };
    expect(await opencodeV2After(ev, {}, fakeFetch(calls))).toBe(true);
    expect(ev.result.content).toMatch(/^## \[Example\]\(https:\/\/example\.com\)\n\n<citecache-suggestions>\n/);
    expect(ev.result.metadata).toEqual({ provider: "exa" });
    const parts = { tool: "mcp_exa_web_search", status: "completed", input: { query: "chain of thought" }, result: { content: [{ type: "text", text: "r" }] } };
    expect(await opencodeV2After(parts, {}, fakeFetch(calls))).toBe(true);
    expect((parts.result.content as { text: string }[])[1].text).toMatch(/^<citecache-suggestions>/);
    const failed = { tool: "websearch", status: "error", input: { query: "chain of thought" } };
    expect(await opencodeV2After(failed, {}, fakeFetch(calls))).toBe(false);
    expect(await opencodeV2After({ ...ev, tool: "read" }, {}, fakeFetch(calls))).toBe(false);
  });

  it("suggest install writes the plugin and its core, and the installed plugin loads", async () => {
    const home = mkdtempSync(join(tmpdir(), "cc-oc-"));
    let stdout = "";
    const code = await run(["suggest", "install", "--json"], { stdout: (s) => (stdout += s), stderr: () => undefined, env: {}, home });
    expect(code).toBe(EXIT.ok);
    const files = JSON.parse(stdout).map((r: { file: string; status: string }) => `${r.status} ${r.file.replace(home, "~")}`);
    expect(files).toEqual(["created ~/.config/opencode/citecache/suggest-core.mjs", "created ~/.config/opencode/plugins/citecache-suggest.js"]);
    const mod = await import(pathToFileURL(join(home, ".config/opencode/plugins/citecache-suggest.js")).href);
    // One default export for both APIs: 2.x needs { id, setup }, 1.x calls server().
    expect(Object.keys(mod)).toEqual(["default"]);
    expect(mod.default.id).toBe("citecache-suggest");
    const hooks = await mod.default.server({});
    expect(typeof hooks["tool.execute.after"]).toBe("function");
    const registered: string[] = [];
    mod.default.setup({ tool: { hook: (name: string) => registered.push(name) } });
    expect(registered).toEqual(["execute.after"]);
    let again = "";
    await run(["suggest", "install"], { stdout: (s) => (again += s), stderr: () => undefined, env: {}, home });
    expect(again).toContain("unchanged:");
  });
});

describe("citecache suggest", () => {
  async function cli(argv: string[], extra: { fetch?: typeof fetch; stdin?: string } = {}) {
    let stdout = "";
    let stderr = "";
    const calls: string[] = [];
    const code = await run(argv, { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s), env: {}, fetch: extra.fetch ?? fakeFetch(calls), stdin: async () => extra.stdin ?? "" });
    return { code, stdout, stderr, calls };
  }
  it("prints suggestions (exit 0) or notes a miss (exit 3)", async () => {
    const hit = await cli(["suggest", "chain of thought prompting"]);
    expect(hit.code).toBe(EXIT.ok);
    expect(hit.stdout).toContain("citecache get <id>");
    const miss = await cli(["suggest", "zebra finch migration"]);
    expect(miss.code).toBe(EXIT.notFound);
    expect(miss.stdout).toContain("Noted for research.");
    const json = await cli(["suggest", "chain of thought", "--json"]);
    expect(JSON.parse(json.stdout).suggestions[0].id).toBe("chain-of-thought-prompting-llm-reasoning");
    expect((await cli(["suggest", "chain of thought"], { fetch: fakeFetch([], { status: 429 }) })).code).toBe(EXIT.error);
  });
  it("suggest hook claude-code reads stdin and prints the hook JSON", async () => {
    const r = await cli(["suggest", "hook", "claude-code"], { stdin: hookInput("WebSearch", { query: "chain of thought prompting" }) });
    expect(r.code).toBe(EXIT.ok);
    expect(JSON.parse(r.stdout).hookSpecificOutput.additionalContext).toContain("Citecache has cached evidence briefs");
    expect((await cli(["suggest", "hook", "cursor"])).code).toBe(EXIT.usage);
    expect((await cli(["suggest", "install", "--target", "codex"])).code).toBe(EXIT.usage);
  });
});
