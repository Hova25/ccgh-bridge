import { execFileSync } from "node:child_process";
import { hasExitStatus, messageOf } from "../errors";
import { repositoryRoot } from "../project";

type Run = (input: { command: string; args: string[] }) => string;

export const shellIn =
  (cwd: string): Run =>
  ({ command, args }) =>
    execFileSync(command, args, { encoding: "utf8", cwd }).trim();

// Resolved when it runs, not when it loads: the origin computed it from this file's own
// location, which inside a plugin points at the plugin rather than at the repository being
// worked on.
export const shell: Run = (input) => shellIn(repositoryRoot({ from: process.cwd() }))(input);

const BOT_PREFIX = "[bot] ";

export const shipBranchFor = (reference: string): string => `bot/ship/${reference}`;

const standOn = ({ ref, run }: { ref: string; run: Run }): void => {
  run({ command: "git", args: ["fetch", "origin", ref] });
  run({ command: "git", args: ["checkout", "--detach", "FETCH_HEAD"] });
};

const commitWhatApplyChanged = async ({
  apply,
  message,
  run,
}: {
  apply: () => Promise<string[]>;
  message: string;
  run: Run;
}): Promise<string[]> => {
  const files = await apply();

  if (files.length === 0) return [];

  run({ command: "git", args: ["add", ...files] });

  if (run({ command: "git", args: ["diff", "--cached", "--name-only"] }).length === 0) return [];

  run({ command: "git", args: ["commit", "-m", `${BOT_PREFIX}${message}`, "--", ...files] });

  return files;
};

const shipPullRequestOpen = ({ branch, run }: { branch: string; run: Run }): boolean =>
  run({
    command: "gh",
    args: ["pr", "list", "--head", branch, "--state", "open", "--json", "number"],
  }).includes("number");

// Every run stamps synced_at anew, so a rebuilt ship commit always differs from the one already
// pushed. Force-pushing it moved the head of a pull request someone had judged, made
// `--match-head-commit` refuse the merge, and held the new commit's runs for approval again.
const onlySyncedAtWouldChange = ({
  branch,
  files,
  run,
}: {
  branch: string;
  files: string[];
  run: Run;
}): boolean => {
  run({ command: "git", args: ["fetch", "origin", branch] });

  // --quiet rather than --name-only: up to git 2.47 at least, --name-only lists a file whose
  // only change -I ignores, and a runner's git may be that old.
  try {
    run({
      command: "git",
      args: ["diff", "--quiet", "-I", "^ *synced_at:", "FETCH_HEAD", "HEAD", "--", ...files],
    });

    return true;
  } catch (error) {
    if (hasExitStatus(error) && error.status === 1) return false;

    throw error;
  }
};

const openShipPullRequest = ({
  branch,
  message,
  labels,
  base,
  reason,
  run,
}: {
  branch: string;
  message: string;
  labels: string[];
  base: string;
  reason: string;
  run: Run;
}): void => {
  run({
    command: "gh",
    args: [
      "pr",
      "create",
      "--base",
      base,
      "--head",
      branch,
      ...labels.flatMap((label) => ["--label", label]),
      "--title",
      `${BOT_PREFIX}${message}`,
      "--body",
      `${reason} Merging this lands the change on ${base}.`,
    ],
  });
};

const tipOf = ({ branch, run }: { branch: string; run: Run }): string => {
  run({ command: "git", args: ["fetch", "origin", `refs/heads/${branch}`] });

  return run({ command: "git", args: ["rev-parse", "FETCH_HEAD"] });
};

