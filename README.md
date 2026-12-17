<p align="center">
  <a href="https://citecache.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Citecache/citecache-cli/main/assets/citecache-logo-dark-1200.png">
      <img alt="Citecache" src="https://raw.githubusercontent.com/Citecache/citecache-cli/main/assets/citecache-logo-light-1200.png" width="300">
    </picture>
  </a>
</p>

# citecache (CLI)

Command-line client for [Citecache](https://citecache.com): sourced, graded and dated evidence briefs, a knowledge cache your AI agent can query before it runs ten web searches. Zero dependencies, Apache-2.0.

```bash
npx -y citecache ask "does chain of thought improve LLM reasoning"
```

## Commands

| Command | What it prints |
|---|---|
| `citecache ask <question>` | Searches, then prints the best brief as Markdown, with other candidates |
| `citecache search <query>` | Candidates: id, title, standing, confidence, source count, age, one-line answer |
| `citecache get <id>` | One brief (Markdown, or JSON with `--json`), capped by `--max-chars` |
| `citecache request <query> --context "<why>"` | Queues a missing or stale topic for research |
| `citecache suggest <query>` | Suggest mode: compact list of briefs that cover a web search; a miss is noted for research |
| `citecache suggest install` | Installs suggest mode for OpenCode (see below) |
| `citecache skill install` | Installs the agent skill (see below) |
| `citecache skill print` | Prints the skill (`SKILL.md`) |

Options: `--json`, `--limit <n>`, `--max-age <days>`, `--max-chars <n>`, `--api <url>` (or `CITECACHE_API_URL`), `--key <key>` (or `CITECACHE_API_KEY`). `citecache --help` lists them all.

Exit codes: `0` found, `3` nothing cached or unknown id, `1` error (network, quota), `2` bad usage.

Free: 20 calls a day per IP, no account. Never put personal data in a query.

## Teach your agent to use it

The package ships an [Agent Skill](https://agentskills.io) that tells the agent when to call the CLI and how to cite what it returns.

| Agent | Install |
|---|---|
| Claude Code | `claude plugin marketplace add Citecache/citecache-cli` then `claude plugin install citecache@citecache` (or `npx -y citecache skill install --target claude`) |
| OpenCode | `npx -y citecache skill install --target opencode` (or the default `~/.agents/skills`, which OpenCode also reads) |
| oh-my-opencode (omo) | Same as OpenCode: omo runs inside OpenCode and loads its skills (and `~/.claude/skills`) |
| pi | `pi install npm:citecache` (this package is a pi package; or `pi install git:github.com/Citecache/citecache-cli`) or `npx -y citecache skill install` (`~/.agents/skills`) |
| Codex, Gemini CLI, Cursor, GitHub Copilot, Windsurf, Amp, Goose, Roo Code, Kilo Code, Kiro, Continue, Droid, Qwen Code, Junie, Crush, Antigravity | `npx -y citecache skill install --target codex` (or `gemini`, `cursor`, `copilot`, ...); `citecache skill targets` lists the folders |
| Every agent found on this machine | `npx -y citecache skill install --target detect` |
| 40+ other agents | `npx skills add Citecache/citecache-cli` ([skills](https://github.com/vercel-labs/skills) installer, reads our plugin manifest) |
| Anything else | `npx -y citecache skill install --dir <its skills directory>` |

`--target` takes a comma-separated list. `all` writes the three shared folders (`~/.agents/skills`, `~/.claude/skills`, `~/.config/opencode/skills`); `detect` adds every agent whose config folder exists. `--project` (agents, claude, opencode) writes into the current project instead of your home directory. Re-running the command updates the skill in place.

## Suggest mode (opt-in)

With suggest mode, every time your agent starts a web search, it also sees the Citecache briefs that already cover the topic, before it reads ten pages. When nothing matches, the query is noted so the daily research run can cover it once it comes up again.

| Agent | Install |
|---|---|
| Claude Code | `claude plugin marketplace add Citecache/citecache-cli` then `claude plugin install citecache-suggest@citecache` (a `PreToolUse` hook on `WebSearch` and search MCP tools) |
| OpenCode 1.x and 2.x | `npx -y citecache suggest install` (writes `~/.config/opencode/plugins/citecache-suggest.js`; `--project` for `.opencode/`) |
| Anything with hooks | call `npx -y citecache suggest "<query>"`, or for Claude-style hook JSON on stdin `npx -y citecache suggest hook claude-code` |

What it does and does not do:

- It sends each web search query of your agent to `citecache.com/api/suggest` (personal data such as e-mails and phone numbers is scrubbed server-side). Install it only if that is fine for your work.
- It never blocks or changes the web search. It waits at most 2.5 seconds and stays silent on a miss, an error or a quota answer.
- It has its own daily quota (300 lookups a day without a key), separate from the 20 search calls.
- Turn it off with `CITECACHE_SUGGEST=0`. `CITECACHE_API_URL` and `CITECACHE_API_KEY` apply as for the CLI.

## MCP

The same briefs are served by a hosted MCP server, no install and no key: `https://citecache.com/mcp` (streamable HTTP, tools `search_evidence`, `get_evidence`, `request_research`).

```bash
claude mcp add --transport http --scope user citecache https://citecache.com/mcp
```

Other clients: see [citecache.com/docs](https://citecache.com/docs/), or let your agent follow [citecache.com/setup.md](https://citecache.com/setup.md). It is listed in the [official MCP Registry](https://registry.modelcontextprotocol.io) as `com.citecache/citecache`; `server.json` in this repository is that listing, published by `.github/workflows/publish-mcp.yml`.

## How it works

The CLI calls the public REST API at `https://citecache.com` (`/api/search`, `/api/evidence/<id>`, `/api/requests`, documented in [/openapi.json](https://citecache.com/openapi.json)). It sends no telemetry. Queries are logged by the service in normalised form to decide which topics to research next; see the [privacy policy](https://citecache.com/privacy/).

## Develop

```bash
npm ci
npm run check     # typecheck + tests (offline: recorded API responses in test/fixtures.json)
npm run build     # dist/
node dist/bin.js ask "lutetium hydride superconductor" --api http://localhost:8787
```

The skill lives in `plugins/citecache/skills/citecache/SKILL.md`; the Claude Code plugin is `plugins/citecache`, listed by `.claude-plugin/marketplace.json`. Issues and pull requests welcome.

## License

Apache-2.0. This repository holds the client only; the Citecache service and its briefs are operated separately.
