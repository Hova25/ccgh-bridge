import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { configurationFile, parseConfiguration } from "./configuration-file";

// A consuming repository usually documents itself in `docs/` already, and every file it
// keeps there would otherwise be read as content and reported as unrecognised. The harness
// takes a directory of its own inside it.
export const defaultContent = "docs/ccgh-bridge";

export const repositoryRoot = ({ from }: { from: string }): string => {
  const start = resolve(from);
  let directory = start;
  let parent = dirname(directory);

  while (directory !== parent) {
    if (existsSync(join(directory, ".git"))) return directory;

    directory = parent;
    parent = dirname(directory);
  }

  throw new Error(`no repository above ${start}: no .git found`);
};

export const contentRoot = ({ from }: { from: string }): string => {
  const root = repositoryRoot({ from });
  const file = join(root, configurationFile);

  if (!existsSync(file)) return join(root, defaultContent);

  const { content } = parseConfiguration(readFileSync(file, "utf8"));

  if (content === undefined) return join(root, defaultContent);

  return isAbsolute(content) ? content : join(root, content);
};

// The content root as the rules see it: relative to the repository, with forward slashes on
// every platform, because it is matched against git's paths and prefixed onto them.
export const contentDirectory = ({ from }: { from: string }): string =>
  relative(repositoryRoot({ from }), contentRoot({ from })).split(sep).join("/");
