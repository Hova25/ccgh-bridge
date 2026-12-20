---
title: Run check before every commit Claude makes
order: 5
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Run check before every commit Claude makes

The commit hook, `check-staged-files`, changes in three ways.

First, it runs each command of `check` as written, in the repository's root, with nothing
appended. Today it appends the staged file names, so `bun run verify` becomes
`bun run verify a.ts` and its last step tests one file.

Second, it never leaves a commit to the git hooks of task 4. Claude can make git skip its hooks
in more ways than a hook reading the command can see: an unstaged `exit 0` in `.husky/pre-commit`,
a fake `biome` in `node_modules/.bin`, another `HOME` or `GIT_DIR`, a section of the git
configuration removed. So `check` runs before each of Claude's commits whatever hooks the clone
has, and the git hooks guard what people commit.

Third, it finds every commit the command runs, and follows a rule of prudence: when it finds a
commit but cannot tell which files that commit will record, `check` runs on everything. Today it
reads the files staged before the command runs and a pattern on the raw text, so
`git add a.ts && git commit -m m`, `git commit -am m` and `git commit -m m a.ts` all commit a
file nothing checked, and a commit written behind `x=`, `bash -c`, `if`, `timeout` or git's full
path is not seen at all. It now reads the command as shell words, through task 1's reader, in
every text the shell runs (`textsRunBy`). It keeps to the staged files only for exactly one
commit, read whole at the top level, matched by the pattern that resolves the commit's
directory, with options it knows stage nothing, and nothing else in the command that may stage:
`cd`, `echo`, `git status` and their kind leave the index as it is; any other command may not. A
git subcommand it cannot read (`git $sub`, a PowerShell splat, `Start-Process git`) counts as a
commit it cannot read, and so does a commit the pattern finds where the reading finds none, as in
a PowerShell script block. Text that only names a commit, in a message, a heredoc or a search,
stays inert.

This detection is best effort: it reads the text of a command, not what the shell makes of it.
The gate stays CI, with a ruleset on `main` that requires `validate`; `CLAUDE.md` and the README
say so. The adoption templates `ccgh init` writes into every repository still describe the old
contract ("Keep the commands that accept files"), so they follow.

**Files**

- Modify: `hooks/context.ts`, `hooks/shell.ts`, `hooks/rules/check-staged-files.ts`
- Modify: `CLAUDE.md`, `README.md`
- Modify: `src/templates/adoption/task.md`, `src/templates/adoption/spec.md`,
  `src/templates/adoption/brainstorm.md`
- Test: `hooks/shell.test.ts`, `hooks/rules/check-staged-files.test.ts`

**Interfaces**

- Consumes: `commandsOf`, `commandOf`, `gitOf`, `programOf`, `textsRunBy` and
  `withoutHereStrings` from `hooks/shell-words.ts`, task 1; `commitCommand` from
  `hooks/commit.ts`; the README section *What checks what* from task 4.
- Produces, in `hooks/context.ts`: `check: () => string`, replacing
  `check: (input: { files: string[] }) => string`.

- [ ] **Write the failing test**

In `hooks/shell.test.ts`, replace everything from
`it("reports nothing when every command passes", …)` to the end of the file with:

```ts
  it("reports nothing when every command passes", async () => {
    await configure(["bun --version"]);

    expect(shell({ directory }).check()).toBe("");
  });

  it("reports a command that cannot start, rather than taking silence for a pass", async () => {
    await configure(["no-such-check-command-anywhere"]);

    expect(shell({ directory }).check()).toMatch(/^no-such-check-command-anywhere: could not run/);
  });

  it("reports a command that fails without printing anything", async () => {
    await configure(["bun -e process.exit(3)"]);

    expect(shell({ directory }).check()).toMatch(/exited with 3/);
  });

  it("runs each command as written, in the repository's root, with nothing appended", async () => {
    await configure(["bun -e console.log(process.cwd(),process.argv.length);process.exit(1)"]);
    await mkdir(join(directory, "deep", "deeper"), { recursive: true });

    expect(shell({ directory: join(directory, "deep", "deeper") }).check()).toBe(`${directory} 1`);
  });
});
```

`bun -e` with no extra argument has a `process.argv` of length 1, and 2 when one is appended, so
the fourth test fails the day a file name is appended again. The expectation of the second test
changes: it read `no-such-check-command-anywhere a\.ts: could not run`, and the file name is no
longer appended.

`hooks/rules/check-staged-files.test.ts` becomes:

