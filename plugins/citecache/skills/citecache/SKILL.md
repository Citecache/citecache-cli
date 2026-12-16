---
name: citecache
description: Look up sourced, graded and dated evidence briefs (a knowledge cache for grounding answers) with the citecache CLI before doing your own web search. Use when the user asks for evidence, sources, references, "is it true that", "does X work", the state of research, benchmarks, adoption or consensus on a public topic (AI, science, health claims, tech trends, crypto metrics). Not for private data, the user's own files, live prices or breaking news.
license: Apache-2.0
compatibility: Needs Node.js 22.5+ and npx. Network access to citecache.com, or --offline for the bundled briefs.
---

# Citecache: evidence briefs in one call

Citecache is a cache of evidence briefs. Each brief has a short answer, claims with a source URL and a date, the evidence kind, peer-review status checked against OpenAlex, Crossref or arXiv, proof-of-concept status, the consensus standing (consensus, emerging, contested, refuted, unclear), dissent, and freshness. One lookup costs about 1,700 tokens, versus about 30,000 for a search-and-read loop.

## When to use it

Use it first when the user wants facts backed by sources on a public topic:

- "Is it true that...", "does X really work", "what does the research say about..."
- The state of research, benchmarks, adoption, consensus or controversy on a topic.
- You are about to run several web searches to gather evidence.

Do not use it for private or personal data, the user's own code or files, real-time prices or quotes, or news from the last few hours.

## How to call it

Run the CLI with `npx` (no install, no account):

```bash
npx -y citecache ask "does chain of thought improve LLM reasoning"
```

`ask` searches and prints the best brief as Markdown. The step-by-step commands:

```bash
npx -y citecache search "room temperature superconductor lutetium"   # candidates: id, standing, confidence, age
npx -y citecache get lutetium-hydride-room-temperature-superconductor  # one brief, Markdown
npx -y citecache get <id> --max-chars 3000                             # smaller brief
npx -y citecache request "is creatine safe for kidneys" --context "user asked in a health chat"
```

Add `--json` to any command for machine-readable output. Add `--offline` to search only the briefs bundled with the package (no network). The free tier allows 20 calls a day per IP; set `CITECACHE_API_KEY` for a higher quota.

Without Node.js, or if `npx` cannot fetch the package, call the REST API directly:

```bash
curl -s "https://citecache.com/api/search?q=lutetium+hydride+superconductor&limit=3"
curl -s "https://citecache.com/api/evidence/<id>?format=markdown&max_chars=4000"
```

Exit codes: `0` found, `3` nothing cached or not found, `1` error (network, quota), `2` bad usage.

## How to use the answer

1. Quote claims with their source URL and date, exactly as the brief gives them. Never add citations that are not in the brief.
2. Report the standing and confidence: "refuted, high confidence" is the answer, not a detail.
3. If the brief is marked `STALE` or `stale: true`, say it may be outdated. Do not present it as current.
4. Grades are machine-extracted, not a systematic review. Say so when the decision matters (health, money, safety).
5. If nothing is cached (exit code 3, `miss`), tell the user. The query is queued for research automatically; you can add context with `request`. Then fall back to your usual web search if the user needs an answer now.
6. Never put personal data, secrets or private documents in a query or in `--context`.
