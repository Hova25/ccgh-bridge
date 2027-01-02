---
title: Read the message of a command
order: 2
issue: 423
github:
  state: closed
  pr: 430
  merged_at: 2027-01-01T18:16:17Z
  synced_at: 2027-01-01T22:11:27.971Z
---

# Read the message of a command

A hook sees the text of a command, not the message git will record. Write the function that finds the message
of every `git commit` in that text: given by `-m` and `--trailer`, by a heredoc, by a PowerShell here-string, or
by a file. What the shell would replace, a variable say, cannot be read, and the function says why rather than
guess. Nothing calls it yet.

**Files**

- Create: `hooks/commit-messages.ts`
- Modify: `hooks/shell-words.ts`
- Test: `hooks/commit-messages.test.ts`

**Interfaces**

- Consumes: `withTrailers({ message, trailers }: { message: string; trailers: string[] }): string` from
  `src/commit-message.ts`, which task 1 wrote: the message as `git commit --trailer` completes it.
- Produces:
  - `commitMessagesOf(input: HookInput): CommitMessage[]` in `hooks/commit-messages.ts`, in the order the commits
    are written. A `CommitMessage` is `{ kind: "text"; text }`, `{ kind: "file"; file; trailers }`,
    `{ kind: "kept" }` for a commit that writes no message of its own, or `{ kind: "unreadable"; why }`.
  - `documentsOf(text: string)` in `hooks/shell-words.ts`: each heredoc with its `opener`, `body`, `delimiter` and
    whether it is `literal`. `heredocsOf` keeps its answer.
  - `replaceHereStrings({ text, replace })` in `hooks/shell-words.ts`. `withoutHereStrings` keeps its answer.

- [ ] **Write the failing test**

`hooks/commit-messages.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { commitMessagesOf } from "./commit-messages";

const readBy = (tool: string) => (command: string) =>
  commitMessagesOf({ tool_name: tool, tool_input: { command } });
const bash = readBy("Bash");
const powerShell = readBy("PowerShell");

const text = (value: string) => [{ kind: "text" as const, text: value }];
const whyNot = (found: ReturnType<typeof commitMessagesOf>): string =>
  found.map((message) => (message.kind === "unreadable" ? message.why : message.kind)).join();

describe("the message of a commit, in Bash", () => {
  it("is every -m, each a paragraph, with the trailers given apart", () => {
    expect(bash(`git commit -m "fix(a): b" -m 'why'`)).toEqual(text("fix(a): b\n\nwhy"));
    expect(bash("git commit -am x")).toEqual(text("x"));
    expect(bash("git commit -qmx")).toEqual(text("x"));
    expect(bash("git commit --message=x")).toEqual(text("x"));
    expect(bash("git commit -S -m x")).toEqual(text("x"));
    expect(bash("git commit -uno -m x")).toEqual(text("x"));
    expect(bash("git commit -m x -- -m")).toEqual(text("x"));
    expect(bash(`git commit -m a -m b --trailer Record=x --trailer "C: d"`)).toEqual(
      text("a\n\nb\n\nRecord: x\nC: d"),
    );
  });

  it("is the body of a heredoc, whole, apostrophes and dollars included", () => {
    const body = `fix(a): it doesn't "break" $x \`y\`\n\nwhy`;

    expect(bash(`git commit -F - <<'EOF'\n${body}\nEOF`)).toEqual(text(body));
    expect(bash(`git commit -F- <<\\EOF\n${body}\nEOF`)).toEqual(text(body));
    expect(bash(`git commit --file=- << 'EOF'\n${body}\nEOF`)).toEqual(text(body));
    expect(bash(`cd x && git commit -qm "$(cat <<'EOF'\n${body}\nEOF\n)"`)).toEqual(text(body));
  });

  it("loses the tabs <<- removes, and the backslashes an open heredoc reads", () => {
    expect(bash("git commit -F - <<-EOF\n\tfix(a): b\n\tEOF")).toEqual(text("fix(a): b"));
    expect(bash("git commit -F - <<EOF\ncosts \\$5\nEOF")).toEqual(text("costs $5"));
  });

  it("keeps a dollar the shell leaves alone", () => {
    expect(bash(`git commit -m "costs 5$ or US$ 5"`)).toEqual(text("costs 5$ or US$ 5"));
    expect(bash("git commit -m 'a $x `b`'")).toEqual(text("a $x `b`"));
  });

  it("is read for each commit, wherever the command runs it", () => {
    expect(bash("git commit -m x; git -C ../y commit -m z")).toEqual([...text("x"), ...text("z")]);
    expect(bash(`bash -c "git commit -m 'x y'"`)).toEqual(text("x y"));
  });

  it("is none when nothing commits", () => {
    for (const command of ['echo "git commit -m x"', "git log --grep commit", "git status", ""]) {
      expect(bash(command), command).toEqual([]);
    }
  });

  it("is a file, whose trailers are kept apart", () => {
    expect(bash("git commit -F msg.txt --trailer Record:x")).toEqual([
      { kind: "file", file: "msg.txt", trailers: ["Record:x"] },
    ]);
  });

  it("is left as it was by an amend that edits nothing", () => {
    expect(bash("git commit --amend --no-edit")).toEqual([{ kind: "kept" }]);
    expect(bash("git commit --dry-run")).toEqual([{ kind: "kept" }]);
  });

  it.each([
    ['git commit -m "$msg"', "the shell replaces part of it, from $m"],
    ['git commit -m "a `b`"', "a backquote"],
    ['git commit -m "$(cat msg.txt)"', "the shell replaces part of it"],
    ["git commit -m $'a\\nb'", "the shell replaces part of it"],
    ["git commit -F - <<EOF\n$HOME\nEOF", "quote the delimiter, <<'EOF'"],
    ["echo x | git commit -F -", "another command hands it over"],
    ["git commit -F - <<'EOF'\nx", "has no end"],
    ["git commit", "open an editor"],
    ["git commit --amend", "open an editor"],
    ["git commit -C HEAD", "--reuse-message takes it from another commit"],
    ["git commit -c HEAD", "--reedit-message takes it from another commit"],
    ["git commit --fixup=abc", "--fixup takes it from another commit"],
    ["git commit --squash abc -m x", "--squash takes it from another commit"],
  ])("cannot be read in %s", (command, why) => {
    expect(whyNot(bash(command))).toContain(why);
  });
});

