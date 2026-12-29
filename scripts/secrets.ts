#!/usr/bin/env bun
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { argumentBudget, batches } from "../hooks/git/batches";

export const secretsConfiguration = ".secretlintrc.json";

const regularFile = /^100(?:644|755) /;

const git = ({ directory, args }: { directory: string; args: string[] }): string =>
  execFileSync("git", args, { cwd: directory, encoding: "utf8", maxBuffer: 1 << 28 });

const trackedFiles = (root: string): string[] => {
  const entries = git({ directory: root, args: ["ls-files", "--stage", "-z"] }).split("\0");
  const paths = entries
    .filter((entry) => regularFile.test(entry))
    .map((entry) => entry.slice(entry.indexOf("\t") + 1));

  return [...new Set(paths)].filter((path) => existsSync(join(root, path)));
};

// `directory` holds the files and the configuration to judge them with, `root` the secretlint to
// run: the commit hook judges copies of the staged files, away from the repository.
export const lookForSecrets = ({
  root,
  directory,
  paths,
}: {
  root: string;
  directory: string;
  paths: string[];
}): number => {
  const secretlint = join(root, "node_modules", "secretlint", "bin", "secretlint.js");

  if (!existsSync(secretlint)) {
    console.error(`secretlint is not installed in ${join(root, "node_modules")}: run bun install.`);
    return 1;
  }

  // A file git tracks is published whatever .gitignore says of it, so secretlint must not skip it.
  const options = [
    "--no-glob",
    "--no-gitignore",
    "--secretlintrc",
    join(directory, secretsConfiguration),
  ];
  let status = 0;

  for (const batch of batches({ paths, budget: argumentBudget })) {
    const result = spawnSync(process.execPath, [secretlint, ...options, ...batch], {
      cwd: directory,
      stdio: "inherit",
    });

    if (result.status !== 0) status = result.status ?? 1;
  }

  return status;
};

if (import.meta.main) {
  const root = git({ directory: process.cwd(), args: ["rev-parse", "--show-toplevel"] }).trim();

  process.exitCode = lookForSecrets({ root, directory: root, paths: trackedFiles(root) });
}
