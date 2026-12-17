/** citecache CLI: search, get, ask, request, skill. `run` is pure apart from the injected IO, for tests. */
import { parseArgs } from "node:util";
import { ApiError, createClient, DEFAULT_API_URL } from "./api.js";
import { formatRequest, formatSearch } from "./format.js";
import { ALL_TARGETS, detectTargets, installSkill, readSkill, skillPath, type Target, TARGETS } from "./skill.js";
import { installOpencodeSuggest } from "./suggest.js";
import { claudeCodeHook, fetchSuggest, formatSuggest, optionsFromEnv } from "../plugins/citecache-suggest/hooks/suggest-core.mjs";

export const VERSION = "0.1.0";

/** Exit codes, stable for scripts and agents. */
export const EXIT = { ok: 0, error: 1, usage: 2, notFound: 3 } as const;

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
  home?: string;
  cwd?: string;
  /** Reads all of stdin (for `suggest hook`). */
  stdin?: () => Promise<string>;
}

export const HELP = `citecache ${VERSION}: sourced, graded, dated evidence briefs (https://citecache.com)

Usage:
  citecache ask <question>            search, then print the best brief (Markdown)
  citecache search <query>            list matching briefs: id, standing, confidence, age
  citecache get <id>                  print one brief (Markdown; --json for JSON)
  citecache request <query>           queue a topic that is missing or stale
  citecache suggest <query>           suggest mode: briefs that cover a web search (a miss is noted for research)
  citecache suggest install           suggest mode for OpenCode (--target opencode); Claude Code: see --help below
  citecache suggest hook claude-code  Claude Code PreToolUse hook (reads the hook JSON on stdin)
  citecache skill install             install the agent skill (default: ~/.agents/skills)
  citecache skill print               print the agent skill (SKILL.md)
  citecache skill targets             list supported agents and their skill folders

Options:
  --json                 machine-readable output
  --limit <n>            search: max candidates (1-20, default 5)
  --max-age <days>       search/ask: treat older briefs as stale
  --max-chars <n>        get/ask: size cap of the brief (600-40000)
  --context <text>       request: why it is needed (no personal data)
  --target <names>       skill install: comma-separated, default agents. "all" = agents,claude,opencode;
                         "detect" = all + every agent whose config folder exists. Run
                         citecache skill targets for the list (codex, gemini, cursor, copilot, ...)
  --project              skill install: into the current project instead of your home
  --dir <path>           skill install: into <path>/citecache/SKILL.md
  --force                skill install: overwrite a non-Citecache file
  --api <url>            API base URL (env CITECACHE_API_URL, default ${DEFAULT_API_URL})
  --key <key>            API key for a higher quota (env CITECACHE_API_KEY)
  -h, --help, -v, --version

Suggest mode sends each web search query of your agent to Citecache. Claude Code:
  claude plugin install citecache-suggest@citecache   (after: claude plugin marketplace add Citecache/citecache-cli)
Disable at any time with CITECACHE_SUGGEST=0.

Exit codes: 0 found, 3 nothing cached / no such id, 1 error (network, quota), 2 bad usage.
Free: 20 calls a day per IP, no account. Do not send personal data in queries.`;

function int(v: string | undefined, name: string, min: number, max: number): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`--${name} must be an integer between ${min} and ${max}`);
  return n;
}

class UsageError extends Error {}

