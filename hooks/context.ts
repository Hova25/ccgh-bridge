// What a rule may ask about the world. Task 4 wires it to the real shell; a test passes a
// literal, which is what lets a rule about `git commit` be decided without a `git commit`.
import type { Configuration } from "../src/configuration";

export type Context = {
  // Its whole name, before its first commit too, or HEAD when none is checked out.
  currentBranch: () => string;
  // Whether any branch, tag or remote branch known here holds a commit.
  hasCommits: () => boolean;
  stagedFiles: () => string[];
  // The same, with the files the commit deletes and both names of one it moves.
  stagedChanges: () => string[];
  // The commands of `check`, run as written in the repository root: what they report, or "".
  check: () => string;
  // The content directory, relative to the repository root. The engine resolves it; a rule
  // receives it already resolved so that it never reads a file system to make a decision.
  content: () => string;
  repository: () => string;
  fileExists: (file: string) => boolean;
  // Whether a repository, this one or another, holds the file under that name, or may hold it. A
  // world that does not say is taken to hold it, so that the file is judged.
  isHeld?: (file: string) => boolean;
  // What the repository asked for. Read once, at the entry point, so that a rule stays a
  // decision rather than a reader of files.
  configuration: () => Configuration;
};

export type HookInput = {
  tool_name?: string;
  cwd?: string;
  permission_mode?: string;
  tool_input?: {
    command?: string;
    file_path?: string;
    content?: string;
    new_string?: string;
  };
};

export type Decide = (input: { input: HookInput; context: Context }) => string | null;
