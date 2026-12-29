import type { Decide } from "../context";
import { commandText } from "../read-commits";
import { commandsOf, textsRunBy } from "../shell-words";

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

export const decide: Decide = ({ input, context }) => {
  // PowerShell spells paths with backslashes, and the content root is matched with slashes.
  const command = (input?.tool_input?.command ?? "").replaceAll("\\", "/");
  const root = inAnyCapitals(escaped(`${context.content()}/`));
  const target = `[^\\s"'|;&>]*${root}`;
  const writes = [
    { name: "a redirection", pattern: new RegExp(`(?<!=)>>?\\s*["']?${target}`) },
    { name: "tee", pattern: new RegExp(`\\btee\\s+(?:-a\\s+)?["']?${target}`) },
    {
      name: "an in-place edit",
      pattern: new RegExp(`\\b(?:sed|perl)\\b[^|;&]*-i[^|;&]*${target}`),
    },
    { name: "cp or mv", pattern: new RegExp(`\\b(?:cp|mv)\\s[^|;&]*${target}`) },
    {
      name: "a PowerShell cmdlet",
      pattern: new RegExp(
        `\\b(?:set-content|add-content|out-file|new-item|copy-item|move-item|copy|move|sc|ac|ni|cpi|mi)\\s[^|;&]*${target}`,
        "i",
      ),
    },
  ];
  // The arrow of a function, unless it stands where the shell reads its `>` as a redirection.
  const arrow = {
    name: "a redirection",
    pattern: new RegExp(`=>\\s*["']?${target}`),
  };
  const found =
    writes.find(({ pattern }) => pattern.test(command)) ??
    (arrow.pattern.test(command) &&
    redirectsInto({ text: commandText(input), path: new RegExp(root) })
      ? arrow
      : undefined);

  if (!found) return null;

  return [
    `Refusing to write into the content tree with ${found.name}.`,
    "Use the Write or Edit tool instead. The hooks that refuse a generated field",
    "(status, issue, github:) and non-English prose only see those two tools, so a",
    "shell redirection writes content nothing has checked.",
  ].join("\n");
};
