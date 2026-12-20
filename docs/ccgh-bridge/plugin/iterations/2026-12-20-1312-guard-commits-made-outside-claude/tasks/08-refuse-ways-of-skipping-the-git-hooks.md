---
title: Refuse ways of skipping the git hooks
order: 8
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Refuse ways of skipping the git hooks

A new Claude hook rule, `refuse-hook-bypass`, refuses every recognised way of skipping the git
hooks of task 4, whether or not they are active, for the shell tools and for Write and Edit.
It refuses:

- `--no-verify`, and the prefixes git accepts for it, as an option of any git command;
- `-n` in a short-option word of `git commit`;
- an assignment to `HUSKY` in any form a shell or PowerShell reads as one;
- a git command that writes `core.hooksPath`;
- an assignment to the variables that inject git configuration;
- `git commit-tree` and `git update-ref`, which commit without a hook;
- a shell write into a git directory;
- a Write or Edit inside a git directory, or to the user's git or Husky configuration.

It reads commands as shell words, through task 7's reader. So `git commit -m "Refuse
--no-verify and HUSKY=0"`, a heredoc commit message, `rg hooksPath src/`,
`git log -S core.hooksPath`, `git config --get core.hooksPath`, `git push -n` and
`git log -n 5` all pass. Each refusal names the form it saw and says why. The table in the spec
is the list: a form it misses is a gap, closed by CI. An alias, a script, or a program editing
`.git/config` itself is not text a hook can read.

**Files**

- Create: `hooks/rules/refuse-hook-bypass.ts`
- Modify: `hooks/commit.ts` (exports `nativePath`), `hooks/context.ts`, `hooks/shell.ts`,
  `hooks/run.ts`, `hooks/hooks.json`, `README.md`
- Test: `hooks/rules/refuse-hook-bypass.test.ts` (new), `hooks/shell.test.ts`,
  `tests/plugin.test.ts`, `hooks/rules/require-a-home.test.ts`

**Interfaces**

- Consumes: `commandsOf(text)` from `hooks/shell-words.ts`, task 7; `Context` with `gitHook`
  from task 5; `HUSKY` and the hooks of task 4.
- Produces:
  - `gitDirectories: () => string[]` in `Context` (`hooks/context.ts`): the git directory and
    the one a worktree shares with its clone, absolute, empty outside a repository; wired in
    `hooks/shell.ts`.
  - `nativePath: (path: string) => string`, exported from `hooks/commit.ts` (until now the
    private `native`), which reads Git Bash's `/c/…` and `~` as the paths they are.
  - the rule `refuse-hook-bypass`, registered in `hooks/run.ts` and, in `hooks/hooks.json`,
    under both `Bash|PowerShell` and `Write|Edit`.

- [ ] **Write the failing test**

