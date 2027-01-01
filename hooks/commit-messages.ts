import { withTrailers } from "../src/commit-message";
import type { HookInput } from "./context";
import {
  commandOf,
  commandsOf,
  documentsOf,
  gitOf,
  replaceHereStrings,
  textsRunBy,
  unescaped,
} from "./shell-words";

export type CommitMessage =
  | { kind: "text"; text: string }
  | { kind: "file"; file: string; trailers: string[] }
  // `--amend --no-edit` and its kind write no message of their own.
  | { kind: "kept" }
  | { kind: "unreadable"; why: string };

type Document = ReturnType<typeof documentsOf>[number];
type Read = { text: string } | { why: string };
type Options = {
  paragraphs: string[];
  files: string[];
  trailers: string[];
  flags: Set<string>;
  reused: string | null;
};

// What the shell replaces; a `$` before a space or at the end of a word stays a `$`.
const expansion = /(?<!\\)(?:`|\$[A-Za-z0-9_{(*@#?$!-])/;
const fedToCat = /^\$\(\s*cat\s+<<(-?)\s*\\?(['"]?)([\w-]+)\2\s*\)$/;
const attachedLetters = new Set(["S", "u", "U"]);
const longNames: Record<string, string> = {
  m: "--message",
  F: "--file",
  c: "--reedit-message",
  C: "--reuse-message",
  t: "--template",
  h: "--help",
};
const valued = new Set([
  "--message",
  "--file",
  "--reedit-message",
  "--reuse-message",
  "--template",
  "--trailer",
  "--author",
  "--date",
  "--cleanup",
  "--fixup",
  "--squash",
]);
const reusing = new Set(["--reedit-message", "--reuse-message", "--fixup", "--squash"]);
const writesNone = ["--no-edit", "--dry-run", "--help"];

const optionsOf = (rest: string[]): Options => {
  const options: Options = {
    paragraphs: [],
    files: [],
    trailers: [],
    flags: new Set(),
    reused: null,
  };
  const take = ({ name, value }: { name: string; value: string }): void => {
    if (name === "--message") options.paragraphs.push(value);
    if (name === "--file") options.files.push(value);
    if (name === "--trailer") options.trailers.push(value);
    if (reusing.has(name)) options.reused = name;
  };

  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at] as string;

    if (word === "--") break;

    if (word.startsWith("--")) {
      const [name = "", attached] = word.split(/=(.*)/s);

      if (!valued.has(name)) {
        options.flags.add(name);
      } else if (attached !== undefined) {
        take({ name, value: attached });
      } else {
        at += 1;
        take({ name, value: rest[at] ?? "" });
      }
    } else if (/^-[^-]/.test(word)) {
      for (const [index, letter] of [...word.slice(1)].entries()) {
        if (attachedLetters.has(letter)) break;

        const name = longNames[letter] ?? letter;

        if (valued.has(name)) {
          const attached = word.slice(index + 2);

          if (!attached) at += 1;
          take({ name, value: attached || (rest[at] ?? "") });
          break;
        }

        options.flags.add(name);
      }
    }
  }

  return options;
};

// A heredoc's body is not one of the command's words: each goes to the first that names it.
const documentReader = (documents: Document[]) => {
  const left = [...documents];

  return ({ delimiter, dedent }: { delimiter: string; dedent: boolean }): Read => {
    const at = left.findIndex((document) => document.delimiter === delimiter);
    const [document] = at === -1 ? [] : left.splice(at, 1);

    if (!document) return { why: `its heredoc, ${delimiter}, has no end` };

    const body = dedent ? document.body.replace(/^\t+/gm, "") : document.body;

    if (document.literal) return { text: body };

    return expansion.test(body)
      ? { why: `the shell expands its heredoc: quote the delimiter, <<'${delimiter}'` }
      : { text: body.replace(/\\([$`\\])/g, "$1") };
  };
};

const powerShellEscapes: Record<string, string> = { n: "\n", r: "", t: "\t", $: "\\$" };

