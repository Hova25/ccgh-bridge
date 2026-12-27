import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { messageOf } from "../errors";
import { packageManagerOf } from "../package-manager";

// The scripts that check rather than build or serve, in the order a reader would run them.
const checking = ["lint", "format:check", "typecheck", "test", "check", "verify"];

const runner = { bun: "bun run", pnpm: "pnpm", yarn: "yarn", npm: "npm run" } as const;

const template = fileURLToPath(new URL("../templates/adoption/task.md", import.meta.url));

const scriptsOf = ({ repository }: { repository: string }): Record<string, string> => {
  const source = readFileSync(join(repository, "package.json"), "utf8");

  try {
    return JSON.parse(source).scripts ?? {};
  } catch (error) {
    throw new Error(`package.json is not valid JSON: ${messageOf(error)}`);
  }
};

export const checkProposal = ({ repository }: { repository: string }): string[] => {
  const manager = packageManagerOf({ repository });

  if (!manager) return [];

  const scripts = scriptsOf({ repository });

  return checking.filter((name) => name in scripts).map((name) => `${runner[manager]} ${name}`);
};

const proposed = (proposal: string[]): string =>
  proposal.length === 0
    ? "No `package.json` was found, so nothing is proposed: list the repository's own check commands, or none."
    : proposal.map((command) => `- \`${command}\``).join("\n");

// The one task that chooses the checks, whoever asks for it: an adoption, or the first iteration of
// a project that started empty. `source` names what wrote the files the task changes.
export const checksTask = ({
  proposal,
  order,
  source,
}: {
  proposal: string[];
  order: number;
  source: string;
}): string =>
  readFileSync(template, "utf8")
    .replaceAll("__ORDER__", String(order))
    .replaceAll("__SOURCE__", source)
    .replaceAll("__PROPOSAL__", proposed(proposal));