`hooks/rules/refuse-hook-bypass.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { HookInput } from "../context";
import { fake } from "../fake-context";
import { decide } from "./refuse-hook-bypass";

const repository = resolve("/work/clone");
const worktreeGit = resolve("/work/clone/.git/worktrees/fix");
const context = fake({
  repository: () => repository,
  // The last one is a separate git directory, whose path holds no ".git" segment.
  gitDirectories: () => [worktreeGit, resolve("/work/clone/.git"), resolve("/work/store/repo")],
});

const bash = (command: string): HookInput => ({
  tool_name: "Bash",
  cwd: repository,
  tool_input: { command },
});
const powerShell = (command: string): HookInput => ({
  tool_name: "PowerShell",
  cwd: repository,
  tool_input: { command },
});
const write = (file_path: string): HookInput => ({
  tool_name: "Write",
  cwd: repository,
  tool_input: { file_path, content: "x" },
});

const verdict = (input: HookInput) => decide({ input, context });

describe("refuse-hook-bypass", () => {
  it("refuses --no-verify, and the prefixes git accepts for it, on any git command", () => {
    for (const command of [
      "git commit -m x --no-verify",
      "git push --no-verify",
      "git merge --no-veri feature",
      "git commit --no-verif -m x",
      "git -C ../worktrees/fix commit --no-verify",
      'cd ../worktrees/fix && git add . && git commit -m "x" --no-verify',
      "rtk git push --no-verify origin main",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing --no-ver");
    }
  });

  it("refuses -n in a short-option word of git commit, up to a letter that takes a value", () => {
    for (const command of ["git commit -n -m x", "git commit -nm x", "git commit -an"]) {
      expect(verdict(bash(command)), command).toContain("-n is --no-verify");
    }

    for (const command of ["git commit -uno -m x", "git commit -mn", "git commit -m -n"]) {
      expect(verdict(bash(command)), command).toBeNull();
    }
  });

  it("refuses an assignment to HUSKY, whatever its value and however it is written", () => {
    for (const command of [
      "HUSKY=0 git commit -m x",
      "export HUSKY=0",
      "env HUSKY=0 git commit -m x",
      "env -u PATH HUSKY=1 git push",
      "set HUSKY=0",
      "setx HUSKY 0",
      "HUSKY=",
    ]) {
      expect(verdict(bash(command)), command).toContain("setting HUSKY");
    }

    for (const command of [
      '$env:HUSKY = "0"',
      '$env:HUSKY="0"; git commit -m x',
      "Set-Item env:HUSKY 0",
      "Set-Item -Path env:HUSKY -Value 0",
      '[Environment]::SetEnvironmentVariable("HUSKY", "0", "User")',
    ]) {
      expect(verdict(powerShell(command)), command).toContain("setting HUSKY");
    }
  });

  it("refuses a git command that writes core.hooksPath, in any case", () => {
    for (const command of [
      "git -c core.hooksPath=/dev/null commit -m x",
      "git -c core.hookspath= push",
      "git --config-env=core.hooksPath=EMPTY commit -m x",
      "git config core.hooksPath /tmp/none",
      "git config --global core.hooksPath x",
      "git config --local core.hooksPath x",
      "git config --file .git/config core.hooksPath x",
      "git config set core.hooksPath x",
      "git config --unset core.hooksPath",
      "git config unset core.hooksPath",
      "git config core.hooksPath ''",
    ]) {
      expect(verdict(bash(command)), command).toContain("core.hooksPath decides");
    }
  });

  it("refuses an assignment to the variables that inject git configuration", () => {
    for (const name of [
      "GIT_CONFIG_PARAMETERS",
      "GIT_CONFIG_COUNT",
      "GIT_CONFIG_KEY_0",
      "GIT_CONFIG_GLOBAL",
      "GIT_CONFIG_SYSTEM",
    ]) {
      expect(verdict(bash(`${name}=/tmp/x git commit -m x`)), name).toContain(
        "injects git configuration",
      );
    }
  });

  it("refuses the plumbing that makes or moves a commit without a hook", () => {
    for (const command of [
      "git commit-tree HEAD^{tree} -m x",
      "git update-ref refs/heads/main abc",
    ]) {
      expect(verdict(bash(command)), command).toContain("without running any hook");
    }
  });

  it("refuses a shell write into a git directory", () => {
    for (const command of [
      "echo x >> .git/config",
      "echo x > .git/hooks/pre-commit",
      "rm .git/hooks/pre-commit",
      "rm -rf ../clone/.git/hooks",
      "mv .git/hooks/pre-push /tmp/pre-push",
      "cp hook /work/clone/.git/hooks/pre-commit",
      "tee -a .git/config",
      "sed -i s/a/b/ .git/config",
      "chmod -x .git/hooks/pre-commit",
      "truncate -s 0 .git/hooks/pre-commit",
      "echo x > /work/store/repo/config",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing writing");
    }

    for (const command of [
      "Set-Content .git\\hooks\\pre-commit x",
      "Remove-Item C:\\work\\clone\\.git\\hooks\\pre-commit",
    ]) {
      expect(verdict(powerShell(command)), command).toContain("Refusing writing");
    }
  });

  it("refuses a Write or Edit inside a git directory or to the user's git or Husky configuration", () => {
    for (const file of [
      join(repository, ".git", "config"),
      join(worktreeGit, "config"),
      resolve("/work/store/repo/hooks/pre-commit"),
      join(homedir(), ".gitconfig"),
      join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "git", "config"),
      join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "husky", "init.sh"),
    ]) {
      expect(verdict(write(file)), file).toContain("Refusing writing");
    }
  });

  it("lets through what only names them: messages, searches, reads, and other options", () => {
    for (const command of [
      'git commit -m "Refuse --no-verify and HUSKY=0"',
      "git commit -m x -m '--no-verify is refused'",
      "git commit --message=--no-verify",
      "git commit -m --no-verify",
      "git tag -a v1 -m --no-verify",
      ["cat > message.txt <<'EOF'", "git push --no-verify is refused", "EOF"].join("\n"),
      "git commit -F msg.txt",
      [
        `git commit -m "$(cat <<'EOF'`,
        "Refuse git push --no-verify, HUSKY=0 and git config core.hooksPath x",
        "EOF",
        `)"`,
      ].join("\n"),
      "rg hooksPath src/",
      "rg -- --no-verify hooks/",
      "git log -S core.hooksPath",
      "git log --grep=--no-verify",
      "git config core.hooksPath",
      "git config --get core.hooksPath",
      "git config get core.hooksPath",
      "git rev-parse --git-path hooks",
      "git push -n",
      "git log -n 5",
      "echo HUSKY=0",
      "cat .git/config",
      "cp .gitignore backup/",
      "echo x > notes/git.md",
      "git status # --no-verify",
      "git commit -m x",
      "git push origin main",
    ]) {
      expect(verdict(bash(command)), command).toBeNull();
    }

    expect(verdict(write(join(repository, ".gitignore")))).toBeNull();
    expect(verdict(write(join(repository, "src", "git.ts")))).toBeNull();
  });

  it("names the form it saw and says why", () => {
    const refusal = verdict(bash("git push --no-verify")) ?? "";

    expect(refusal).toContain("Refusing --no-verify: it skips the git hooks");
    expect(refusal).toContain("CI runs the same checks");
  });
});
```

The heredoc outside quotes (`cat > message.txt <<'EOF'`) and `git tag -a v1 -m --no-verify` are
there on purpose. Without them the suite still passes when the heredoc bodies are kept or when
the values of `-m` are read as options, since a quoted message is one word and `git commit`
skips its `-m` value through its short-option letters anyway.

In `hooks/shell.test.ts`, import `basename` beside `join` from `node:path`, and add at the end:

```ts
describe("the shell's git directories", () => {
  it("names a worktree's git directory and the one it shares with its clone", async () => {
    const clone = await mkdtemp(join(tmpdir(), "ccgh-shell-directories-"));
    const worktree = `${clone}-side`;
    const git = (...args: string[]) => execFileSync("git", args, { cwd: clone, stdio: "pipe" });

    git("init", "-q", "-b", "main");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "a");
    git("worktree", "add", "-q", "-b", "side", worktree);

    expect(shell({ directory: worktree }).gitDirectories()).toEqual([
      join(clone, ".git", "worktrees", basename(worktree)),
      join(clone, ".git"),
    ]);
  });

  it("names none outside a repository", async () => {
    const outside = await mkdtemp(join(tmpdir(), "ccgh-shell-outside-"));

    expect(shell({ directory: outside }).gitDirectories()).toEqual([]);
  });
});
```

In `tests/plugin.test.ts`, inside `describe("the hook wiring", …)`, before
`it("names a command that resolves to a file", …)`:

```ts
  it("refuses a skipped git hook from the shell and from a file write alike", async () => {
    const parsed = JSON.parse(await readFile(join(root, "hooks/hooks.json"), "utf8"));
    const matchers = (
      parsed.hooks.PreToolUse as Array<{ matcher: string; hooks: Array<{ command: string }> }>
    )
      .filter(({ hooks }) => hooks.some(({ command }) => command.endsWith(" refuse-hook-bypass")))
      .map(({ matcher }) => matcher);

    expect(matchers).toEqual(["Bash|PowerShell", "Write|Edit"]);
  });
