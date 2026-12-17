// Citecache suggest mode for OpenCode. Installed by `citecache suggest install --target opencode` into
// <config>/plugins/, with suggest-core.mjs in <config>/citecache/. After a web search (websearch or a
// search-like MCP tool), appends the cached evidence briefs that cover the query to the tool output.
// Sends each web search query to citecache.com. Disable with CITECACHE_SUGGEST=0.
import { opencodeAfter } from "../citecache/suggest-core.mjs";

export const CitecacheSuggest = async () => ({
  "tool.execute.after": async (input, output) => {
    try {
      await opencodeAfter(input, output, process.env);
    } catch {
      /* never break the tool call */
    }
  },
});