export async function run(argv: string[], io: Io): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: "boolean" },
        limit: { type: "string" },
        "max-age": { type: "string" },
        "max-chars": { type: "string" },
        context: { type: "string" },
        target: { type: "string" },
        project: { type: "boolean" },
        dir: { type: "string" },
        force: { type: "boolean" },
        api: { type: "string" },
        key: { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (e) {
    io.stderr(`${(e as Error).message}\nRun citecache --help.\n`);
    return EXIT.usage;
  }
  const { values: o, positionals } = parsed;
  if (o.version) {
    io.stdout(`${VERSION}\n`);
    return EXIT.ok;
  }
  const [cmd, ...rest] = positionals;
  if (o.help || !cmd || cmd === "help") {
    io.stdout(HELP + "\n");
    return cmd || o.help ? EXIT.ok : EXIT.usage;
  }

  const envApi = io.env.CITECACHE_API_URL;
  const client = createClient({
    baseUrl: o.api ?? (envApi && envApi !== "local" ? envApi : undefined),
    apiKey: o.key ?? io.env.CITECACHE_API_KEY,
    fetch: io.fetch,
    userAgent: `citecache-cli/${VERSION}`,
  });
  const text = rest.join(" ").trim();
  const out = (s: string) => io.stdout(s.endsWith("\n") ? s : s + "\n");

  try {
    switch (cmd) {
      case "search": {
        if (text.length < 2) throw new UsageError("usage: citecache search <query>");
        const r = await client.search(text.slice(0, 200), { limit: int(o.limit, "limit", 1, 20), maxAgeDays: int(o["max-age"], "max-age", 0, 3650) });
        out(o.json ? JSON.stringify(r) : formatSearch(r));
        return r.hits.length ? EXIT.ok : EXIT.notFound;
      }
      case "get": {
        if (rest.length !== 1 || !/^[a-z0-9-]{1,120}$/.test(rest[0])) throw new UsageError("usage: citecache get <id>   (ids look like chain-of-thought-prompting-llm-reasoning)");
        const r = await client.get(rest[0], { maxChars: int(o["max-chars"], "max-chars", 600, 40000), format: o.json ? "json" : "markdown" });
        if (r === null) {
          io.stderr(`No brief with id ${rest[0]}. Run: citecache search <query>\n`);
          return EXIT.notFound;
        }
        out(r);
        return EXIT.ok;
      }
      case "ask": {
        if (text.length < 2) throw new UsageError("usage: citecache ask <question>");
        const s = await client.search(text.slice(0, 200), { limit: 3, maxAgeDays: int(o["max-age"], "max-age", 0, 3650) });
        const best = s.hits[0];
        if (!best) {
          out(o.json ? JSON.stringify({ search: s, brief: null }) : formatSearch(s));
          return EXIT.notFound;
        }
        const maxChars = int(o["max-chars"], "max-chars", 600, 40000) ?? 4000;
        const brief = await client.get(best.id, { maxChars, format: o.json ? "json" : "markdown" });
        if (o.json) {
          out(JSON.stringify({ search: s, brief: brief === null ? null : JSON.parse(brief) }));
        } else {
          const others = s.hits.slice(1).map((h) => h.id);
          out(`${brief ?? `No brief with id ${best.id}.`}${s.miss ? "\n\nWarning: every match is stale; it was queued for a refresh. Do not present it as current." : ""}${others.length ? `\n\nOther candidates: ${others.join(", ")} (citecache get <id>)` : ""}`);
        }
        return brief === null ? EXIT.notFound : EXIT.ok;
      }
      case "request": {
        if (text.length < 3) throw new UsageError("usage: citecache request <query> [--context <why>]");
        const r = await client.request(text.slice(0, 200), o.context?.slice(0, 300));
        out(o.json ? JSON.stringify(r) : formatRequest(r));
        return EXIT.ok;
      }
      case "suggest": {
        const sub = rest[0];
        if (sub === "hook") {
          if (rest[1] !== "claude-code") throw new UsageError("usage: citecache suggest hook claude-code   (reads the PreToolUse hook JSON on stdin)");
          const stdin = io.stdin ? await io.stdin() : "";
          const r = await claudeCodeHook(stdin, io.env, io.fetch).catch(() => "");
          if (r) io.stdout(r);
          return EXIT.ok;
        }
        if (sub === "install") {
          const targets = (o.target ?? "opencode").split(",").map((x) => x.trim()).filter(Boolean);
          const lines: string[] = [];
          const results: { file: string; status: string }[] = [];
          for (const t of targets) {
            if (t === "claude") {
              lines.push("Claude Code: claude plugin marketplace add Citecache/citecache-cli && claude plugin install citecache-suggest@citecache");
            } else if (t === "opencode") {
              for (const r of installOpencodeSuggest({ project: o.project, home: io.home, cwd: io.cwd })) {
                results.push(r);
                lines.push(`${r.status}: ${r.file}`);
              }
            } else {
              throw new UsageError(`suggest install supports --target opencode or claude, not "${t}". Other agents: run citecache suggest <query> from a hook.`);
            }
          }
          if (o.json) out(JSON.stringify(results));
          else out(lines.join("\n") + (results.length ? "\nRestart OpenCode. Each web search query is sent to Citecache; disable with CITECACHE_SUGGEST=0." : ""));
          return EXIT.ok;
        }
        if (text.length < 3) throw new UsageError("usage: citecache suggest <query>   or   citecache suggest install|hook");
        const opts = optionsFromEnv(io.env);
        const r = await fetchSuggest(text.slice(0, 200), {
          apiUrl: o.api ?? opts.apiUrl,
          apiKey: o.key ?? opts.apiKey,
          timeoutMs: opts.timeoutMs,
          limit: int(o.limit, "limit", 1, 5),
          fetch: io.fetch,
          userAgent: `citecache-cli/${VERSION}`,
        });
        if (r === null) throw new ApiError("Citecache suggest: no answer (network, timeout or quota)", 0);
        if (o.json) out(JSON.stringify(r));
        else out(formatSuggest(r, { how: "citecache get <id>" }) || `No cached brief for "${r.query}".${r.queued ? " Noted for research." : ""}`);
        return r.suggestions.length ? EXIT.ok : EXIT.notFound;
      }
      case "skill": {
        const sub = rest[0];
        if (sub === "print") {
          out(readSkill());
          return EXIT.ok;
        }
        if (sub === "targets") {
          const rows = Object.entries(TARGETS).map(([name, t]) => ({ name, path: `~/${t.user}`, project: t.project ?? null, tools: t.tools }));
          out(o.json ? JSON.stringify(rows) : rows.map((r) => `${r.name.padEnd(12)} ${r.path.padEnd(32)} ${r.tools}`).join("\n") + "\nOther agents: npx skills add Citecache/citecache-cli, or citecache skill install --dir <folder>.");
          return EXIT.ok;
        }
        if (sub !== "install") throw new UsageError("usage: citecache skill install [--target agents,claude,...|all|detect] [--project] [--dir <path>]   or   citecache skill print|targets");
        const requested = (o.target ?? "agents").split(",").map((x) => x.trim()).filter(Boolean);
        const names = new Set<Target>();
        for (const t of requested) {
          if (t === "all" || t === "detect") ALL_TARGETS.forEach((x) => names.add(x));
          if (t === "detect") detectTargets(io.home).forEach((x) => names.add(x));
          if (t !== "all" && t !== "detect") {
            if (!(t in TARGETS)) throw new UsageError(`unknown target "${t}". Run citecache skill targets.`);
            names.add(t);
          }
        }
        if (o.project) for (const t of names) if (!TARGETS[t].project) throw new UsageError(`--project is not supported for ${t}; use --dir <project skills folder>`);
        const files = o.dir
          ? [{ file: `${o.dir.replace(/\/+$/, "")}/citecache/SKILL.md`, tools: "custom directory" }]
          : [...names].map((t) => ({ file: skillPath(t, { project: o.project, home: io.home, cwd: io.cwd }), tools: TARGETS[t].tools }));
        const content = readSkill();
        const results = files.map((f) => ({ ...f, status: installSkill(f.file, content, o.force) }));
        if (o.json) out(JSON.stringify(results));
        else out(results.map((r) => `${r.status}: ${r.file}  (${r.tools})`).join("\n") + "\nRestart or reload your agent so it picks up the skill.");
        return EXIT.ok;
      }
      default:
        throw new UsageError(`unknown command "${cmd}". Run citecache --help.`);
    }
  } catch (e) {
    if (e instanceof UsageError) {
      io.stderr(e.message + "\n");
      return EXIT.usage;
    }
    if (e instanceof ApiError) {
      io.stderr(e.message + "\n");
      return EXIT.error;
    }
    io.stderr(`citecache: ${(e as Error).message}\n`);
    return EXIT.error;
  }
}