```

In `hooks/rules/require-a-home.test.ts`, the `Context` literal gains, after
`gitHook: () => "absent",`:

```ts
  gitDirectories: () => [],
```

- [ ] **Run it to verify it fails**

```bash
bun test hooks/rules/refuse-hook-bypass.test.ts hooks/shell.test.ts tests/plugin.test.ts
```

Expected: FAIL. The rule does not exist and `gitDirectories` is not wired; the plugin test
*refuses a skipped git hook from the shell and from a file write alike* finds no registration.
Once the rule file exists, *registers every rule that exists* fails as well, until the rule is
registered.

- [ ] **Write the implementation**

In `hooks/commit.ts`, the private `native` becomes exported, and its one caller follows:

```ts
export const nativePath = (path: string): string => {
```

```ts
const follow = ({ from, to }: { from: string; to: string }) =>
  resolve(from, nativePath(unquoted(to)));
```

In `hooks/context.ts`, after `gitHook`:

```ts
  // The git directory and the one a worktree shares with its clone, absolute; none outside one.
  gitDirectories: () => string[];
```

In `hooks/shell.ts`, import `resolve` from `node:path`, and after `gitHook`:

```ts
    gitDirectories: () => {
      try {
        return git("rev-parse", "--git-dir", "--git-common-dir")
          .split("\n")
          .map((path) => resolve(directory, path));
      } catch {
        return [];
      }
    },
```

`hooks/rules/refuse-hook-bypass.ts`:

```ts
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { nativePath } from "../commit";
import type { Decide } from "../context";
import { commandsOf } from "../shell-words";

type Finding = { form: string; why: string };

const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=/;
const guardedVariable = /^(?:HUSKY|GIT_CONFIG_(?:PARAMETERS|COUNT|GLOBAL|SYSTEM|KEY_\d+))$/i;
const hooksPath = /^core\.hookspath$/i;
const noVerify = /^--no-veri(?:fy?)?$/;
const wrappers = new Set(["rtk", "command", "exec", "sudo", "nice", "time", "nohup"]);
const messageOptions = new Set(["-m", "--message", "-F", "--file"]);
// Letters of a `git commit` short-option word: these take the rest of the word or the next word
// as their value, so an `n` after them is part of a value.
const valueLetters = new Set(["m", "F", "c", "C", "t", "U"]);
const attachedValueLetters = new Set(["S", "u"]);
const globalValueOptions = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
const configValueOptions = new Set(["-f", "--file", "--blob", "--type", "--default", "--comment"]);
const configWriteOptions = new Set(["--unset", "--unset-all", "--add", "--replace-all"]);
const writers = new Set([
  "rm",
  "mv",
  "cp",
  "tee",
  "chmod",
  "truncate",
  "ln",
  "set-content",
  "add-content",
  "out-file",
  "remove-item",
  "copy-item",
  "move-item",
  "new-item",
  "sc",
  "ac",
  "ri",
  "del",
  "erase",
  "rd",
  "rmdir",
]);

const skipping = "it skips the git hooks that check every commit and push made from this clone";

const variableFinding = (name: string): Finding => ({
  form: `setting ${name}`,
  why:
    name.toUpperCase() === "HUSKY"
      ? "Husky runs no hook when HUSKY is 0, and any value of it is refused"
      : "it injects git configuration, core.hooksPath included",
});

const hooksPathFinding = (form: string): Finding => ({
  form,
  why: "core.hooksPath decides which hooks git runs",
});

const normalized = (path: string): string => {
  const slashes = path.replaceAll("\\", "/").replace(/\/+$/, "");

  return process.platform === "win32" ? slashes.toLowerCase() : slashes;
};

type GitDirectories = () => string[];

const insideGitDirectory = ({
  path,
  from,
  gitDirectories,
}: {
  path: string;
  from: string;
  gitDirectories: GitDirectories;
}): boolean => {
  const target = normalized(resolve(from, nativePath(path)));

  return (
    target.split("/").includes(".git") ||
    gitDirectories()
      .map(normalized)
      .some((directory) => target === directory || target.startsWith(`${directory}/`))
  );
};

const userConfiguration = (): string[] => {
  const configuration = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");

  return [
    join(homedir(), ".gitconfig"),
    join(configuration, "git", "config"),
    join(configuration, "husky", "init.sh"),
  ].map(normalized);
};

// The words an assignment sets, wherever a shell or PowerShell reads one as such.
const assignedVariables = (words: string[]): string[] => {
  const [name = "", ...rest] = words;
  const lower = name.toLowerCase();
  const powerShell = /^\$env:([A-Za-z_]\w*)/i.exec(name);

  if (powerShell) return [powerShell[1] as string];
  if (lower === "export" || lower === "set") {
    return rest.flatMap((word) => assignment.exec(word)?.[1] ?? []);
  }
  if (lower === "setx") return rest.filter((word) => !word.startsWith("/")).slice(0, 1);
  if (["set-item", "new-item", "si", "ni"].includes(lower)) {
    return rest.flatMap((word) => /^env:([A-Za-z_]\w*)$/i.exec(word)?.[1] ?? []);
  }

  return [];
};

// Leading assignments, wrappers and `env` are set aside: what remains is the command itself.
const split = (words: string[]): { variables: string[]; command: string[] } => {
  const variables: string[] = [];
  let at = 0;

  while (at < words.length) {
    const word = words[at] as string;
    const name = assignment.exec(word)?.[1];

    if (name) variables.push(name);
    else if (word === "env") {
      at += 1;
      while ((words[at] ?? "").startsWith("-")) at += words[at] === "-u" ? 2 : 1;
      continue;
    } else if (!wrappers.has(word)) break;

    at += 1;
  }

  return { variables, command: words.slice(at) };
};

const isGit = (word: string): boolean => /(?:^|[\\/])git(?:\.exe)?$/i.test(word);

const configFindings = (words: string[]): Finding[] => {
  const options: string[] = [];
  const positional: string[] = [];

  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] as string;

    if (configValueOptions.has(word)) at += 1;
    else if (word.startsWith("-")) options.push(word);
    else positional.push(word);
  }

  const [first = "", ...others] = positional;
  const verb = ["set", "unset", "get", "list"].includes(first) ? first : "";
  const [key = "", ...values] = verb ? others : positional;
  const writes =
    verb === "set" ||
    verb === "unset" ||
    options.some((option) => configWriteOptions.has(option)) ||
    (verb === "" && values.length > 0);

  return writes && hooksPath.test(key) ? [hooksPathFinding(`git config … ${key}`)] : [];
};

