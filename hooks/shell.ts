import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { configuration } from "../src/configuration";
import { gitHookState } from "../src/git-hooks";
import { contentDirectory, repositoryRoot } from "../src/project";
import { refusalIn, refusalOf } from "../src/refused-program";
import { readCheck } from "./check-command";
import { native } from "./commit";
import type { Context } from "./context";
import { isHeld } from "./written-file";

export const project = (): string => process.env.CLAUDE_PROJECT_DIR ?? process.cwd();

const attempt = ({
  command,
  args,
  cwd,
}: {
  command: string;
  args: string[];
  cwd: string;
}): string => {
  try {
    execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

    return "";
  } catch (error) {
    const failure = error as {
      stdout?: string | null;
      stderr?: string | null;
      status?: number | null;
      code?: string;
    };
    const output = `${failure.stdout ?? ""}${failure.stderr ?? ""}`.trim();

    // An empty report reads as a pass. A check that could not start, or failed without a word,
    // must still say so, or a typo in ccgh.json silently turns every check off.
    if (output) {
      const refusal = refusalIn({ report: output });

      return refusal ? `${refusal}\n\n${output}` : output;
    }

    const refusal = refusalOf({ code: failure.code, program: command });

    if (refusal) return refusal;

    const ran = [command, ...args].join(" ");

    return failure.status == null
      ? `${ran}: could not run (${failure.code ?? "unknown error"})`
      : `${ran}: exited with ${failure.status} and printed nothing`;
  }
};

// The world as seen from the directory the command runs in, which is not always the session's.
export const shell = ({ directory }: { directory: string }): Context => {
  const git = (...args: string[]): string =>
    execFileSync("git", args, { cwd: directory, encoding: "utf8" });

  // Neither rev-parse --abbrev-ref, which fails before the first commit, nor --short: both answer
  // heads/main once a tag is named main, and the base is no longer recognised.
  const currentBranch = (): string => {
    try {
      return git("symbolic-ref", "-q", "HEAD")
        .trim()
        .replace(/^refs\/heads\//, "");
    } catch (error) {
      // git's own answer for a detached HEAD; any other status is a failure.
      if ((error as { status?: number | null }).status === 1) return "HEAD";

      throw error;
    }
  };

  return {
    currentBranch,
    hasCommits: () => git("rev-list", "--all", "--max-count=1").trim() !== "",
    stagedFiles: () =>
      git("diff", "--cached", "-z", "--name-only", "--diff-filter=d").split("\0").filter(Boolean),
    stagedChanges: () =>
      git("diff", "--cached", "-z", "--name-only", "--no-renames").split("\0").filter(Boolean),
    check: () =>
      (configuration({ from: directory }).check ?? [])
        .map((command) => {
          const check = readCheck(command);

          if ("refusal" in check) return `${JSON.stringify(command)} ${check.refusal}`;

          const [name, ...args] = check.words;

          return attempt({
            command: name as string,
            args,
            cwd: repositoryRoot({ from: directory }),
          });
        })
        .join("\n")
        .trim(),
    content: () => contentDirectory({ from: directory }),
    repository: () => repositoryRoot({ from: directory }),
    fileExists: (file) => existsSync(file),
    isHeld,
    isMerging: () =>
      existsSync(resolve(directory, git("rev-parse", "--git-path", "MERGE_HEAD").trim())),
    commitMessageHook: () => gitHookState({ directory, name: "commit-msg" }),
    textOf: (file) => {
      try {
        return readFileSync(resolve(directory, native(file)), "utf8");
      } catch {
        return null;
      }
    },
    configuration: () => configuration({ from: directory }),
  };
};
