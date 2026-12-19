import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot } from "./project";

export type Configuration = {
  content?: string;
  title?: string;
  repository?: string;
  site?: string;
  action?: string;
  base?: string;
  check?: string[];
  format?: boolean;
  language?: { refuse: string[] };
};

const file = "ccgh.json";

export const configuration = ({ from }: { from: string }): Configuration => {
  const path = join(repositoryRoot({ from }), file);

  if (!existsSync(path)) return {};

  try {
    // Unknown keys are kept rather than rejected: a repository shared between two versions of
    // the harness should not break on a key the older one has never heard of.
    return JSON.parse(readFileSync(path, "utf8")) as Configuration;
  } catch (error) {
    // A silent fallback here runs the wrong checks and reports success.
    throw new Error(`${file} is not valid JSON: ${(error as Error).message}`);
  }
};

// A subset of what git accepts, chosen so that the name can stand in a shell command, a
// command-line argument and a YAML flow sequence without quoting: no option prefix, no shell or
// YAML syntax, none of git's own forbidden sequences.
export const isBranchName = (name: unknown): name is string =>
  typeof name === "string" &&
  /^[A-Za-z0-9._+/-]+$/.test(name) &&
  !/^[-/]|\/$|\.$|\.lock$|\.\.|\/\/|(^|\/)\./.test(name);

// The one place that knows a missing key means main: every repository adopted before the key
// existed has none, and must keep running exactly as it did.
export const baseBranch = ({ from }: { from: string }): string => {
  const { base } = configuration({ from });

  if (base === undefined) return "main";

  if (!isBranchName(base)) {
    throw new Error(`ccgh.json: base ${JSON.stringify(base)} is not a plain branch name`);
  }

  return base;
};
