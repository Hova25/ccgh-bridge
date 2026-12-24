import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { contentRoot, repositoryRoot } from "../src/project";

export type NamedFile = {
  // Absolute, with forward slashes.
  file: string;
  // Where the rules ask about the repository: the one that holds the file under that name, or the
  // session's directory when none does.
  directory: string;
};

const deepestExisting = (path: string): string => {
  let at = path;

  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);

  return at;
};

// One directory answers to several names: other capitals on Windows and macOS, a link, the short
// name Windows keeps. The disk knows the real one. What does not exist yet has only the name given.
export const onDisk = (path: string): string => {
  const existing = deepestExisting(path);

  try {
    return join(realpathSync.native(existing), relative(existing, path));
  } catch {
    return path;
  }
};

const within = ({ directory, path }: { directory: string; path: string }): string | null => {
  const inside = relative(directory, path);

  return inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)
    ? null
    : inside;
};

const repositoryOf = (path: string): string | null => {
  try {
    return repositoryRoot({ from: deepestExisting(dirname(path)) });
  } catch {
    return null;
  }
};

// The rules look for the name ccgh.json gives the content directory, whatever the disk calls it.
const asContent = ({ repository, real }: { repository: string; real: string }): string | null => {
  const content = contentRoot({ from: repository });
  const inside = within({ directory: onDisk(content), path: real });

  return inside === null ? null : join(content, inside);
};

// The session may be open in the clone while the file sits in a worktree beside it, so each name
// comes with the repository that holds it. The name given is kept beside the disk's own, because it
// means something by itself: a CLAUDE.md that links to AGENTS.md is still read as CLAUDE.md.
export const namesOf = ({ file, cwd }: { file: string; cwd: string }): NamedFile[] => {
  const given = resolve(cwd, file);
  const real = onDisk(given);

  const names = [given, real].flatMap((path) => {
    const repository = repositoryOf(path);
    const content = repository === null ? null : asContent({ repository, real });

    return (content === null ? [path] : [path, content]).map((name) => ({
      file: name.split(sep).join("/"),
      directory: repository ?? cwd,
    }));
  });

  return names.filter(
    (name, index) =>
      names.findIndex(
        ({ file: other, directory }) => other === name.file && directory === name.directory,
      ) === index,
  );
};
