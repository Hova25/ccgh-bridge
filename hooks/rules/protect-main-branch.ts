import { commitCommand } from "../commit";
import type { Decide } from "../context";

export const decide: Decide = ({ input, context }) => {
  const command = input?.tool_input?.command ?? "";

  if (!commitCommand.test(command)) return null;

  // Read through the context rather than baseBranch, because a rule never reads files itself;
  // the default is the one baseBranch applies.
  const base = context.configuration().base ?? "main";

  if (context.currentBranch() !== base) return null;

  return [
    `Refusing to commit while ${base} is checked out.`,
    "Work in a worktree named after the iteration, or at least on its branch:",
    `  git worktree add ../worktrees/<domain>-<iteration> -b <domain>/<iteration> ${base}`,
    "  git switch -c <domain>/<iteration>",
  ].join("\n");
};
