import { commitCommand } from "../commit";
import type { Decide } from "../context";
import {
  commandOf,
  commandsOf,
  gitOf,
  programOf,
  textsRunBy,
  withoutHeredocBodies,
  withoutHereStrings,
} from "../shell-words";

const checkable = /\.(?:[cm]?[jt]sx?|astro|vue|svelte)$/;

// Commands that leave the index as it is.
const readers = new Set([
  "cd",
  "chdir",
  "pushd",
  "popd",
  "sl",
  "set-location",
  "push-location",
  "pop-location",
  "echo",
  "printf",
  "write-output",
  "cat",
  "ls",
  "pwd",
  "true",
]);
const readingGit = new Set(["status", "diff", "log", "show", "rev-parse"]);
const starters = new Set(["start-process", "saps", "start"]);

// A subcommand written as a variable, a splat or an expression, or git started by another program
// with its arguments as values: it may be a commit, which nothing here can read.
const unreadableGit = (command: string[]): boolean => {
  const subcommand = gitOf(command)?.subcommand ?? "";

  return (
    (subcommand !== "" && !/^[a-z]/i.test(subcommand)) ||
    (starters.has(programOf(command[0] ?? "")) &&
      command.slice(1).some((word) => programOf(word) === "git"))
  );
};

// `git commit`'s options that stage nothing, by the value they take.
const flags = new Set([
  "-q",
  "--quiet",
  "-v",
  "--verbose",
  "-s",
  "--signoff",
  "--no-signoff",
  "-e",
  "--edit",
  "--no-edit",
  "--amend",
  "--allow-empty",
  "--allow-empty-message",
  "-n",
  "--no-verify",
  "--verify",
  "--no-post-rewrite",
  "--reset-author",
]);
const valued = new Set([
  "-m",
  "--message",
  "-F",
  "--file",
  "-c",
  "--reedit-message",
  "-C",
  "--reuse-message",
  "--author",
  "--date",
  "-t",
  "--template",
  "--cleanup",
  "--fixup",
  "--squash",
  "--trailer",
]);
const attachedOnly = /^(?:-S|--gpg-sign|-u|--untracked-files)(?:=|$)|^-[Su]./;
const flagLetters = new Set(["q", "v", "s", "e", "n"]);
const valueLetters = new Set(["m", "F", "c", "C", "t"]);

// A short-option word, `-qm` say: whether it stages nothing, and whether its last letter takes the
// next word as its value.
const shortOptions = (word: string): { stagesNothing: boolean; takesNext: boolean } => {
  for (const [at, letter] of [...word.slice(1)].entries()) {
    if (valueLetters.has(letter)) return { stagesNothing: true, takesNext: at === word.length - 2 };
    if (!flagLetters.has(letter)) return { stagesNothing: false, takesNext: false };
  }

  return { stagesNothing: true, takesNext: false };
};

// A path, `-a`, `--include` and their kind stage files the index does not hold yet; an option
// this list does not know may too.
const stagesNothing = (rest: string[]): boolean => {
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at] as string;
    const [name = ""] = word.split("=");

    if (word === ">" || word === ">>" || word === "<") {
      at += 1;
    } else if (word.startsWith("<")) {
      // A heredoc or a here-string feeds the message.
    } else if (flags.has(word) || attachedOnly.test(word)) {
      // Nothing to stage, nothing to skip.
    } else if (valued.has(name)) {
      if (!word.includes("=")) at += 1;
    } else if (/^-[^-]/.test(word)) {
      const { stagesNothing: nothing, takesNext } = shortOptions(word);

      if (!nothing) return false;
      if (takesNext) at += 1;
    } else {
      return false;
    }
  }

  return true;
};

const leavesTheIndex = (command: string[]): boolean => {
  const git = gitOf(command);

  if (command.length === 0) return true;
  if (git) return readingGit.has(git.subcommand);

  return readers.has(programOf(command[0] as string));
};

// Every commit the command's text holds, and whether the index before it runs is all it records:
// one commit, read whole at the top level, with nothing else that may stage.
const readCommits = (text: string): { commits: number; readable: boolean } => {
  let commits = 0;
  let readable = true;

  for (const [depth, run] of textsRunBy(text).entries()) {
    for (const words of commandsOf(run)) {
      const { variables, command } = commandOf(words);
      const git = gitOf(command);

      if (unreadableGit(command)) {
        commits += 1;
        readable = false;
      } else if (git?.subcommand === "commit") {
        commits += 1;
        readable &&=
          depth === 0 &&
          variables.length === 0 &&
          git.options.every((option) => option.name === "-C") &&
          stagesNothing(git.rest);
      } else if (!leavesTheIndex(command)) {
        readable = false;
      }
    }
  }

  return { commits, readable };
};

export const decide: Decide = ({ input, context }) => {
  const command = input?.tool_input?.command ?? "";
  // PowerShell spells paths with backslashes, which the shell reading would take for escapes.
  const text =
    input?.tool_name === "PowerShell" ? withoutHereStrings(command).replaceAll("\\", "/") : command;
  const { commits, readable } = readCommits(text);
  // The pattern the other rules use, and the one that resolves the commit's directory.
  const named = commitCommand.test(command);

  if (commits === 0 && !named) return null;

  const commands = context.configuration().check ?? [];

  // An unconfigured repository gets no checks rather than somebody else's.
  if (commands.length === 0) return null;

  // The index before the command runs is all a hook can read. When the command may stage more,
  // commits where the directory resolution does not follow, or holds a commit the reading cannot
  // find, such as one in a PowerShell script block, check runs on everything. A heredoc's body is
  // a message, not a command.
  const unread = commits === 0 && commitCommand.test(withoutHeredocBodies(text));
  const known = (commits === 0 && !unread) || (readable && commits === 1 && named);

  if (known && !context.stagedFiles().some((file) => checkable.test(file))) return null;

  const failures = context.check();

  if (failures.length === 0) return null;

  return [
    "Refusing to commit files that fail the checks:",
    "",
    failures,
    "",
    `Ran: ${commands.join(", ")}. Fix what they report, or change them in ccgh.json.`,
  ].join("\n");
};
