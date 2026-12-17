// Citecache suggest mode for OpenCode 1.x and 2.x. Installed by `citecache suggest install --target opencode`
// into <config>/plugins/, with suggest-core.mjs in <config>/citecache/. After a web search (websearch or a
// search-like MCP tool), appends the cached evidence briefs that cover the query to the result the model reads.
// Sends each web search query to citecache.com. Disable with CITECACHE_SUGGEST=0.
//
// One default export serves both plugin APIs: 2.x calls setup(ctx) (needs id + setup), 1.x calls server()
// and reads its hooks. Never throws into the tool call.
import { opencodeAfter, opencodeV2After } from "../citecache/suggest-core.mjs";

export default {
  id: "citecache-suggest",
  setup(ctx) {
    ctx.tool.hook("execute.after", async (event) => {
      try {
        await opencodeV2After(event, process.env);
      } catch {
        /* never break the tool call */
      }
    });
  },
  server: async () => ({
    "tool.execute.after": async (input, output) => {
      try {
        await opencodeAfter(input, output, process.env);
      } catch {
        /* never break the tool call */
      }
    },
  }),
};
