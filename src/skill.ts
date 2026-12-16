/** Install the bundled Agent Skill (skills/citecache/SKILL.md) where agents look for skills. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SKILL_NAME = "citecache";

/**
 * Skill directories by target (home-relative). `agents` (~/.agents/skills) is the shared location read by
 * OpenCode, oh-my-opencode, pi, Cline, Warp and others. Paths for the other agents follow each tool's docs
 * as listed by the `skills` installer (github.com/vercel-labs/skills); `npx skills add Citecache/citecache-cli`
 * covers every agent not listed here.
 */
export const TARGETS: Record<string, { user: string; project?: string; tools: string }> = {
  agents: { user: ".agents/skills", project: ".agents/skills", tools: "OpenCode, oh-my-opencode, pi, Cline, Warp" },
  claude: { user: ".claude/skills", project: ".claude/skills", tools: "Claude Code (also read by OpenCode and oh-my-opencode)" },
  opencode: { user: ".config/opencode/skills", project: ".opencode/skills", tools: "OpenCode, oh-my-opencode" },
  pi: { user: ".pi/agent/skills", tools: "pi" },
  codex: { user: ".codex/skills", tools: "OpenAI Codex" },
  gemini: { user: ".gemini/skills", tools: "Gemini CLI" },
  cursor: { user: ".cursor/skills", tools: "Cursor" },
  copilot: { user: ".copilot/skills", tools: "GitHub Copilot" },
  windsurf: { user: ".codeium/windsurf/skills", tools: "Windsurf" },
  amp: { user: ".config/agents/skills", tools: "Amp, Kimi Code CLI" },
  goose: { user: ".config/goose/skills", tools: "Goose" },
  roo: { user: ".roo/skills", tools: "Roo Code" },
  kilo: { user: ".kilocode/skills", tools: "Kilo Code" },
  kiro: { user: ".kiro/skills", tools: "Kiro" },
  continue: { user: ".continue/skills", tools: "Continue" },
  droid: { user: ".factory/skills", tools: "Factory Droid" },
  qwen: { user: ".qwen/skills", tools: "Qwen Code" },
  junie: { user: ".junie/skills", tools: "JetBrains Junie" },
  crush: { user: ".config/crush/skills", tools: "Crush" },
  antigravity: { user: ".gemini/antigravity/skills", tools: "Antigravity" },
};

/** Targets written by `--target all`: the shared folders most agents read. */
export const ALL_TARGETS = ["agents", "claude", "opencode"] as const;

export type Target = string;

/** Finds skills/citecache/SKILL.md next to the built CLI (npm package) or in the repository (plugins/citecache/skills). */
export function skillSource(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // Repository copy first (the source of truth while developing), then the copy bundled in the npm package.
  for (const rel of ["plugins/citecache/skills/citecache/SKILL.md", "skills/citecache/SKILL.md"]) {
    let dir = here;
    for (let i = 0; i < 4; i++) {
      const p = join(dir, rel);
      if (existsSync(p)) return p;
      dir = resolve(dir, "..");
    }
  }
  throw new Error("bundled SKILL.md not found");
}

export function readSkill(): string {
  return readFileSync(skillSource(), "utf8");
}

export function skillPath(target: Target, opts: { project?: boolean; home?: string; cwd?: string } = {}): string {
  const t = TARGETS[target];
  if (!t) throw new Error(`unknown target ${target}`);
  if (opts.project && !t.project) throw new Error(`--project is not supported for ${target}; use --dir <project skills folder>`);
  const base = opts.project ? opts.cwd ?? process.cwd() : opts.home ?? homedir();
  return join(base, opts.project ? t.project! : t.user, SKILL_NAME, "SKILL.md");
}

/** Targets whose config folder (the parent of their skills folder) exists: agents that look installed here. */
export function detectTargets(home = homedir()): Target[] {
  return Object.entries(TARGETS)
    .filter(([name, t]) => !(ALL_TARGETS as readonly string[]).includes(name) && existsSync(join(home, dirname(t.user))))
    .map(([name]) => name);
}

export function installSkill(file: string, content = readSkill(), force = false): "created" | "updated" | "unchanged" {
  if (existsSync(file)) {
    const cur = readFileSync(file, "utf8");
    if (cur === content) return "unchanged";
    if (!force && !cur.includes("name: citecache")) throw new Error(`${file} exists and is not a Citecache skill; use --force to overwrite`);
    writeFileSync(file, content);
    return "updated";
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return "created";
}
