import { configuration, isBranchName } from "./configuration";
import type { Run } from "./default-branch";
import { messageOf } from "./errors";
import { nameInCommand } from "./name-in-command";
import { visible } from "./visible";

export type Start = {
  base: string;
  remotes: string[];
  // True only when gh says that no remote is on GitHub.
  elsewhere: boolean;
};

const network = 30_000;

// gh's own words for a clone whose remotes are all on another host. Any other failure leaves the
// question open, and an open question is refused rather than guessed.
const noGitHubHost = /none of the git remotes configured .* point to a known GitHub host/;

// Empty only when git answers and knows no commit, on any branch, tag or remote branch: a git that
// fails says nothing of the repository.
export const isEmptyRepository = ({
  repository,
  run,
}: {
  repository: string;
  run: Run;
}): boolean => {
  try {
    const args = ["rev-list", "--all", "--max-count=1"];

    return run({ command: "git", args, cwd: repository }).trim() === "";
  } catch {
    return false;
  }
};

const refuseCommits = ({
  repository,
  run,
  remote,
}: {
  repository: string;
  run: Run;
  remote: string;
}): void => {
  let refs: string;

  try {
    refs = run({
      command: "git",
      args: ["ls-remote", "--", remote],
      cwd: repository,
      timeout: network,
    });
  } catch (error) {
    throw new Error(
      `cannot read the remote ${visible(remote)}, so cannot tell whether it is empty: ${messageOf(error).trimEnd()}`,
    );
  }

  if (refs.trim() !== "") {
    throw new Error(
      [
        `the remote ${visible(remote)} already has commits, so this project is not empty.`,
        "Bring them here, switch to its default branch, then run ccgh init again to adopt it:",
        `  git fetch ${nameInCommand({ name: remote, placeholder: "remote" })}`,
        "  git switch <branch>",
      ].join("\n"),
    );
  }
};

const branchOnGitHub = ({ repository, run }: { repository: string; run: Run }): string | null => {
  // REST rather than gh repo view: for an empty repository, only REST names the default branch.
  const args = ["api", "repos/{owner}/{repo}", "--jq", ".default_branch"];

  try {
    return run({ command: "gh", args, cwd: repository, timeout: network }).trim();
  } catch (error) {
    const said = messageOf(error).trimEnd();

    if (noGitHubHost.test(said)) return null;

    throw new Error(
      [
        "a remote is configured, and GitHub did not say which branch is its default:",
        said,
        'Sign in with gh auth login, or name the branch in ccgh.json: { "base": "<branch>" }',
      ].join("\n"),
    );
  }
};

export const startingBranch = ({ repository, run }: { repository: string; run: Run }): Start => {
  const git = (...args: string[]) => run({ command: "git", args, cwd: repository }).trim();
  const current = git("symbolic-ref", "-q", "HEAD").replace(/^refs\/heads\//, "");
  const remotes = git("remote").split(/\r?\n/).filter(Boolean);
  const { base: named } = configuration({ from: repository });

  // Read before anything is asked of the network: a name ccgh cannot use is refused at once.
  if (named !== undefined && !isBranchName(named)) {
    throw new Error(`ccgh.json: base ${JSON.stringify(named)} is not a plain branch name`);
  }

  for (const remote of remotes) refuseCommits({ repository, run, remote });

  // gh answers for one remote of its own choosing, upstream before origin.
  if (named === undefined && remotes.length > 1) {
    throw new Error(
      [
        `several remotes are configured: ${remotes.map(visible).join(", ")}. ccgh does not guess which one holds the base branch.`,
        'Name the branch in ccgh.json, then run ccgh init again: { "base": "<branch>" }',
      ].join("\n"),
    );
  }

  const answered = named ?? (remotes.length > 0 ? branchOnGitHub({ repository, run }) : null);
  const base = answered ?? current;

  if (!isBranchName(base)) {
    throw new Error(
      [
        `${visible(base)} is not a branch name ccgh can write in a workflow.`,
        "Rename it to a plain one, such as main: letters, digits, and . _ + / -",
      ].join("\n"),
    );
  }

  if (base !== current) {
    throw new Error(
      [
        `the base branch is ${base}, and git is on ${visible(current)}.`,
        "Nothing is committed yet, so the branch can still take that name:",
        `  git branch -m ${base}`,
      ].join("\n"),
    );
  }

  return { base, remotes, elsewhere: remotes.length > 0 && answered === null };
};
