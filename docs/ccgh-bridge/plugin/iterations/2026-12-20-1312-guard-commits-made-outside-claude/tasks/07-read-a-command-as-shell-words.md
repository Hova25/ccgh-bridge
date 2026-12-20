---
title: Read a command as shell words
order: 7
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Read a command as shell words

The rule that refuses ways of skipping the git hooks (task 8) must not refuse a commit message or
a search that merely names what it guards: `git commit -m "Refuse --no-verify"` and
`rg hooksPath src/` pass. It must still see a skip written behind a keyword, in a substitution
or in a string handed to a shell. So it reads commands as a shell splits them rather than as raw
text. This task delivers that reader, `hooks/shell-words.ts`, on its own, because it is a parser
with its own cases.

- **Words.** A quoted string is one word, without its quotes, even when empty. A backquoted
  command and a `$(…)` stay in one word, so that what runs inside them can be read on its own.
  `;`, `&&`, `||`, `|`, `&`, a newline and parentheses end a command. A redirection is a word of
  its own (`>` or `>>`), without the descriptor before it; a duplication such as `2>&1` names no
  file and leaves no word. A comment and a line continuation leave nothing.
- **Heredocs.** A heredoc's body is no word at all, even inside a command substitution, which is
  how Claude writes commit messages. `heredocsOf` still gives each body with the line that opened
  it, for the rule to read a body fed to a shell.
- **PowerShell here-strings.** `@'…'@` and `@"…"@` hold text, apostrophes included, that a shell
  reading would take for quotes and commands, so they become one empty word.
- **The command behind its prefixes.** `commandOf` sets aside leading assignments, the keywords
  `if then elif else do while until ! { }`, wrappers such as `rtk`, `sudo` or `time`, and `env`,
  `timeout` and `xargs` with their options.
- **git's own options.** `gitOf` reads the options git takes before its subcommand, with their
  values, then the subcommand and the rest.

It is not a shell: variables are kept as written, and a heredoc marker without a closing line is
taken for text inside quotes, so the lines after it stay commands. A single-quoted string that
contains `$(…)` is read like a double-quoted one, so a substitution it only names is read as
well: the reading errs towards seeing a command.

**Files**

- Create: `hooks/shell-words.ts`
- Test: `hooks/shell-words.test.ts`

**Interfaces**

- Consumes: nothing.
- Produces, in `hooks/shell-words.ts`:
  - `const commandsOf: (text: string) => string[][]`, the commands of a command line, each the
    list of its words.
  - `const withoutHeredocBodies: (text: string) => string`, the text with each heredoc's body
    and closing line removed.
  - `const heredocsOf: (text: string) => Array<{ opener: string; body: string }>`.
  - `const withoutHereStrings: (text: string) => string`.
  - `const substitutionsOf: (word: string) => string[]`, the text inside each `$(…)` and
    backquoted command of a word.
  - `const commandOf: (words: string[]) => { variables: string[]; command: string[] }`.
  - `const gitOf: (command: string[]) => { options: Array<{ name: string; value: string }>;
    subcommand: string; rest: string[] } | null`, `null` when the command is not git.

- [ ] **Write the failing test**