// PowerShell escapes with a backquote, which the shell reading leaves in the word.
const withoutBackquotes = (word: string): string =>
  word.replace(/(?<!\\)`([\s\S])/g, (_, next: string) => powerShellEscapes[next] ?? next);

const wordReader =
  ({
    strings,
    documented,
  }: {
    // What each PowerShell here-string holds, by the word that stands for it; null in Bash.
    strings: Map<string, Read> | null;
    documented: ReturnType<typeof documentReader>;
  }) =>
  (word: string): Read => {
    const held = strings?.get(word);

    if (held) return held;

    const [, dash, , delimiter] = fedToCat.exec(word) ?? [];

    if (!strings && delimiter) return documented({ delimiter, dedent: dash === "-" });

    const text = strings ? withoutBackquotes(word) : word;
    const [found] = expansion.exec(text) ?? [];

    return found
      ? {
          why: `the shell replaces part of it, from ${found === "`" ? "a backquote" : found}, before git reads it`,
        }
      : { text: unescaped(text) };
  };

const messageOf = ({
  rest,
  read,
  documented,
}: {
  rest: string[];
  read: (word: string) => Read;
  documented: ReturnType<typeof documentReader>;
}): CommitMessage => {
  const { paragraphs, files, trailers, flags, reused } = optionsOf(rest);

  if (reused) return { kind: "unreadable", why: `${reused} takes it from another commit` };

  const [file] = files;
  const fromInput = file === "-";
  const at = rest.findIndex((word) => word.startsWith("<<"));
  const [, dash, name] = /^<<(-?)(.*)$/.exec(rest[at] ?? "") ?? [];
  const delimiter = name || (at === -1 ? undefined : rest[at + 1]);

  if (fromInput && !delimiter) {
    return { kind: "unreadable", why: "another command hands it over" };
  }

  const parts = fromInput
    ? [documented({ delimiter: delimiter as string, dedent: dash === "-" })]
    : (file === undefined ? paragraphs : [file]).map(read);
  const added = trailers.map(read);
  const unread = [...parts, ...added].find((part) => "why" in part);

  if (unread && "why" in unread) return { kind: "unreadable", why: unread.why };

  const texts = (reads: Read[]) => reads.flatMap((part) => ("text" in part ? [part.text] : []));
  const text = texts(parts).join("\n\n");

  if (file !== undefined && !fromInput) return { kind: "file", file: text, trailers: texts(added) };
  if (parts.length > 0) {
    return { kind: "text", text: withTrailers({ message: text, trailers: texts(added) }) };
  }
  if (writesNone.some((flag) => flags.has(flag))) return { kind: "kept" };

  return { kind: "unreadable", why: "the command gives none, so git would open an editor" };
};

// A backslash escapes nothing in PowerShell, so it cannot be left to hide a `$`.
const openHereString = (body: string): Read => {
  const plain = withoutBackquotes(body.replaceAll("\\", "/"));

  return expansion.test(plain)
    ? { why: "PowerShell expands a here-string between double quotes: use @' and '@" }
    : { text: unescaped(plain) };
};

// PowerShell spells paths with backslashes and its here-strings span lines: both are put aside
// before the shell reading, which would take them for escapes and for commands.
const powerShellText = (command: string): { text: string; strings: Map<string, Read> } => {
  const strings = new Map<string, Read>();
  const text = replaceHereStrings({
    text: command.replaceAll("\r\n", "\n"),
    replace: ({ quote, body }) => {
      const name = `ccgh-here-string-${strings.size}`;

      strings.set(name, quote === '"' ? openHereString(body) : { text: body });

      return `'${name}'`;
    },
  });

  return { text: text.replaceAll("\\", "/"), strings };
};

// The message of every `git commit` a command holds, in the order they are written.
export const commitMessagesOf = (input: HookInput): CommitMessage[] => {
  const command = input?.tool_input?.command ?? "";
  const { text, strings } =
    input?.tool_name === "PowerShell" ? powerShellText(command) : { text: command, strings: null };

  return textsRunBy(text).flatMap((run) => {
    const documented = documentReader(strings ? [] : documentsOf(run));
    const read = wordReader({ strings, documented });

    return commandsOf(run).flatMap((words) => {
      const git = gitOf(commandOf(words).command);

      return git?.subcommand === "commit" ? [messageOf({ rest: git.rest, read, documented })] : [];
    });
  });
};
