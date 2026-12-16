import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createClient } from "../src/api.js";
import { EXIT, run } from "../src/main.js";
import { readSkill, skillPath } from "../src/skill.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Responses recorded from the Citecache API (anonymous tier), keyed by path + query. */
const fixtures: Record<string, { status: number; type: string; body: string }> = JSON.parse(readFileSync(join(root, "test/fixtures.json"), "utf8"));

/** Fake API: serves recorded responses, 404 for unknown evidence ids, a miss for unknown searches. No network. */
const fakeFetch = (calls: string[]) =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    calls.push(String(url));
    const key = init?.method === "POST" ? `POST ${u.pathname}` : u.pathname + u.search;
    const f = fixtures[key];
    if (f) return new Response(f.body, { status: f.status, headers: { "content-type": f.type } });
    if (u.pathname.startsWith("/api/evidence/")) return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    if (u.pathname === "/api/search") return new Response(JSON.stringify({ query: u.searchParams.get("q"), hits: [], miss: true, queued: { status: "queued", query_norm: "x", times_requested: 1, reason: "miss" } }));
    return new Response("{}", { status: 500 });
  }) as typeof fetch;

async function cli(argv: string[], extra: { home?: string; cwd?: string; env?: Record<string, string>; fetch?: typeof fetch } = {}) {
  const calls: string[] = [];
  let stdout = "";
  let stderr = "";
  const code = await run(argv, { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s), env: extra.env ?? {}, fetch: extra.fetch ?? fakeFetch(calls), home: extra.home, cwd: extra.cwd });
  return { code, stdout, stderr, calls };
}

