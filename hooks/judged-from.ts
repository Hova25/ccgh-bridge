import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { repositoryRoot } from "../src/project";
import { visible } from "../src/visible";

const inRepository = (directory: string): boolean => {
  try {
    repositoryRoot({ from: directory });

    return true;
  } catch {
    return false;
  }
};

const isGone = (directory: string): boolean => {
  try {
    statSync(directory);

    return false;
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as { code?: string }).code ?? "")) return true;

    throw error;
  }
};

// In English whatever the language of the session: its words are read below.
const askGit = (directory: string): void => {
  execFileSync("git", ["rev-parse", "--git-dir"], {
    cwd: directory,
    env: { ...process.env, LC_ALL: "C" },
    stdio: ["ignore", "ignore", "pipe"],
  });
};

const noneAbove = /^fatal: not a git repository \(or any /m;

const holdsNone = ({
  directory,
  ask,
}: {
  directory: string;
  ask: (directory: string) => void;
}): boolean => {
  try {
    ask(directory);

    return false;
  } catch (error) {
    if (noneAbove.test(String((error as { stderr?: unknown }).stderr ?? ""))) return true;

    throw error;
  }
};

// A worktree removed under a running session leaves a directory that is gone, or empty on Windows.
// Judged there, every command was refused, the one that leaves it included. The rules are those of
// the repository the session was opened in, all of them.
//
// Only for a directory that is gone, or that git says is in no repository: an error must not change
// who judges, so any other is thrown and the call is refused. The .git is looked for as well, since
// git says the same of a repository whose HEAD is lost.
export const judgedFrom = ({
  directory,
  session,
  ask = askGit,
}: {
  directory: string;
  session: string;
  ask?: (directory: string) => void;
}): string | null => {
  if (inRepository(directory)) return directory;
  if (!isGone(directory) && !holdsNone({ directory, ask })) return directory;

  return inRepository(session) ? session : null;
};

export const noRepository = (directory: string): string =>
  `ccgh found no repository in \`${visible(directory)}\`, nor in the directory this session was opened in. One of them may have been deleted. Open a new Claude Code session in the clone.`;
