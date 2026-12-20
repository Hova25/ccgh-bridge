import type { Decide } from "../context";
import { commandOf, commandsOf, gitOf, textsRunBy, withoutHereStrings } from "../shell-words";

type Finding = { form: string; why: string };

const declarers = new Set(["export", "set", "declare", "typeset", "local", "readonly"]);
const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=/;
const noVerify = /^--no-veri(?:fy?)?$/;
const hooksPath = /^core\.hookspath=/i;
const messageOptions = new Set(["-m", "--message", "-F", "--file"]);
// Letters of a `git commit` short-option word that take the rest of the word or the next word as
// their value, so an `n` after them is part of a value; the attached ones never take the next.
const valueLetters = new Set(["m", "F", "c", "C", "t", "U"]);
const attachedValueLetters = new Set(["S", "u"]);
// They run no hook, and their patterns may be anything, `--no-verify` included.
const searches = new Set(["grep", "log", "show", "shortlog", "rev-list", "reflog", "blame"]);

const skipping = "it skips the git hooks that check every commit and push made from this clone";
const settingHusky: Finding = {
  form: "setting HUSKY",
  why: "Husky runs no hook when HUSKY is 0, and any value of it is refused",
};

const setsHusky = ({ variables, command }: ReturnType<typeof commandOf>): boolean => {
  const [name = "", ...rest] = command;
  const powerShell = /^\$\{?env:HUSKY\}?(.*)$/i.exec(name);

  return (
    variables.some((variable) => variable.toUpperCase() === "HUSKY") ||
    (declarers.has(name.toLowerCase()) &&
      rest.some((word) => assignment.exec(word)?.[1]?.toUpperCase() === "HUSKY")) ||
    (powerShell !== null && ((powerShell[1] ?? "").includes("=") || /^=/.test(rest[0] ?? "")))
  );
};

const commitShortOption = (word: string): boolean => {
  for (const letter of word.slice(1)) {
    if (letter === "n") return true;
    if (valueLetters.has(letter) || attachedValueLetters.has(letter)) return false;
  }

  return false;
};

const gitFindings = ({ options, subcommand, rest }: NonNullable<ReturnType<typeof gitOf>>) => {
  const findings: Finding[] = options
    .filter(({ name, value }) => name === "-c" && hooksPath.test(value))
    .map(({ value }) => ({
      form: `git -c ${value}`,
      why: "core.hooksPath decides which hooks git runs",
    }));

  if (searches.has(subcommand)) return findings;

  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] as string;

    if (word === "--") break;
    if (messageOptions.has(word)) {
      index += 1;
    } else if (noVerify.test(word)) {
      findings.push({ form: word, why: skipping });
    } else if (subcommand === "commit" && /^-[^-]/.test(word)) {
      if (commitShortOption(word)) {
        findings.push({ form: `git commit ${word}`, why: `-n is --no-verify, so ${skipping}` });
      }
      if (valueLetters.has(word.at(-1) as string)) index += 1;
    }
  }

  return findings;
};

const findingsOf = (text: string): Finding[] =>
  commandsOf(text).flatMap((words) => {
    const read = commandOf(words);
    const git = gitOf(read.command);

    return [...(setsHusky(read) ? [settingHusky] : []), ...(git ? gitFindings(git) : [])];
  });

// The obvious ways of skipping the git hooks, which Claude may reach for by mistake. A determined
// skip is out of reach of a hook that reads command text; CI and the protection of main are the
// gate.
export const decide: Decide = ({ input }) => {
  const command = input.tool_input?.command;

  if (typeof command !== "string") return null;

  // PowerShell spells paths with backslashes, which the shell reading would take for escapes.
  const text =
    input.tool_name === "PowerShell" ? withoutHereStrings(command).replaceAll("\\", "/") : command;
  const [found] = textsRunBy(text).flatMap(findingsOf);

  if (!found) return null;

  return [
    `Refusing ${found.form}: ${found.why}.`,
    "Fix what the git hooks report instead; CI runs the same checks on every pull request.",
  ].join("\n");
};
