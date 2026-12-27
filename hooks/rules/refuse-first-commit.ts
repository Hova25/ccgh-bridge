import { isBranchName } from "../../src/configuration";
import { visible } from "../../src/visible";
import type { Decide } from "../context";
import { isFirstCommit } from "../first-commit";
import { commandText, readCommits } from "../read-commits";

export const decide: Decide = ({ input, context }) => {
  if (!isFirstCommit({ input, context })) return null;

  // A name baseBranch would refuse stands for main, as in protect-main-branch, never echoed.
  const { base: named } = context.configuration();
  const branch = context.currentBranch();
  const base = isBranchName(named) ? named : "main";

  // Without a base, the branch being born is the one: git init still names it master by default.
  if (named !== undefined && branch !== base) {
    return [
      `Refusing the first commit of this repository on ${visible(branch)}: its base branch is ${base} ("base" in ccgh.json).`,
      "Nothing is committed yet, so the branch can still take that name, keeping what is staged:",
      `  git branch -m ${base}`,
    ].join("\n");
  }

  const { commits, readable } = readCommits(commandText(input));

  if (commits !== 1 || !readable) {
    return [
      "Refusing the first commit of this repository: what this command records cannot be shown.",
      "Run git add first, then git commit in a command of its own, without -a or paths.",
    ].join("\n");
  }

  // Claude Code 2.1.318 does ask in this mode, but its documentation does not promise it.
  if (input.permission_mode === "bypassPermissions") {
    return [
      "Refusing the first commit of this repository in bypassPermissions mode: the user has to confirm it,",
      "and that mode is not documented to ask. They run it in their own terminal, or leave this mode and ask again.",
    ].join("\n");
  }

  return null;
};