describe("citecache CLI", () => {
  it("search prints compact candidates and calls the hosted API by default", async () => {
    const r = await cli(["search", "room", "temperature", "superconductor", "lutetium"]);
    expect(r.code).toBe(EXIT.ok);
    expect(r.calls[0]).toMatch(/^https:\/\/citecache\.com\/api\/search\?q=room\+temperature/);
    expect(r.stdout).toContain("1. lutetium-hydride-room-temperature-superconductor");
    expect(r.stdout).toMatch(/refuted · \w+ confidence · \d+ sources · as of \d{4}-\d{2}-\d{2}/);
    expect(r.stdout).toContain("Next: citecache get lutetium-hydride-room-temperature-superconductor");
  });

  it("search --json returns the API shape; a miss exits 3 and says it was queued", async () => {
    const j = await cli(["search", "chain of thought reasoning", "--json", "--limit", "2"]);
    const parsed = JSON.parse(j.stdout);
    expect(parsed.hits.length).toBeLessThanOrEqual(2);
    expect(parsed.hits[0].id).toBe("chain-of-thought-prompting-llm-reasoning");
    const miss = await cli(["search", "migratory patterns of zebra finches in Antarctica"]);
    expect(miss.code).toBe(EXIT.notFound);
    expect(miss.stdout).toContain("No cached brief");
    expect(miss.stdout).toContain("Queued for research");
  });

  it("get prints Markdown by default, JSON with --json, exit 3 on unknown id", async () => {
    const md = await cli(["get", "chain-of-thought-prompting-llm-reasoning", "--max-chars", "2000"]);
    expect(md.code).toBe(EXIT.ok);
    expect(md.calls[0]).toContain("format=markdown");
    expect(md.stdout.length).toBeLessThanOrEqual(2100);
    expect(md.stdout).toMatch(/^#/);
    const js = await cli(["get", "chain-of-thought-prompting-llm-reasoning", "--json"]);
    expect(JSON.parse(js.stdout).id).toBe("chain-of-thought-prompting-llm-reasoning");
    const nf = await cli(["get", "no-such-brief"]);
    expect(nf.code).toBe(EXIT.notFound);
    expect(nf.stderr).toContain("No brief with id no-such-brief");
  });

  it("ask searches then prints the best brief with other candidates", async () => {
    const r = await cli(["ask", "do AI coding assistants make code less secure"]);
    expect(r.code).toBe(EXIT.ok);
    expect(r.calls).toHaveLength(2);
    expect(r.calls[1]).toContain("/api/evidence/ai-code-assistants-security-vulnerabilities");
    expect(r.stdout).toContain("http");
    const j = await cli(["ask", "do AI coding assistants make code less secure", "--json"]);
    expect(JSON.parse(j.stdout).brief.id).toBe("ai-code-assistants-security-vulnerabilities");
  });

  it("request queues a topic", async () => {
    const r = await cli(["request", "is creatine safe for kidneys", "--context", "health chat"]);
    expect(r.code).toBe(EXIT.ok);
    expect(r.stdout).toMatch(/^Queued: "/);
  });

  it("honours --api, CITECACHE_API_URL and the API key", async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const f = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
      return new Response(JSON.stringify({ query: "x", hits: [], miss: true }), { headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    await cli(["search", "xx", "--api", "http://localhost:8787/"], { fetch: f, env: { CITECACHE_API_KEY: "k1" } });
    await cli(["search", "xx"], { fetch: f, env: { CITECACHE_API_URL: "https://staging.example" } });
    expect(seen[0]).toEqual({ url: "http://localhost:8787/api/search?q=xx", auth: "Bearer k1" });
    expect(seen[1].url).toBe("https://staging.example/api/search?q=xx");
  });

  it("reports quota and network errors with exit 1", async () => {
    const quota = (async () => new Response(JSON.stringify({ error: "daily quota exceeded", upgrade: "https://citecache.com/pricing/" }), { status: 429 })) as typeof fetch;
    const r = await cli(["search", "anything"], { fetch: quota });
    expect(r.code).toBe(EXIT.error);
    expect(r.stderr).toContain("429: daily quota exceeded (https://citecache.com/pricing/)");
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const d = await createClient({ fetch: down }).search("x").catch((e) => e as Error);
    expect((d as Error).message).toContain("cannot reach https://citecache.com");
  });

  it("rejects bad usage with exit 2", async () => {
    expect((await cli([])).code).toBe(EXIT.usage);
    expect((await cli(["get", "Not An Id"])).code).toBe(EXIT.usage);
    expect((await cli(["search", "x", "--limit", "99"])).code).toBe(EXIT.usage);
    expect((await cli(["frobnicate"])).code).toBe(EXIT.usage);
    expect((await cli(["--nope"])).code).toBe(EXIT.usage);
    expect((await cli(["--help"])).code).toBe(EXIT.ok);
  });
});

describe("agent skill", () => {
  it("installs to ~/.agents/skills by default, to every target with --target all, idempotently", async () => {
    const home = mkdtempSync(join(tmpdir(), "cc-home-"));
    const r = await cli(["skill", "install"], { home });
    expect(r.code).toBe(EXIT.ok);
    expect(r.stdout).toContain("created:");
    expect(readFileSync(join(home, ".agents/skills/citecache/SKILL.md"), "utf8")).toBe(readSkill());
    const all = await cli(["skill", "install", "--target", "all", "--json"], { home });
    const statuses = JSON.parse(all.stdout).map((x: { status: string; file: string }) => [x.file.replace(home, "~"), x.status]);
    expect(statuses).toEqual([
      ["~/.agents/skills/citecache/SKILL.md", "unchanged"],
      ["~/.claude/skills/citecache/SKILL.md", "created"],
      ["~/.config/opencode/skills/citecache/SKILL.md", "created"],
    ]);
  });

  it("--project writes under the current directory and refuses to clobber a foreign file", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "cc-proj-"));
    expect(skillPath("opencode", { project: true, cwd })).toBe(join(cwd, ".opencode/skills/citecache/SKILL.md"));
    mkdirSync(join(cwd, ".claude/skills/citecache"), { recursive: true });
    writeFileSync(join(cwd, ".claude/skills/citecache/SKILL.md"), "---\nname: other\n---\n");
    const r = await cli(["skill", "install", "--project", "--target", "claude"], { cwd });
    expect(r.code).toBe(EXIT.error);
    expect(r.stderr).toContain("--force");
    expect((await cli(["skill", "install", "--project", "--target", "claude", "--force"], { cwd })).code).toBe(EXIT.ok);
  });

  it("SKILL.md follows the Agent Skills format (name matches dir, description <= 1024 chars)", () => {
    const s = readSkill();
    const fm = s.match(/^---\n([\s\S]*?)\n---\n/)![1];
    const name = fm.match(/^name: (.+)$/m)![1];
    const description = fm.match(/^description: (.+)$/m)![1];
    expect(name).toBe("citecache");
    expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(s).toContain("npx -y citecache ask");
  });

  it("Claude Code marketplace and plugin manifests agree with the package", () => {
    const read = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
    const market = read(".claude-plugin/marketplace.json");
    const entry = market.plugins.find((p: { name: string }) => p.name === "citecache");
    const plugin = read(`${entry.source}/.claude-plugin/plugin.json`);
    expect(plugin.name).toBe(entry.name);
    expect(readFileSync(join(root, entry.source, "skills/citecache/SKILL.md"), "utf8")).toBe(readSkill());
    const pkg = read("package.json");
    expect(pkg.name).toBe("citecache");
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
    expect(pkg.pi.skills).toEqual(["./plugins/citecache/skills"]);
    expect(plugin.version).toBe(pkg.version);
  });
});

describe("more agents", () => {
  it("installs to named targets, detects installed agents, lists targets", async () => {
    const home = mkdtempSync(join(tmpdir(), "cc-more-"));
    const r = await cli(["skill", "install", "--target", "codex,gemini", "--json"], { home });
    expect(JSON.parse(r.stdout).map((x: { file: string }) => x.file.replace(home, "~"))).toEqual(["~/.codex/skills/citecache/SKILL.md", "~/.gemini/skills/citecache/SKILL.md"]);
    mkdirSync(join(home, ".cursor"));
    mkdirSync(join(home, ".codeium/windsurf"), { recursive: true });
    const d = await cli(["skill", "install", "--target", "detect", "--json"], { home });
    const files = JSON.parse(d.stdout).map((x: { file: string }) => x.file.replace(home, "~"));
    expect(files).toEqual(expect.arrayContaining(["~/.agents/skills/citecache/SKILL.md", "~/.cursor/skills/citecache/SKILL.md", "~/.codeium/windsurf/skills/citecache/SKILL.md", "~/.codex/skills/citecache/SKILL.md"]));
    expect(files).not.toContain("~/.kiro/skills/citecache/SKILL.md");
    const t = await cli(["skill", "targets"]);
    expect(t.stdout).toMatch(/^copilot\s+~\/\.copilot\/skills/m);
    expect((await cli(["skill", "install", "--target", "nope"], { home })).code).toBe(EXIT.usage);
    expect((await cli(["skill", "install", "--target", "codex", "--project"], { home })).code).toBe(EXIT.usage);
  });
});
