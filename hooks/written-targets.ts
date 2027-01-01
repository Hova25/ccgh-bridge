import {
  commandOf,
  commandsOf,
  gitOf,
  heredocsOf,
  programOf,
  substitutionsOf,
  textsRunBy,
  unescaped,
  withoutHeredocBodies,
} from "./shell-words";
import { inBash, inPowerShell, unknownFile, type Writer } from "./writers";

// The files a command names as the ones it writes, redirections aside: the last word of a `cp`, not
// the first, and never the script of a `sed`. Like the reading of words it stands on, it guards
// against a mistake: what it does not know, such as a script that writes, goes unseen.

export type Write = { by: string; target: string };

// Programs that take their arguments for text, or for files to read, and run none of it.
const readers = new Set([
  "echo",
  "printf",
  "cat",
  "head",
  "tail",
  "less",
  "wc",
  "ls",
  "cd",
  "diff",
  "which",
  "man",
  "grep",
  "egrep",
  "fgrep",
  "rg",
  "gh",
  "write-output",
  "write-host",
  "select-string",
  "sls",
  "get-content",
  "gc",
  "get-childitem",
  "gci",
  "get-command",
]);
const readingGit = new Set(["commit", "tag", "notes", "log", "show", "diff", "grep", "blame"]);

const onlyReads = (command: string[]): boolean => {
  const git = gitOf(command);

  return git ? readingGit.has(git.subcommand) : readers.has(programOf(command[0] ?? ""));
};

const redirects = /^(?:<{1,3}-?|>>?)$/;
const attachedInput = /^<{1,3}-?[\w.~/$-]+$/;

const withoutRedirections = (words: string[]): string[] =>
  words.filter(
    (word, at) =>
      !redirects.test(word) && !attachedInput.test(word) && !redirects.test(words[at - 1] ?? ""),
  );

// A block holds commands of its own, which PowerShell lets its brace touch.
const splitOnBlocks = ({
  words,
  powerShell,
}: {
  words: string[];
  powerShell: boolean;
}): string[][] => {
  const parts: string[][] = [[]];

  for (const word of words) {
    if (word === "{" || word === "}") {
      parts.push([]);
    } else if (powerShell && /^\{[a-z]/i.test(word)) {
      parts.push([word.slice(1)]);
    } else {
      parts.at(-1)?.push(word);
    }
  }

  return parts.filter((part) => part.length > 0);
};

// `find` runs each command it is given after `-exec`, up to a `;` or a `+`.
const splitOnExec = (words: string[]): string[][] => {
  const parts: string[][] = [[]];
  let executing = false;

  for (const word of words) {
    const starts = /^-(?:exec|ok)(?:dir)?$/.test(word);

    if (starts || (executing && (word === ";" || word === "+"))) {
      parts.push([]);
      executing = starts;
    } else {
      parts.at(-1)?.push(word);
    }
  }

  return parts.filter((part) => part.length > 0);
};

const feeders = new Set(["xargs", "parallel"]);

// `xargs` puts what it reads in the place of its mark, or after the last word without one.
const withFedFiles = (words: string[]): string[] => {
  const at = words.findIndex((word) => feeders.has(programOf(word)));

  if (at === -1) return words;

  const option = words.findIndex((word, index) => index > at && /^-I/.test(word));
  const mark = option === -1 ? "" : (words[option] as string).slice(2) || words[option + 1];

  return mark ? words.map((word) => word.replaceAll(mark, unknownFile)) : [...words, unknownFile];
};

const powerShells = new Set(["pwsh", "powershell"]);
const shells = new Set([...powerShells, "cmd"]);
const depthLimit = 4;

type Text = { text: string; powerShell: boolean; depth: number };

const writesOf = ({ words, powerShell, depth }: Omit<Text, "text"> & { words: string[] }) => {
  const { command } = commandOf(words);

  if (command.length === 0 || onlyReads(command)) return [];

  const writers = powerShell ? inPowerShell : inBash;
  const lead = programOf(command[0] as string);
  const leading = writers.get(lead);
  const found: Write[] = [];

  const judge = ({ writer, args }: { writer: Writer; args: string[] }) => {
    found.push(...writer.targets(args).map((target) => ({ by: writer.by, target })));
  };

  if (leading) {
    judge({ writer: leading, args: command.slice(1) });
  } else {
    // Another program may run it: `docker`, or a prefix that commandOf does not know.
    for (const [at, word] of command.entries()) {
      const writer = /\s/.test(word) ? undefined : writers.get(programOf(word));
      const args = command.slice(at + 1);

      // Without an argument it is a name, as in `npm run copy`.
      if (writer && args.length > 0) judge({ writer, args });
    }
  }

  if (leading && !leading.runsCode) return found;

  // What is quoted for a program that may run it is judged as if it were run.
  for (const word of command.filter((candidate) => /\s/.test(candidate))) {
    const text = shells.has(lead) ? word.replaceAll("\\", "/") : unescaped(word);

    found.push(
      ...writesIn({ text, powerShell: powerShell || powerShells.has(lead), depth: depth + 1 }),
    );
  }

  return found;
};

const wordsOf = ({ text, powerShell }: Omit<Text, "depth">): string[][] =>
  commandsOf(text)
    .flatMap((words) => splitOnBlocks({ words, powerShell }))
    .flatMap(splitOnExec)
    .map((words) => withFedFiles(withoutRedirections(words)));

const isFedText = (opener: string): boolean =>
  commandsOf(opener)
    .filter((words) => words.some((word) => word.startsWith("<<")))
    .every((words) => {
      const { command } = commandOf(words);
      const writer = inBash.get(programOf(command[0] ?? ""));

      return onlyReads(command) || (writer !== undefined && !writer.runsCode);
    });

const writesIn = ({ text, powerShell, depth }: Text): Write[] => {
  if (depth > depthLimit) return [{ by: "a command nested this deep", target: unknownFile }];

  return [
    ...textsRunBy(text).flatMap((run) => [
      ...wordsOf({ text: run, powerShell }).flatMap((words) =>
        writesOf({ words, powerShell, depth }),
      ),
      ...heredocsOf(run)
        .filter(({ opener }) => !isFedText(opener))
        .flatMap(({ body }) => writesIn({ text: body, powerShell, depth: depth + 1 })),
    ]),
    // The reading of words ends a quoted `"$(…)"` at the first quote inside it, so what it runs is
    // taken from the text as well.
    ...substitutionsOf(withoutHeredocBodies(text)).flatMap((inner) =>
      writesIn({ text: inner, powerShell, depth: depth + 1 }),
    ),
  ];
};

// `$'it\'s'` ends at its second quote, where the reading of words would end it at the first.
const withoutEscapedQuotes = (text: string): string =>
  text.replace(/\$'((?:[^'\\]|\\.)*)'/gs, (whole, body: string) =>
    body.includes("\\'") ? `'${body.replaceAll("\\'", "")}'` : whole,
  );

// PowerShell escapes with a backquote: the end of a line to go on, a quote to hold it.
const withoutBackquotes = (text: string): string =>
  text.replace(/`\r?\n/g, " ").replaceAll('`"', "");

export const writtenBy = ({ text, powerShell }: { text: string; powerShell: boolean }): Write[] =>
  writesIn({
    text: powerShell ? withoutBackquotes(text) : withoutEscapedQuotes(text),
    powerShell,
    depth: 0,
  });
