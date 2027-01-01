import type { Decide } from "../context";
import { commandText } from "../read-commits";
import { commandsOf, textsRunBy, withoutHereStrings } from "../shell-words";
import { isKnown } from "../writers";
import { writtenBy } from "../written-targets";

const escaped = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Windows and macOS take other capitals for the same directory, and a command is only text: no disk
// is asked. Where a disk tells the two apart, this refuses a write to a directory named like the
// content but for its capitals. The rest of the command keeps its own: perl -I reads, perl -i writes.
const inAnyCapitals = (pattern: string): string =>
  pattern.replace(
    /\p{L}/gu,
    (letter) => `(?:${letter}|${letter.toLowerCase()}|${letter.toUpperCase()})`,
  );

const redirectsInto = ({ text, path }: { text: string; path: RegExp }): boolean =>
  textsRunBy(text)
    .flatMap(commandsOf)
    .some((words) =>
      words.some((word, at) => /^>>?$/.test(word) && path.test(words[at + 1] ?? "")),
    );

const withSlashes = (text: string): string => text.replaceAll("\\", "/");

// What a substitution names is not what it gives: `$(dirname docs/a.md)` is docs.
const withoutSubstitutions = (target: string): string =>
  target.replace(/(?<!\\)(?:\$\(.*\)|`[^`]*`)/gs, "$()");

export const decide: Decide = ({ input, context }) => {
  const given = input?.tool_input?.command ?? "";
  // PowerShell spells paths with backslashes, and the content root is matched with slashes.
  const command = withSlashes(given);
  const directory = inAnyCapitals(escaped(context.content()));
  const root = `${directory}/`;
  const target = `[^\\s"'|;&>]*${root}`;
  const redirection = new RegExp(`(?<!=)>>?\\s*["']?${target}`);
  // The arrow of a function, unless it stands where the shell reads its `>` as a redirection.
  const arrow = new RegExp(`=>\\s*["']?${target}`);
  // A path in the content directory, or the directory itself, and not one whose name it begins.
  const names = new RegExp(`${root}|(?<![\\p{L}\\p{N}_.-])${directory}(?![\\p{L}\\p{N}_.-])`, "u");

  const redirects =
    redirection.test(command) ||
    (arrow.test(command) && redirectsInto({ text: commandText(input), path: new RegExp(root) }));
  const powerShell = input?.tool_name !== "Bash";
  const writes = redirects
    ? []
    : writtenBy({
        text: powerShell ? withSlashes(withoutHereStrings(given)) : given,
        powerShell,
      }).map(({ by, target: file }) => ({ by, file: withoutSubstitutions(file) }));
  const by = redirects
    ? "a redirection"
    : writes.find(({ file }) => names.test(withSlashes(file)))?.by;

  if (by) {
    return [
      `Refusing to write into the content tree with ${by}.`,
      "Use the Write or Edit tool instead. The hooks that refuse a generated field",
      "(status, issue, github:) and non-English prose only see those two tools, so a",
      "shell redirection writes content nothing has checked.",
    ].join("\n");
  }

  const unknown = names.test(command) ? writes.find(({ file }) => !isKnown(file)) : undefined;

  if (!unknown) return null;

  return [
    `Refusing ${unknown.by}: this hook cannot tell which file it writes, and the command names the content tree.`,
    "Write content with the Write or Edit tool. For a file outside it, give its path in full, in a",
    "command that does not name the content tree.",
  ].join("\n");
};