describe("the message of a commit, in PowerShell", () => {
  it("is a here-string, apostrophes and dollars included", () => {
    const body = "fix(a): it doesn't $x\n\nwhy";

    expect(powerShell(`git commit -m @'\n${body}\n'@`)).toEqual(text(body));
    expect(powerShell(`git commit -m @'\r\na\r\n\r\nb\r\n'@`)).toEqual(text("a\n\nb"));
  });

  it("is read with PowerShell's escapes", () => {
    expect(powerShell('git commit -m "a`n`nb costs `$5"')).toEqual(text("a\n\nb costs $5"));
    expect(powerShell("git commit -m 'a $x'")).toEqual(text("a $x"));
  });

  it("may be in a file whose path holds backslashes", () => {
    expect(powerShell("git commit -F C:\\tmp\\m.txt")).toEqual([
      { kind: "file", file: "C:/tmp/m.txt", trailers: [] },
    ]);
  });

  it.each([
    ['git commit -m @"\nfix $x\n"@', "use @' and '@"],
    ['git commit -m "a $x"', "from $x"],
    ["$m = @'\na\n'@\ngit commit -m $m", "from $m"],
  ])("cannot be read in %s", (command, why) => {
    expect(whyNot(powerShell(command))).toContain(why);
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./hooks/commit-messages.test.ts ./hooks/shell-words.test.ts
```

The first file fails on `Cannot find module './commit-messages'`. The second passes, and has to keep passing
unchanged: it holds the answers of `heredocsOf` and `withoutHereStrings`.

- [ ] **Write the implementation**

`hooks/commit-messages.ts`:

```ts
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

// PowerShell spells paths with backslashes and its here-strings span lines: both are put aside
// before the shell reading, which would take them for escapes and for commands.
const powerShellText = (command: string): { text: string; strings: Map<string, Read> } => {
  const strings = new Map<string, Read>();
  const text = replaceHereStrings({
    text: command,
    replace: ({ quote, body }) => {
      const name = `ccgh-here-string-${strings.size}`;
      const plain = quote === '"' ? withoutBackquotes(body) : body;

      strings.set(
        name,
        quote === '"' && expansion.test(plain)
          ? { why: "PowerShell expands a here-string between double quotes: use @' and '@" }
          : { text: plain.replaceAll("\r\n", "\n") },
      );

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
```

`hooks/shell-words.ts` already finds heredocs and here-strings, and throws away what this needs: the delimiter,
whether it was quoted, and the text of a here-string.

```diff
diff --git a/hooks/shell-words.ts b/hooks/shell-words.ts
--- a/hooks/shell-words.ts
+++ b/hooks/shell-words.ts
@@ -12,16 +12,18 @@ const blanks = new Set([" ", "\t", "\r"]);
 const escapable = new Set(['"', "\\", "$", "`"]);
 
 type Heredoc = { opener: string; body: string };
+// `literal` when its delimiter is quoted: the shell then expands nothing in the body.
+type Document = Heredoc & { delimiter: string; literal: boolean };
 
 const literal = (text: string): string => text.replace(/[$`]/g, "\\$&");
 
 // The text as the shell that is handed it reads it again, its literal `$` and backquotes live.
 export const unescaped = (text: string): string => text.replace(/\\([$`])/g, "$1");
 
-const readHeredocs = (text: string): { kept: string[]; heredocs: Heredoc[] } => {
+const readHeredocs = (text: string): { kept: string[]; documents: Document[] } => {
   const lines = text.split("\n");
   const kept: string[] = [];
-  const heredocs: Heredoc[] = [];
+  const documents: Document[] = [];
   let index = 0;
 
   while (index < lines.length) {
@@ -31,23 +33,31 @@ const readHeredocs = (text: string): { kept: string[]; heredocs: Heredoc[] } =>
     index += 1;
 
     for (const match of opener.replaceAll("<<<", "   ").matchAll(heredocMarker)) {
-      const delimiter = match[1] ?? match[2] ?? match[3];
+      const delimiter = (match[1] ?? match[2] ?? match[3]) as string;
       const end = lines.findIndex((candidate, at) => at >= index && candidate.trim() === delimiter);
 
       // Without its closing line the marker was text inside quotes, and what follows is commands.
       if (end !== -1) {
-        heredocs.push({ opener, body: lines.slice(index, end).join("\n") });
+        documents.push({
+          opener,
+          body: lines.slice(index, end).join("\n"),
+          delimiter,
+          literal: match[3] === undefined || match[0].includes("\\"),
+        });
         index = end + 1;
       }
     }
   }
 
-  return { kept, heredocs };
+  return { kept, documents };
 };
 
 export const withoutHeredocBodies = (text: string): string => readHeredocs(text).kept.join("\n");
 
-export const heredocsOf = (text: string): Heredoc[] => readHeredocs(text).heredocs;
+export const documentsOf = (text: string): Document[] => readHeredocs(text).documents;
+
+export const heredocsOf = (text: string): Heredoc[] =>
+  documentsOf(text).map(({ opener, body }) => ({ opener, body }));
 
 export const commandsOf = (text: string): string[][] => {
   const source = withoutHeredocBodies(text);
@@ -154,9 +164,19 @@ export const commandsOf = (text: string): string[][] => {
 
 // A PowerShell here-string holds text, apostrophes included, that a shell reading would take for
 // quotes and commands.
-const hereString = /@(['"])[ \t]*\r?\n[\s\S]*?\r?\n\1@/g;
-
-export const withoutHereStrings = (text: string): string => text.replace(hereString, "''");
+const hereString = /@(['"])[ \t]*\r?\n([\s\S]*?)\r?\n\1@/g;
+
+export const replaceHereStrings = ({
+  text,
+  replace,
+}: {
+  text: string;
+  replace: (found: { quote: string; body: string }) => string;
+}): string =>
+  text.replace(hereString, (_, quote: string, body: string) => replace({ quote, body }));
+
+export const withoutHereStrings = (text: string): string =>
+  replaceHereStrings({ text, replace: () => "''" });
 
 // What runs inside a word: `$(…)`, nested ones included, and backquotes.
 export const substitutionsOf = (word: string): string[] => {
```

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add hooks/commit-messages.ts hooks/commit-messages.test.ts hooks/shell-words.ts
```

```bash
git commit -F - <<'EOF'
feat(plugin): read the message a command commits with

A hook sees the text of a command, and has to know the message before the commit
exists. What the shell would replace is said to be unreadable, never guessed.

Record: 2027-01-01-1201-check-commit-messages/02-read-the-message-of-a-command
EOF
```