```ts
import { describe, expect, it } from "bun:test";
import type { HookInput } from "../context";
import { fake } from "../fake-context";
import { decide } from "./check-staged-files";

const commit = { tool_input: { command: "git commit -m x" } };

const context = ({
  files,
  failures = "",
  check = ["bun run lint"],
}: {
  files: string[];
  failures?: string;
  check?: string[];
}) =>
  fake({
    stagedFiles: () => files,
    check: () => failures,
    configuration: () => ({ check }),
  });

const bash = (command: string): HookInput => ({ tool_name: "Bash", tool_input: { command } });
const powerShell = (command: string): HookInput => ({
  tool_name: "PowerShell",
  tool_input: { command },
});

describe("check-staged-files", () => {
  it("ignores a command that is not a commit", () => {
    const decision = decide({
      input: { tool_input: { command: "git status" } },
      context: context({ files: ["a.ts"], failures: "a.ts:1 arrow-constants" }),
    });

    expect(decision).toBeNull();
  });

  it("allows a commit whose staged files pass", () => {
    expect(decide({ input: commit, context: context({ files: ["a.ts"] }) })).toBeNull();
  });

  it("refuses a commit whose staged files fail, showing what failed", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["a.ts"], failures: "a.ts:1 arrow-constants" }),
    });

    expect(decision).toMatch(/arrow-constants/);
    expect(decision).toMatch(/ccgh\.json/);
  });

  it("ignores a commit staging nothing it can check", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["README.md", "biome.json"], failures: "should not be reached" }),
    });

    expect(decision).toBeNull();
  });

  it("ignores a commit staging nothing at all", () => {
    expect(decide({ input: commit, context: context({ files: [] }) })).toBeNull();
  });

  it("checks astro and mjs files too, not only typescript", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["a.astro", "b"], failures: "b.mjs:4 arrow-constants" }),
    });

    expect(decision).toMatch(/b\.mjs:4/);
  });

  it("checks every JavaScript and TypeScript flavour, React components included", () => {
    for (const file of ["a.tsx", "a.jsx", "a.js", "a.cjs", "a.cts", "a.vue", "a.svelte"]) {
      const decision = decide({
        input: commit,
        context: context({ files: [file], failures: `${file}:1 failed` }),
      });

      expect(decision, file).toContain(`${file}:1 failed`);
    }
  });

  it("is inert when the repository configures no check", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["a.ts"], failures: "a.ts: no semicolon", check: [] }),
    });

    expect(decision).toBeNull();
  });

  it("names the commands it ran, rather than a command from another repository", () => {
    const decision = decide({
      input: commit,
      context: context({ files: ["a.ts"], failures: "a.ts: no semicolon" }),
    });

    expect(decision).toContain("a.ts: no semicolon");
    expect(decision).toContain("bun run lint");
  });

  // What the index holds before the command runs is all a hook can read: when the command may
  // stage more, or commits where the reading cannot follow, check runs on everything.
  it("runs check when the command may stage what the hook cannot see, nothing staged before it", () => {
    for (const command of [
      "git add a.ts && git commit -m m",
      "git commit -am m",
      "git commit -a -m m",
      "git commit --all -m m",
      "git commit -m m a.ts",
      "git commit -m m -- a.ts",
      "git commit -i a.ts -m m",
      "git commit --pathspec-from-file=list -m m",
      "git commit $files -m m",
      "git commit {-a,-q} -m m",
      "GIT_INDEX_FILE=/tmp/index git commit -m m",
      "git --git-dir=../.git commit -m m",
      "git --work-tree=/tmp/other commit -m m",
      "git stash pop && git commit -m m",
      "./stage.sh && git commit -m m",
      "git commit -m a && cd ../other && git commit -m b",
    ]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }
  });

  it("runs check for a commit the shell runs inside something else", () => {
    for (const command of [
      "x=`git commit -m m`",
      "x=$(git commit -m m)",
      'echo "$(git commit -m m)"',
      "bash -c 'git commit -m m'",
      'sh -c "cd . && git commit -m m"',
      "git rebase -x 'git commit --amend --no-edit' HEAD~1",
      "find . -maxdepth 0 -exec git commit -m m \\;",
      ["bash <<'EOF'", "git commit -m m", "EOF"].join("\n"),
    ]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }

    for (const command of [
      "& 'C:\\Program Files\\Git\\cmd\\git.exe' commit -m m",
      "pwsh -Command 'git commit -m m'",
      "iex 'git commit -m m'",
      "Invoke-Expression 'git commit -m m'",
      "Invoke-Command -ScriptBlock { git commit -am m }",
      "icm { git commit -m m }",
    ]) {
      const decision = decide({
        input: powerShell(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }
  });

  it("keeps to the staged files for a commit it can read whole, its message in a heredoc", () => {
    for (const command of [
      "git commit -m m",
      "git commit -q -s -m m --no-edit",
      "git -C ../worktrees/x commit --amend --no-edit",
      "git status && git commit -m m",
      [
        `cd ../worktrees/x && git commit -m "$(cat <<'EOF'`,
        "Mention git add a.ts && git commit -am x in the message",
        "EOF",
        `)"`,
      ].join("\n"),
      "git commit -F - <<'EOF'\nMention git commit -a here\nEOF",
    ]) {
      for (const files of [[], ["README.md"]]) {
        const decision = decide({
          input: bash(command),
          context: context({ files, failures: "a.ts: failed" }),
        });

        expect(decision, `${command} ${files}`).toBeNull();
      }

      const staged = decide({
        input: bash(command),
        context: context({ files: ["a.ts"], failures: "a.ts: failed" }),
      });

      expect(staged, command).toContain("a.ts: failed");
    }

    for (const command of [
      ["git commit -m @'", "Mention git add a.ts and git commit -a", "'@"].join("\n"),
      "git commit -m 'It''s done'",
      "& git commit -m m",
      "Set-Location C:\\work\\x; git commit -m m",
    ]) {
      const decision = decide({
        input: powerShell(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toBeNull();
    }
  });

  // The rule judges the index of the directory it resolves from the text, which follows `cd` and
  // `-C` but not a commit spelled otherwise: there it cannot know what is staged.
  it("runs check for a commit spelled in a way the directory resolution does not follow", () => {
    for (const command of [
      "if git commit -m m; then echo done; fi",
      "! git commit -m m",
      "timeout 600 git commit -m m",
      "nohup git commit -m m",
      "/usr/bin/git commit -m m",
      '"git" commit -m m',
    ]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }
  });

  // A git subcommand written as a variable, a splat or an expression may be a commit.
  it("runs check when it cannot read which git subcommand runs", () => {
    for (const command of ["git $sub -m m", "git $(echo commit) -m m"]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }

    for (const command of [
      "$a = @('commit','-m','m'); git @a",
      "Start-Process git -ArgumentList 'commit','-m','m' -Wait -NoNewWindow",
      "saps git 'commit -m m'",
    ]) {
      const decision = decide({
        input: powerShell(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toContain("a.ts: failed");
    }
  });

  it("does not take text that only names a commit for one", () => {
    for (const command of [
      'echo "git commit -am x"',
      "rg 'git commit' hooks/",
      `gh pr create --title t --body "$(cat <<'EOF'\nRun git add a.ts && git commit -am x\nEOF\n)"`,
    ]) {
      const decision = decide({
        input: bash(command),
        context: context({ files: [], failures: "a.ts: failed" }),
      });

      expect(decision, command).toBeNull();
    }
  });
});
```

The nine tests before the comment are today's, unchanged but for the two helpers the new ones
use. The lists are the forms the second review of this iteration found the hook missed:
`x=`, `bash -c`, `if`, `timeout`, git's full path, `git add && git commit`, `-am`, `-m` with
paths, among others. The last two tests hold what stays quiet: a commit read whole judges the
staged files as before, and a message or a search that names a commit runs nothing.

- [ ] **Run it to verify it fails**

```bash
bun test hooks/shell.test.ts hooks/rules/check-staged-files.test.ts
```

Expected: FAIL, eight tests: the four of `hooks/shell.test.ts`, since `check` still destructures
an argument and appends the files, and four of `hooks/rules/check-staged-files.test.ts`:
*runs check when the command may stage what the hook cannot see*, *runs check for a commit the
shell runs inside something else*, *runs check for a commit spelled in a way the directory
resolution does not follow* and *runs check when it cannot read which git subcommand runs*.

- [ ] **Write the implementation**

`hooks/context.ts`, the `check` member:

```ts
  // The commands of `check`, run as written in the repository root: what they report, or "".
  check: () => string;
```

`hooks/shell.ts`, in `shell`, the `check` member:

```ts
    check: () =>
      (configuration({ from: directory }).check ?? [])
        .map((command) => {
          const [name, ...args] = command.split(" ");

          return attempt({
            command: name as string,
            args,
            cwd: repositoryRoot({ from: directory }),
          });
        })
        .join("\n")
        .trim(),
```

`hooks/rules/check-staged-files.ts` becomes:

```ts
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
```

A commit the pattern finds but the reading does not, such as one inside a PowerShell script
block (`Invoke-Command -ScriptBlock { git commit -am m }`), is a doubt too, and runs `check` on
everything. The pattern is matched there without the heredoc bodies, so a pull request body that
quotes `git commit -am x` on a line of its own stays inert.

`CLAUDE.md`, section *Checks*, replacing "The commit hook runs the same command through `check`
in `ccgh.json`.":

```markdown
Run `bun run verify` before pushing: Biome, `tsc --noEmit`, then `bun test`. Three layers run
checks, each for whom it reaches:

- The git hooks, installed by `bun install` through Husky, for every commit and push from a
  clone: Biome on the staged content before a commit, `bun run verify` before a push. A worktree
  runs them only after its own `bun install`.
- The Claude commit hook runs `check` from `ccgh.json` before each of Claude's commits, whatever
  git hooks the clone has.
- CI, the `validate` workflow, on every pull request, binds everyone.

The first two read what they can and are best effort; CI, with a ruleset on `main` that requires
`validate`, is the gate.
```

`README.md`, three changes. In *Configuring it*, the sentence on `check` becomes:

```markdown
`content` names the content directory. `check` names the commands the commit hook runs before
Claude's commits, each as written, in the repository's root: no file name is appended, so a
command that checks the whole repository, such as `bun run verify`, checks exactly that. They
run when the commit stages a JavaScript or TypeScript file, and whenever the hook cannot tell
what the commit will record: a command that stages files itself (`git add a.ts && git commit`,
`git commit -a`, paths after `git commit`), a commit run inside another command, behind a
prefix, or by a git it cannot read. With none, it runs nothing rather than somebody else's
checks. `language.refuse`
```

In *What checks what*, the first bullet becomes:

```markdown
- **The Claude hooks** run inside Claude Code, before each tool call. They refuse what the
  workflow forbids, and before each of Claude's commits they run the commands of `check` in
  `ccgh.json`, whatever git hooks the clone has: Claude can make git skip its hooks in more ways
  than a hook can read, so `check` never counts on them.
```

and after the bullet on CI:

```markdown
The first two are best effort. The Claude hooks read the text of a command, not what the shell
makes of it, and a form they miss is a gap; the git hooks are skipped by anyone who means to.
The gate is CI, once a ruleset on the base branch requires `validate` before a merge.
```

The adoption templates, written by `ccgh init` into every repository it adopts, follow the new
contract. In `src/templates/adoption/task.md`, the opening paragraph becomes:

```markdown
Choose the commands the commit hook runs before a commit that stages a JavaScript or TypeScript
file, and the validation workflow runs on every pull request, and write them into `check` in
`ccgh.json`. ccgh does not guess them: it proposes, and this task decides.
```

its **Produces** line:

```markdown
- Produces: `check` in `ccgh.json`, run as written in the repository root by the commit hook
  and by `ccgh-validate`.
```

the paragraph after `__PROPOSAL__`:

```markdown
The commit hook runs each command as written, in the repository's root, and appends nothing:
`tsc --noEmit` checks the whole project, as it does in CI. Every listed command runs before each
such commit, and before any commit whose staged files the hook cannot tell, so a slow one slows
every commit. Leave `check` empty when the repository's own CI already runs them.
```

and its first step:

```markdown
- [ ] **Run each proposed command once from the repository root**, the way the hook will run it.
```

In `src/templates/adoption/spec.md`, the goal on `check` becomes:

```markdown
- `check` in `ccgh.json` names the commands this repository wants run before a commit, or is
  deliberately left empty.
```

and the first failure mode:

```markdown
- A check command that fails in this repository fails every commit once it is listed; the task
  says to run each one before listing it.
```

In `src/templates/adoption/brainstorm.md`, "and whether they accept file arguments" becomes "and
how long a commit may wait for them".

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks
bun run verify
```

Expected: PASS, 15 tests in `hooks/rules/check-staged-files.test.ts` and 4 in
`hooks/shell.test.ts`. Each of these mutations fails a named test:

- dropping `depth === 0 &&`: *runs check for a commit the shell runs inside something else*;
- dropping `stagesNothing(git.rest)`: *runs check when the command may stage what the hook
  cannot see*;
- dropping `else if (!leavesTheIndex(command)) readable = false`: the same test, on
  `git add a.ts && git commit -m m`;
- dropping `&& named` from `known`: *runs check for a commit spelled in a way the directory
  resolution does not follow*;
- dropping the `unreadableGit` branch: *runs check when it cannot read which git subcommand
  runs*;
- leaving the rule on the pattern alone (`if (!named) return null`): *runs check for a commit
  the shell runs inside something else*;
- dropping `commits === 1 &&`: *runs check when the command may stage what the hook cannot see*,
  on its two commits;
- dropping the heredoc case of `stagesNothing`: *keeps to the staged files for a commit it can
  read whole*;
- setting `unread` to `false`: *runs check for a commit the shell runs inside something else*,
  on the script blocks;
- matching the pattern on the text with its heredoc bodies: *does not take text that only names
  a commit for one*;
- appending a file name again: the second and fourth tests of `hooks/shell.test.ts`.

No test reads the templates' text.

- [ ] **Commit**

```bash
git add hooks/context.ts hooks/shell.ts hooks/rules/check-staged-files.ts hooks/shell.test.ts hooks/rules/check-staged-files.test.ts CLAUDE.md README.md src/templates/adoption
git commit -m "Run check before every commit Claude makes, on everything when in doubt"
```
