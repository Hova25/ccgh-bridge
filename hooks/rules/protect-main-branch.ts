import { isBranchName } from "../../src/configuration";
import { commitCommand } from "../commit";
import type { Decide } from "../context";

export const decide: Decide = ({ input, context }) => {
  const command = input?.tool_input?.command ?? "";

  if (!commitCommand.test(command)) return null;

  // Read through the context rather than baseBranch, because a rule never reads files itself.
  // A name baseBranch would refuse guards main, as a missing one does, and is never echoed.
  const named = context.configuration().base;
  const base = isBranchName(named) ? named : "main";

  if (context.currentBranch() !== base) return null;

  // Nothing to cut a branch from yet: refuse-first-commit and confirm-first-commit decide.
  if (!context.hasCommits()) return null;

  return [
    `Refusing to commit while ${base} is checked out.`,
    "Work in a worktree named after the iteration, or at least on its branch:",
    `  git worktree add ../worktrees/<domain>-<iteration> -b <domain>/<iteration> ${base}`,
    "  git switch -c <domain>/<iteration>",
  ].join("\n");
};