`hooks/shell-words.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import {
  commandOf,
  commandsOf,
  gitOf,
  heredocsOf,
  substitutionsOf,
  withoutHeredocBodies,
  withoutHereStrings,
} from "./shell-words";

describe("commandsOf", () => {
  it("splits a line into commands and their words", () => {
    expect(commandsOf("git add . && git commit -m x; git push | tail -1")).toEqual([
      ["git", "add", "."],
      ["git", "commit", "-m", "x"],
      ["git", "push"],
      ["tail", "-1"],
    ]);
  });

  it("keeps a quoted string as one word, without its quotes, empty or not", () => {
    expect(commandsOf(`git commit -m "Refuse --no-verify and HUSKY=0" -m '' x`)).toEqual([
      ["git", "commit", "-m", "Refuse --no-verify and HUSKY=0", "-m", "", "x"],
    ]);
  });

  it("reads an escaped quote inside double quotes as part of the word", () => {
    expect(commandsOf(String.raw`echo "say \"hi\" to C:\Users"`)).toEqual([
      ["echo", String.raw`say "hi" to C:\Users`],
    ]);
  });

  it("drops a heredoc's body, even inside a command substitution", () => {
    const command = [
      `git commit -m "$(cat <<'EOF'`,
      "Never git push --no-verify; HUSKY=0 is refused (and so is -n)",
      "EOF",
      `)" && git push`,
    ].join("\n");

    expect(commandsOf(command)).toEqual([
      ["git", "commit", "-m", "$(cat <<'EOF'\n)"],
      ["git", "push"],
    ]);
  });

  it("keeps the lines after a heredoc marker that has no closing line", () => {
    expect(commandsOf(`echo "use <<EOF"\ngit push --no-verify`)).toEqual([
      ["echo", "use <<EOF"],
      ["git", "push", "--no-verify"],
    ]);
  });

  it("makes a redirection its own word, without the descriptor before it", () => {
    expect(commandsOf("echo x >> .git/config 2>/dev/null; echo y >.git/HEAD 2>&1")).toEqual([
      ["echo", "x", ">>", ".git/config", ">", "/dev/null"],
      ["echo", "y", ">", ".git/HEAD"],
    ]);
  });

  it("keeps a command substitution in one word, parentheses included", () => {
    expect(commandsOf("x=$(git rev-parse HEAD) git commit")).toEqual([
      ["x=$(git rev-parse HEAD)", "git", "commit"],
    ]);
  });

  it("skips a comment, and a line continuation", () => {
    expect(commandsOf("git status # --no-verify\ngit \\\n  push")).toEqual([
      ["git", "status"],
      ["git", "push"],
    ]);
  });

  it("splits on parentheses and newlines too", () => {
    expect(commandsOf("(cd x && git commit)\ngit push")).toEqual([
      ["cd", "x"],
      ["git", "commit"],
      ["git", "push"],
    ]);
  });
});

describe("withoutHeredocBodies", () => {
  it("leaves a here-string alone", () => {
    expect(withoutHeredocBodies("cat <<<EOF\nnext\nEOF")).toBe("cat <<<EOF\nnext\nEOF");
  });

  it("drops the body and its closing line, indented or with a carriage return", () => {
    expect(withoutHeredocBodies("cat <<-END\n\tbody\n\tEND\r\nafter")).toBe("cat <<-END\nafter");
  });
});

describe("what runs inside text", () => {
  it("keeps a backquoted command in one word", () => {
    expect(commandsOf("echo `git push --no-verify` done")).toEqual([
      ["echo", "`git push --no-verify`", "done"],
    ]);
  });

  it("finds the commands of $(…), nested ones included, and of backquotes", () => {
    expect(substitutionsOf("x=$(git commit $(echo -n) -m y)")).toEqual([
      "git commit $(echo -n) -m y",
    ]);
    expect(substitutionsOf("a`git push`b")).toEqual(["git push"]);
    expect(substitutionsOf("plain")).toEqual([]);
  });

  it("gives each heredoc's body with the line that opened it", () => {
    expect(heredocsOf("bash <<'EOF'\ngit push\nEOF\ncat <<END\nx\nEND")).toEqual([
      { opener: "bash <<'EOF'", body: "git push" },
      { opener: "cat <<END", body: "x" },
    ]);
  });

  it("turns a PowerShell here-string into an empty word, apostrophes and all", () => {
    expect(withoutHereStrings("git commit -m @'\nIt doesn't; rm x\n'@ && git push")).toBe(
      "git commit -m '' && git push",
    );
    expect(withoutHereStrings('git commit -m @"\nIt\'s "quoted"\n"@')).toBe("git commit -m ''");
  });
});

describe("commandOf", () => {
  it("sets aside assignments, keywords, and what runs its arguments as a command", () => {
    for (const words of [
      ["HUSKY=0", "git", "push"],
      ["if", "!", "git", "push"],
      ["{", "rtk", "git", "push"],
      ["env", "-u", "PATH", "git", "push"],
      ["timeout", "-k", "5", "60", "git", "push"],
      ["xargs", "-n", "1", "git", "push"],
    ]) {
      expect(commandOf(words).command, words.join(" ")).toEqual(["git", "push"]);
    }

    expect(commandOf(["A=1", "B=2", "git"]).variables).toEqual(["A", "B"]);
  });
});