const commitShortOptionFinding = (word: string): Finding | null => {
  for (const letter of word.slice(1)) {
    if (letter === "n") {
      return { form: `git commit ${word}`, why: `-n is --no-verify, so ${skipping}` };
    }
    if (valueLetters.has(letter) || attachedValueLetters.has(letter)) return null;
  }

  return null;
};

const gitFindings = (words: string[]): Finding[] => {
  const findings: Finding[] = [];
  let at = 0;

  while (at < words.length && (words[at] as string).startsWith("-")) {
    const option = words[at] as string;
    const [name = "", attached] = option.split(/=(.*)/s);
    const value =
      attached ??
      (globalValueOptions.has(name) || name === "--config-env" ? words[at + 1] : undefined);

    if (
      (name === "-c" || name === "--config-env") &&
      hooksPath.test((value ?? "").split("=")[0] ?? "")
    ) {
      findings.push(hooksPathFinding(`git ${name} ${value}`));
    }

    at += attached === undefined && value !== undefined ? 2 : 1;
  }

  const subcommand = words[at] ?? "";
  const rest = words.slice(at + 1);

  if (subcommand === "commit-tree" || subcommand === "update-ref") {
    findings.push({
      form: `git ${subcommand}`,
      why: "it makes or moves a commit without running any hook",
    });
  }

  if (subcommand === "config") findings.push(...configFindings(rest));

  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] as string;

    if (word === "--") break;
    if (messageOptions.has(word)) {
      index += 1;
      continue;
    }
    if (noVerify.test(word)) findings.push({ form: word, why: skipping });

    if (subcommand === "commit" && /^-[^-]/.test(word)) {
      const finding = commitShortOptionFinding(word);

      if (finding) findings.push(finding);
      if (valueLetters.has(word.at(-1) as string)) index += 1;
    }
  }

  return findings;
};

