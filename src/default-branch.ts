import { execFileSync } from "node:child_process";
import { isBranchName } from "./configuration";

export type Run = (input: {
  command: string;
  args: string[];
  cwd: string;
  timeout?: number;
}) => string;

export const shellRun: Run = ({ command, args, cwd, timeout }) =>
  execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout,
  }).trim();

export const answerOf = ({ run, input }: { run: Run; input: Parameters<Run>[0] }): string => {
  try {
    return run(input).trim();
  } catch {
    return "";
  }
};

// origin/HEAD first because it needs no network; some clones lack it, and only then is GitHub
// asked. When neither answers, refusing is the caller's decision, not a guess made here.
export const detectBase = ({
  repository,
  run,
}: {
  repository: string;
  run: Run;
}): string | null => {
  const local = answerOf({
    run,
    input: {
      command: "git",
      args: ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
      cwd: repository,
    },
  });

  const named = local.replace(/^origin\//, "");

  if (isBranchName(named)) return named;

  const remote = answerOf({
    run,
    input: {
      command: "gh",
      args: ["repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"],
      cwd: repository,
    },
  });

  return isBranchName(remote) ? remote : null;
};
