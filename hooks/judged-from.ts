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

// A worktree removed under a running session leaves a directory that is gone, or empty on Windows.
// Judged there, every command was refused, the one that leaves it included. The rules are those of
// the repository the session was opened in, all of them, or none could be asked.
export const judgedFrom = ({
  directory,
  session,
}: {
  directory: string;
  session: string;
}): string | null => [directory, session].find(inRepository) ?? null;

export const noRepository = (directory: string): string =>
  `ccgh found no repository in \`${visible(directory)}\`, nor in the directory this session was opened in. One of them may have been deleted. Open a new Claude Code session in the clone.`;