describe("gitOf", () => {
  it("reads git's own options, with their values, then its subcommand", () => {
    expect(gitOf(["git", "-C", "../x", "-c", "a.b=c", "--no-pager", "commit", "-m", "y"])).toEqual({
      options: [
        { name: "-C", value: "../x" },
        { name: "-c", value: "a.b=c" },
        { name: "--no-pager", value: "" },
      ],
      subcommand: "commit",
      rest: ["-m", "y"],
    });
    expect(gitOf(["/usr/bin/git.exe", "--git-dir=.git", "push"])?.subcommand).toBe("push");
    expect(gitOf(["digit", "commit"])).toBeNull();
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test hooks/shell-words.test.ts
```

Expected: FAIL, `hooks/shell-words.ts` does not exist.

- [ ] **Write the implementation**

`hooks/shell-words.ts`:

```ts
// Reads a command line the way a shell splits it, closely enough to tell an option from the text
// of a message: a quoted string is one word, a heredoc's body is no word at all, and an operator
// ends a command. It is not a shell: expansions are left as written.

const heredocMarker = /<<-?\s*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([A-Za-z_][\w-]*))/g;
const separators = new Set([";", "&", "|", "\n", "(", ")"]);
const blanks = new Set([" ", "\t", "\r"]);
const escapable = new Set(['"', "\\", "$", "`"]);

type Heredoc = { opener: string; body: string };

const readHeredocs = (text: string): { kept: string[]; heredocs: Heredoc[] } => {
  const lines = text.split("\n");
  const kept: string[] = [];
  const heredocs: Heredoc[] = [];
  let index = 0;

  while (index < lines.length) {
    const opener = lines[index] as string;

    kept.push(opener);
    index += 1;

    for (const match of opener.replaceAll("<<<", "   ").matchAll(heredocMarker)) {
      const delimiter = match[1] ?? match[2] ?? match[3];
      const end = lines.findIndex((candidate, at) => at >= index && candidate.trim() === delimiter);

      // Without its closing line the marker was text inside quotes, and what follows is commands.
      if (end !== -1) {
        heredocs.push({ opener, body: lines.slice(index, end).join("\n") });
        index = end + 1;
      }
    }
  }

  return { kept, heredocs };
};

export const withoutHeredocBodies = (text: string): string => readHeredocs(text).kept.join("\n");

export const heredocsOf = (text: string): Heredoc[] => readHeredocs(text).heredocs;

export const commandsOf = (text: string): string[][] => {
  const source = withoutHeredocBodies(text);
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  let open = false;
  let depth = 0;

  const endWord = () => {
    if (open) words.push(word);
    word = "";
    open = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };

  for (let at = 0; at < source.length; at += 1) {
    const char = source[at] as string;
    const next = source[at + 1] ?? "";

    if (char === "'") {
      const close = source.indexOf("'", at + 1);
      const end = close === -1 ? source.length : close;

      word += source.slice(at + 1, end);
      open = true;
      at = end;
    } else if (char === '"') {
      let inner = at + 1;

      while (inner < source.length && source[inner] !== '"') {
        const escaped = source[inner] === "\\" && escapable.has(source[inner + 1] ?? "");

        word += escaped ? source[inner + 1] : source[inner];
        inner += escaped ? 2 : 1;
      }

      open = true;
      at = inner;
    } else if (char === "`") {
      const close = source.indexOf("`", at + 1);
      const end = close === -1 ? source.length : close;

      word += source.slice(at, end + 1);
      open = true;
      at = end;
    } else if (char === "\\" && next !== "") {
      if (next !== "\n") {
        word += next;
        open = true;
      }

      at += 1;
    } else if (char === "#" && !open && depth === 0) {
      const close = source.indexOf("\n", at);

      at = (close === -1 ? source.length : close) - 1;
    } else if (char === "$" && next === "(") {
      depth += 1;
      word += "$(";
      open = true;
      at += 1;
    } else if (depth > 0) {
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
      word += char;
    } else if (char === ">" || (char === "&" && next === ">")) {
      // A descriptor written before the operator belongs to it, not to the command.
      if (/^\d+$/.test(word)) open = false;
      endWord();

      let end = char === "&" ? at + 1 : at;
      const appends = source[end + 1] === ">";

      if (appends || source[end + 1] === "|") end += 1;

      // `>&1` duplicates a descriptor: there is no file to name.
      if (source[end + 1] === "&") {
        end += 1;
        while (/[\d-]/.test(source[end + 1] ?? "")) end += 1;
      } else {
        words.push(appends ? ">>" : ">");
      }

      at = end;
    } else if (separators.has(char)) {
      endCommand();
    } else if (blanks.has(char)) {
      endWord();
    } else {
      word += char;
      open = true;
    }
  }

  endCommand();

  return commands;
};

// A PowerShell here-string holds text, apostrophes included, that a shell reading would take for
// quotes and commands.
const hereString = /@(['"])[ \t]*\r?\n[\s\S]*?\r?\n\1@/g;

export const withoutHereStrings = (text: string): string => text.replace(hereString, "''");

// What runs inside a word: `$(…)`, nested ones included, and backquotes.
export const substitutionsOf = (word: string): string[] => {
  const found: string[] = [];

  for (let at = 0; at < word.length; at += 1) {
    if (word[at] === "`") {
      const close = word.indexOf("`", at + 1);

      if (close === -1) break;
      found.push(word.slice(at + 1, close));
      at = close;
    } else if (word.startsWith("$(", at)) {
      let depth = 1;
      let end = at + 2;

      while (end < word.length && depth > 0) {
        if (word[end] === "(") depth += 1;
        if (word[end] === ")") depth -= 1;
        end += 1;
      }

      found.push(word.slice(at + 2, depth === 0 ? end - 1 : end));
      at = end - 1;
    }
  }

  return found;
};

const assignment = /^[A-Za-z_][A-Za-z0-9_]*=/;
const wrappers = new Set(["rtk", "command", "exec", "sudo", "nice", "time", "nohup", "builtin"]);
const keywords = new Set(["if", "then", "elif", "else", "do", "while", "until", "!", "{", "}"]);
// Options of these that take the next word as their value.
const valueOptions: Record<string, Set<string>> = {
  env: new Set(["-u", "-C", "-S", "--unset", "--chdir"]),
  timeout: new Set(["-s", "-k", "--signal", "--kill-after"]),
  xargs: new Set(["-I", "-n", "-L", "-P", "-d", "-a", "-E", "-s", "--max-args", "--delimiter"]),
};

export const commandOf = (words: string[]): { variables: string[]; command: string[] } => {
  const variables: string[] = [];
  let at = 0;

  while (at < words.length) {
    const word = words[at] as string;
    const options = valueOptions[word];

    if (assignment.test(word)) {
      variables.push(word.slice(0, word.indexOf("=")));
      at += 1;
    } else if (options) {
      at += 1;
      while ((words[at] ?? "").startsWith("-")) at += options.has(words[at] as string) ? 2 : 1;
      // A duration comes before the command timeout runs.
      if (word === "timeout") at += 1;
    } else if (wrappers.has(word) || keywords.has(word)) {
      at += 1;
    } else {
      break;
    }
  }

  return { variables, command: words.slice(at) };
};

// The options git takes before its subcommand that read the next word as their value.
const gitValueOptions = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--config-env",
]);

export const gitOf = (
  command: string[],
): {
  options: Array<{ name: string; value: string }>;
  subcommand: string;
  rest: string[];
} | null => {
  if (!/(?:^|[\\/])git(?:\.exe)?$/i.test(command[0] ?? "")) return null;

  const options: Array<{ name: string; value: string }> = [];
  let at = 1;

  while (at < command.length && (command[at] as string).startsWith("-")) {
    const [name = "", attached] = (command[at] as string).split(/=(.*)/s);
    const separate = attached === undefined && gitValueOptions.has(name);
    const value = attached ?? (separate ? (command[at + 1] ?? "") : "");

    options.push({ name, value });
    at += separate ? 2 : 1;
  }

  return { options, subcommand: command[at] ?? "", rest: command.slice(at + 1) };
};
```

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks/shell-words.test.ts
bun run verify
```

Expected: PASS, 17 tests.

- [ ] **Commit**

```bash
git add hooks/shell-words.ts hooks/shell-words.test.ts
git commit -m "Read a command line as shell words"
```