// A branch nobody deleted at the merge still exists, and what is written on it reaches no one.
// The bridge's own commits do not count as work: it may have written there after the merge. Nor
// does a merged pull request prove anything, since the one that validates an iteration comes from
// a branch of the same name.
const everyoneElsesWorkIsOnBase = ({
  reference,
  base,
  run,
}: {
  reference: string;
  base: string;
  run: Run;
}): boolean => {
  const merged = tipOf({ branch: base, run });
  const tip = tipOf({ branch: reference, run });

  return run({ command: "git", args: ["log", "--format=%h %s", `${merged}..${tip}`] })
    .split("\n")
    .filter(Boolean)
    .every((line) => line.slice(line.indexOf(" ") + 1).startsWith(BOT_PREFIX));
};

const pushTo = ({ reference, run }: { reference: string; run: Run }): void => {
  try {
    run({ command: "git", args: ["push", "origin", `HEAD:refs/heads/${reference}`] });
  } catch (error) {
    const detail = messageOf(error);

    throw new Error(
      `push to ${reference} was refused; another run moved it — the next run recomputes\n${detail}`,
    );
  }
};

// Where the clone was standing before the bridge moved it. On a runner the checkout is
// throwaway and nobody notices; in a working clone, leaving it detached silently strands
// whatever the person was doing — which it did, once, to the branch that wrote this comment.
const standingOn = ({ run }: { run: Run }): string => {
  try {
    const branch = run({ command: "git", args: ["rev-parse", "--abbrev-ref", "HEAD"] });

    return branch === "HEAD" ? run({ command: "git", args: ["rev-parse", "HEAD"] }) : branch;
  } catch {
    // A clone whose HEAD points at a branch that has no commits yet: there is nowhere to
    // return to, and asking is not worth failing the mirror over.
    return "";
  }
};

const standBackOn = ({ ref, run }: { ref: string; run: Run }): void => {
  if (!ref) return;

  run({ command: "git", args: ["checkout", ref] });
};

export const commitToIterationBranch = async ({
  reference,
  apply,
  message,
  shipping = false,
  base = "main",
  run = shell,
}: {
  reference: string;
  apply: () => Promise<string[]>;
  message: string;
  shipping?: boolean;
  base?: string;
  run?: Run;
}): Promise<{ branch: string; committed: boolean }> => {
  const was = standingOn({ run });

  try {
    return await commitThere({ reference, apply, message, shipping, base, run });
  } finally {
    standBackOn({ ref: was, run });
  }
};

const commitThere = async ({
  reference,
  apply,
  message,
  shipping,
  base,
  run,
}: {
  reference: string;
  apply: () => Promise<string[]>;
  message: string;
  shipping: boolean;
  base: string;
  run: Run;
}): Promise<{ branch: string; committed: boolean }> => {
  const alive =
    run({ command: "git", args: ["ls-remote", "--heads", "origin", `refs/heads/${reference}`] })
      .length > 0;

  const merged = alive && shipping && everyoneElsesWorkIsOnBase({ reference, base, run });

  if (alive && !merged) {
    standOn({ ref: reference, run });

    if ((await commitWhatApplyChanged({ apply, message, run })).length === 0) {
      return { branch: reference, committed: false };
    }

    pushTo({ reference, run });

    return { branch: reference, committed: true };
  }

  const branch = shipBranchFor(reference);

  standOn({ ref: base, run });

  const files = await commitWhatApplyChanged({ apply, message, run });

  if (files.length === 0) {
    return { branch: reference, committed: false };
  }

  const open = shipPullRequestOpen({ branch, run });

  if (open && onlySyncedAtWouldChange({ branch, files, run })) {
    return { branch, committed: false };
  }

  run({ command: "git", args: ["push", "--force", "origin", `HEAD:refs/heads/${branch}`] });

  if (open) return { branch, committed: true };

  const domain = reference.split("/")[0] as string;

  openShipPullRequest({
    branch,
    message,
    labels: shipping ? [domain, "completed"] : [domain],
    base,
    reason: merged
      ? `The iteration branch \`${reference}\` is merged into ${base}, so nothing written there would reach it.`
      : `The iteration branch \`${reference}\` no longer exists, so the bridge cannot write there.`,
    run,
  });

  return { branch, committed: true };
};