const writeFindings = ({
  words,
  from,
  gitDirectories,
}: {
  words: string[];
  from: string;
  gitDirectories: GitDirectories;
}): Finding[] => {
  const inside = (path: string) => insideGitDirectory({ path, from, gitDirectories });
  const targets = words.flatMap((word, at) =>
    (word === ">" || word === ">>") && words[at + 1] !== undefined ? [words[at + 1] as string] : [],
  );
  const name = (words[0] ?? "").toLowerCase();
  const inPlace = name === "sed" && words.some((word) => /^(?:-i|--in-place)/.test(word));
  const operands =
    writers.has(name) || inPlace ? words.slice(1).filter((word) => !word.startsWith("-")) : [];
  const written = [...targets, ...operands].find(inside);

  return written
    ? [
        {
          form: `writing ${written}`,
          why: "the git directory holds the hooks and the configuration that decides which run",
        },
      ]
    : [];
};

const shellFindings = ({
  text,
  from,
  gitDirectories,
}: {
  text: string;
  from: string;
  gitDirectories: GitDirectories;
}): Finding[] => {
  const findings = [
    ...text.matchAll(/SetEnvironmentVariable\(\s*["']([A-Za-z_]\w*)["']/gi),
  ].flatMap((match) =>
    guardedVariable.test(match[1] as string) ? [variableFinding(match[1] as string)] : [],
  );

  for (const words of commandsOf(text)) {
    const { variables, command } = split(words);

    for (const variable of [...variables, ...assignedVariables(command)]) {
      if (guardedVariable.test(variable)) findings.push(variableFinding(variable));
    }

    if (isGit(command[0] ?? "")) findings.push(...gitFindings(command.slice(1)));
    findings.push(...writeFindings({ words: command, from, gitDirectories }));
  }

  return findings;
};

export const decide: Decide = ({ input, context }) => {
  const from = input.cwd ?? context.repository();
  let known: string[] | undefined;
  // Asked of git only when a path could be inside it, and then once.
  const gitDirectories = () => {
    known ??= context.gitDirectories();
    return known;
  };
  const file = input.tool_input?.file_path;
  const command = input.tool_input?.command;
  let findings: Finding[] = [];

  if (typeof file === "string") {
    const target = normalized(resolve(from, nativePath(file)));

    if (
      userConfiguration().includes(target) ||
      insideGitDirectory({ path: file, from, gitDirectories })
    ) {
      findings = [
        {
          form: `writing ${file}`,
          why: "it holds the hooks, or the configuration that decides which git runs",
        },
      ];
    }
  } else if (typeof command === "string") {
    // PowerShell spells paths with backslashes, which the shell reading would take for escapes.
    const text = input.tool_name === "PowerShell" ? command.replaceAll("\\", "/") : command;

    findings = shellFindings({ text, from, gitDirectories });
  }

  const [found] = findings;

  if (!found) return null;

  return [
    `Refusing ${found.form}: ${found.why}.`,
    "Fix what the git hooks report instead; CI runs the same checks on every pull request.",
  ].join("\n");
};
```

In `hooks/run.ts`, import the rule beside the others and add it to `rules`:

```ts
import { decide as refuseHookBypass } from "./rules/refuse-hook-bypass";
```

```ts
  "refuse-hook-bypass": refuseHookBypass,
```

In `hooks/hooks.json`, append this entry to the `hooks` list of both `PreToolUse` matchers,
`Bash|PowerShell` and `Write|Edit`:

```json
          {
            "type": "command",
            "command": "bun \"${CLAUDE_PLUGIN_ROOT}/hooks/run.ts\" refuse-hook-bypass"
          }
```

In `README.md`, the opening list's **Eight hook rules** becomes **Nine hook rules**, and its
examples gain "skipping the git hooks". In *What checks what*, the first bullet gains: "They also
refuse every recognised way of skipping the git hooks — `--no-verify`, `git commit -n`, setting
`HUSKY`, writing `core.hooksPath`, the plumbing that commits without a hook, writes into the git
directory — whether or not the hooks are active; a form they miss is a gap CI closes."

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks tests/plugin.test.ts
bun run verify
```

Expected: PASS, the ten tests of the rule among them. Reading the heredoc bodies back in fails
*lets through what only names them*, and so does treating the value of `-m` as an option.

- [ ] **Commit**

```bash
git add hooks/rules/refuse-hook-bypass.ts hooks/rules/refuse-hook-bypass.test.ts hooks/commit.ts hooks/context.ts hooks/shell.ts hooks/shell.test.ts hooks/run.ts hooks/hooks.json tests/plugin.test.ts hooks/rules/require-a-home.test.ts README.md
git commit -m "Refuse every recognised way of skipping the git hooks"
```
