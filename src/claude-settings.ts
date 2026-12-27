import { readFileSync } from "node:fs";
import { join } from "node:path";

export const projectSettingsFile = ".claude/settings.json";

export type ProjectSettings = {
  enablesCcgh: boolean;
  plugins: string[];
  marketplaces: string[];
  // Names only: `env`, among others, may hold a token.
  otherKeys: string[];
};

const keysOf = (value: unknown): string[] =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? Object.keys(value) : [];

// What the project asks of Claude Code, or null when it asks nothing that can be read.
export const projectSettings = ({ repository }: { repository: string }): ProjectSettings | null => {
  let parsed: Record<string, unknown>;

  try {
    parsed = JSON.parse(readFileSync(join(repository, projectSettingsFile), "utf8"));
  } catch {
    return null;
  }

  const enabled = (parsed?.enabledPlugins ?? {}) as Record<string, unknown>;
  const plugins = keysOf(enabled).filter((name) => enabled[name] === true);

  return {
    enablesCcgh: plugins.some((name) => name.startsWith("ccgh@")),
    plugins,
    marketplaces: keysOf(parsed?.extraKnownMarketplaces),
    otherKeys: keysOf(parsed).filter(
      (key) => key !== "enabledPlugins" && key !== "extraKnownMarketplaces",
    ),
  };
};

export const whyTracked =
  "a session opened in a worktree has none of ccgh's guards unless the worktree carries this file, and a worktree carries only what git tracks";
