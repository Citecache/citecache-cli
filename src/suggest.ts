/** Installs suggest mode for OpenCode: the plugin file and its shared core, copied from this package. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Finds a file shipped under plugins/ in the repository or the npm package. */
export function pluginFile(rel: string): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 4; i++) {
    const p = join(dir, "plugins", rel);
    if (existsSync(p)) return p;
    dir = resolve(dir, "..");
  }
  throw new Error(`bundled plugins/${rel} not found`);
}

function write(file: string, content: string): "created" | "updated" | "unchanged" {
  if (existsSync(file)) {
    if (readFileSync(file, "utf8") === content) return "unchanged";
    writeFileSync(file, content);
    return "updated";
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return "created";
}

/**
 * OpenCode loads `.js` files from `<config>/plugins/`. The plugin imports `../citecache/suggest-core.mjs`,
 * kept outside `plugins/` so OpenCode does not load it as a plugin of its own.
 */
export function installOpencodeSuggest(opts: { project?: boolean; home?: string; cwd?: string } = {}) {
  const base = opts.project ? join(opts.cwd ?? process.cwd(), ".opencode") : join(opts.home ?? homedir(), ".config/opencode");
  return [
    { file: join(base, "citecache/suggest-core.mjs"), src: "citecache-suggest/hooks/suggest-core.mjs" },
    { file: join(base, "plugins/citecache-suggest.js"), src: "opencode/citecache-suggest.js" },
  ].map((f) => ({ file: f.file, status: write(f.file, readFileSync(pluginFile(f.src), "utf8")) }));
}
