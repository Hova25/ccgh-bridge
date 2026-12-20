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
`rg hooksPath src/` pass. So it reads commands as a shell splits them rather than as raw text.
This task delivers that reader, `hooks/shell-words.ts`, on its own, because it is a parser with
its own cases. A quoted string is one word, without its quotes, even when empty. A heredoc's body
is no word at all, even inside a command substitution, which is how Claude writes commit
messages. `;`, `&&`, `||`, `|`, `&`, a newline and parentheses end a command. A redirection is a
word of its own (`>` or `>>`), without the descriptor before it; a duplication such as `2>&1`
names no file and leaves no word. A comment and a line continuation leave nothing. It is not a
shell: variables and substitutions are kept as written, and a heredoc marker without a closing
line is taken for text inside quotes, so the lines after it stay commands.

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

- [ ] **Write the failing test**

`hooks/shell-words.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { commandsOf, withoutHeredocBodies } from "./shell-words";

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

export const withoutHeredocBodies = (text: string): string => {
  const lines = text.split("\n");
  const kept: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] as string;

    kept.push(line);
    index += 1;

    for (const match of line.replaceAll("<<<", "   ").matchAll(heredocMarker)) {
      const delimiter = match[1] ?? match[2] ?? match[3];
      const end = lines.findIndex((candidate, at) => at >= index && candidate.trim() === delimiter);

      // Without its closing line the marker was text inside quotes, and what follows is commands.
      if (end !== -1) index = end + 1;
    }
  }

  return kept.join("\n");
};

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
```

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks/shell-words.test.ts
bun run verify
```

Expected: PASS, 11 tests.

- [ ] **Commit**

```bash
git add hooks/shell-words.ts hooks/shell-words.test.ts
git commit -m "Read a command line as shell words"
```
