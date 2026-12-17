#!/usr/bin/env node
// Claude Code PreToolUse hook (plugin citecache-suggest). Reads the hook JSON on stdin and prints
// additionalContext when a Citecache brief covers the web search. Silent and exit 0 on any failure.
import { claudeCodeHook } from "./suggest-core.mjs";

let data = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (data += c));
process.stdin.on("end", async () => {
  try {
    const out = await claudeCodeHook(data, process.env);
    if (out) process.stdout.write(out);
  } catch {
    /* never block the search */
  }
});
