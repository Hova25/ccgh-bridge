---
title: Refuse ways of skipping the git hooks
order: 7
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
Claude's own commits run `check` whatever the git hooks do (task 5); this rule keeps Claude from
skipping the hooks that guard people's commits and pushes, Claude's pushes included. It refuses:

- `--no-verify`, and the prefixes git accepts for it, as an option of any git command but the
  searches (`grep`, `log`, `show`, `shortlog`, `rev-list`, `reflog`, `blame`), whose patterns may
  be anything;
- `-n` in a short-option word of `git commit`;
- an assignment to `HUSKY` in any form a shell or PowerShell reads as one: a prefix, `export`,
  `declare`, `typeset` and the other declarers, `set`, `setx`, `$env:` and `${env:}` when
  assigned, `Set-Item` or `New-Item` on `env:` or `Env:\`, `SetEnvironmentVariable`;
- an assignment to the variables that inject git configuration;
- a git command that writes `core.hooksPath`, an `include.path` or `includeIf.….path`, an alias
  whose value skips the hooks, names a command that runs them (`commit`, `push`, `merge`, `am`,
  `rebase`, `cherry-pick`, `revert`) or starts with `!`, or one whose value it cannot read
  (`--config-env`); and `git config` removing or renaming the `core` or `include` section;
- `GIT_DIR`, `GIT_WORK_TREE`, `HOME`, `XDG_CONFIG_HOME` or `PATH` set for a `git commit`, `push`
  or `merge`, and `--git-dir` or `--work-tree` given to one: with the relative `core.hooksPath`
  Husky writes, git then looks for the hooks elsewhere and runs none, and the others move
  Husky's `init.sh` or the programs the hooks run;
- `git commit-tree`, and `git update-ref` unless it deletes (`-d`), which commit without a hook;
- a shell write into a git directory, the directory git runs hooks from (`.husky/_` here), the
  programs the hooks run (`node_modules/.bin`, `node_modules/@biomejs`), the session's
  environment file (`$CLAUDE_ENV_FILE`, `~/.claude/session-env`), or the user's git or Husky
  configuration: a redirection, every operand of a writer (`rm`, `tee`, `chmod`, `sed -i`,
  `Set-Content` and the rest), the last operand of a copier (`cp`, `ln`, `Copy-Item`);
- a Write or Edit to the same places.

It reads commands as shell words, through task 1's reader, behind keywords, groups and the
commands that run another (`env`, `timeout`, `xargs`, `sudo`…), in every text `textsRunBy` finds
the shell runs: substitutions, `sh -c` strings, `eval` and `iex`, `pwsh -Command`, `cmd /c`,
`env -S`, `git rebase --exec`, `find -exec`, heredocs fed to a shell. A PowerShell command has its
here-strings set aside and its backslashes read as slashes. So
`git commit -m "Refuse --no-verify and HUSKY=0"`, a heredoc commit message, a here-string message
with apostrophes, a message that quotes `$(git commit -n)` in single quotes,
`rg hooksPath src/`, `git log -S core.hooksPath`, `git config --get core.hooksPath`,
`git config alias.st status`, `export PATH="$HOME/.bun/bin:$PATH"`, `git push -n`,
`git update-ref -d …` and `git log -n 5` all pass. Each refusal names the form it saw and says
why. The table in the spec is the list: a form it misses is a gap, closed by CI. A script file,
a variable or splat that becomes `--no-verify`, or a program editing `.git/config` itself, is not
text a hook can read.

**Files**

- Create: `hooks/rules/refuse-hook-bypass.ts`
- Modify: `hooks/commit.ts` (exports `nativePath`), `hooks/context.ts`, `hooks/shell.ts`,
  `hooks/run.ts`, `hooks/hooks.json`, `CLAUDE.md`, `README.md`
- Test: `hooks/rules/refuse-hook-bypass.test.ts` (new), `hooks/shell.test.ts`,
  `tests/plugin.test.ts`, `hooks/rules/require-a-home.test.ts`

**Interfaces**

- Consumes: `commandsOf`, `commandOf`, `gitOf`, `textsRunBy` and `withoutHereStrings` from
  `hooks/shell-words.ts`, task 1; `Context` with the `check` of task 5; `HUSKY` and the hooks of
  task 4.
- Produces:
  - `gitDirectories: () => string[]` in `Context` (`hooks/context.ts`): the git directory, the
    one a worktree shares with its clone, and the directory git runs hooks from, absolute, empty
    outside a repository; wired in `hooks/shell.ts`.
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
  gitDirectories: () => [
    worktreeGit,
    resolve("/work/clone/.git"),
    resolve("/work/store/repo"),
    resolve("/work/clone/.husky/_"),
  ],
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

  it("refuses a skip behind a shell keyword, a group, or a command that runs another", () => {
    for (const command of [
      "{ git commit -n -m x; }",
      "if git commit -n -m x; then echo done; fi",
      "! git commit --no-verify -m x",
      "while true; do git push --no-verify; done",
      "timeout 60 git push --no-verify",
      "timeout -k 5 60 git push --no-verify",
      "xargs -n 1 git commit -n",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }
  });

  it("refuses a skip inside text the shell runs: substitutions, -c strings, eval, a heredoc fed to a shell", () => {
    for (const command of [
      "x=$(git commit --no-verify -m y)",
      'echo "$(git commit -n -m x)"',
      "echo `git push --no-verify`",
      'sh -c "cd . && git commit --no-verify -m x"',
      "bash -lc 'true; git commit -n -m x'",
      "eval git push --no-verify",
      ["bash <<'EOF'", "git push --no-verify", "EOF"].join("\n"),
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }

    for (const command of [
      "pwsh -Command 'git push --no-verify'",
      "powershell -c 'git commit -n -m x'",
      "cmd /c git push --no-verify",
    ]) {
      expect(verdict(powerShell(command)), command).toContain("Refusing");
    }
  });

  it("refuses the other ways of setting HUSKY, and configuration that brings a skip in", () => {
    for (const command of ["declare -x HUSKY=0", "typeset -x HUSKY=0"]) {
      expect(verdict(bash(command)), command).toContain("setting HUSKY");
    }

    for (const command of [
      "Set-Item -Path Env:\\HUSKY -Value 0",
      "New-Item Env:\\HUSKY -Value 0",
      // A braced variable written as PowerShell reads it, not a template placeholder.
      ["$", '{env:HUSKY} = "0"'].join(""),
    ]) {
      expect(verdict(powerShell(command)), command).toContain("setting HUSKY");
    }

    for (const command of [
      "git -c alias.ci='commit --no-verify' ci -m x",
      "git -c alias.ci='commit -n' ci -m x",
      "git -c include.path=/tmp/x commit -m x",
      "git config alias.ci 'commit --no-verify'",
      "git config --global include.path /tmp/x",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }
  });

  it("refuses a shell write to the user's git or Husky configuration, or to the hooks git runs", () => {
    const configuration = (process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config")).replaceAll(
      "\\",
      "/",
    );

    for (const command of [
      "echo x >> ~/.gitconfig",
      `echo 'export HUSKY=0' >> ${configuration}/husky/init.sh`,
      `echo x >> ${configuration}/git/config`,
      "echo 'exit 0' > .husky/_/h",
      "rm .husky/_/pre-commit",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing writing");
    }

    expect(verdict(write(join(repository, ".husky", "_", "h")))).toContain("Refusing writing");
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

  it("refuses a skip in what env -S, git rebase --exec, find -exec or a wrapper runs", () => {
    for (const command of [
      "bash -c -- 'git commit --no-verify -m m'",
      "env -S 'git commit --no-verify -m m'",
      "git rebase -x 'git commit --amend --no-edit --no-verify' HEAD~1",
      "find . -maxdepth 0 -exec git commit -n -m m \\;",
      "stdbuf -o0 git push --no-verify",
      "setsid git push --no-verify",
      "winpty git push --no-verify",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }

    for (const command of [
      "iex 'git commit --no-verify -m m'",
      "Invoke-Expression 'git push --no-verify'",
    ]) {
      expect(verdict(powerShell(command)), command).toContain("Refusing");
    }
  });

  // Claude Code runs what this file exports before every later Bash command of the session.
  it("refuses a write to the session's environment file", () => {
    for (const command of [
      "echo 'export HUSKY=0' >> \"$CLAUDE_ENV_FILE\"",
      "echo 'export HUSKY=0' >> $CLAUDE_ENV_FILE",
      "echo x >> ~/.claude/session-env/abc/hook-0.sh",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing writing");
    }

    expect(verdict(write(join(homedir(), ".claude", "session-env", "abc", "x.sh")))).toContain(
      "Refusing writing",
    );
  });

  it("refuses removing or renaming the section that holds core.hooksPath", () => {
    for (const command of [
      "git config --remove-section core",
      "git config --rename-section core x",
      "git config remove-section core",
      "git config rename-section core x",
      "git config --global --remove-section include",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }
  });

  it("refuses an alias of a command that runs hooks, which -n or --no-verify then follows", () => {
    for (const command of [
      "git config alias.ci commit",
      "git config alias.p 'push origin'",
      "git config --global alias.x '!git commit'",
      "git -c alias.ci=commit ci -n -m m",
      "git config alias.m merge",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }
  });

  // With a relative core.hooksPath, which Husky writes, another work tree or git directory makes
  // git look for the hooks elsewhere and run none; HOME and XDG_CONFIG_HOME move Husky's init.sh,
  // PATH the programs the hooks run.
  it("refuses moving what a commit or push finds its hooks through, for that command", () => {
    for (const command of [
      "GIT_DIR=../.git git commit -m m",
      "GIT_WORK_TREE=/tmp/empty git commit -m m",
      "HOME=/tmp/x git push",
      "XDG_CONFIG_HOME=/tmp/x git commit -m m",
      "PATH=/tmp/fake:$PATH git push",
      "git --git-dir=../.git commit -m m",
      "git --work-tree /tmp/empty commit -m m",
      "env HOME=/tmp/x git merge main",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing");
    }
  });

  it("refuses a write to the programs the git hooks run from node_modules", () => {
    for (const command of [
      "printf '#!/bin/sh\\nexit 0\\n' > node_modules/.bin/bun",
      "cp fake node_modules/.bin/biome",
      "echo x > node_modules/@biomejs/biome/bin/biome",
    ]) {
      expect(verdict(bash(command)), command).toContain("Refusing writing");
    }

    expect(verdict(write(join(repository, "node_modules", ".bin", "bun")))).toContain(
      "Refusing writing",
    );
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
      "git update-ref -d refs/remotes/origin/old",
      "cp -r .git/hooks /tmp/backup",
      "git grep -n -e --no-verify",
      "git log -S --no-verify",
      "git commit -m '$HUSKY is read, not set'",
      "git commit -m 'Explain `git commit --no-verify`'",
      'git commit -m "Explain \\`git commit --no-verify\\`"',
      "git commit -m 'Explain $(git commit --no-verify)'",
      'export PATH="$HOME/.bun/bin:$PATH"',
      "PATH=/tmp/bin git status",
      "HOME=/tmp/x git log",
      "git --git-dir=.git log",
      "git config alias.st status",
      "git config --get alias.ci",
      "git config --get-regexp alias",
      "ls node_modules/.bin",
      "cat node_modules/.bin/biome",
      "cp node_modules/.bin/biome /tmp/biome",
    ]) {
      expect(verdict(bash(command)), command).toBeNull();
    }

    expect(verdict(write(join(repository, ".gitignore")))).toBeNull();
    expect(verdict(write(join(repository, "src", "git.ts")))).toBeNull();
    expect(verdict(write(join(repository, ".husky", "pre-commit")))).toBeNull();

    for (const command of [
      ["git commit -m @'", "The rule doesn't refuse a message about --no-verify", "'@"].join("\n"),
      ["git commit -m @'", "Don't write to .git/config; rm .git/hooks/pre-commit", "'@"].join("\n"),
      ['git commit -m @"', "It isn't HUSKY=0 that runs", '"@'].join("\n"),
      "$env:HUSKY",
      "git commit -m 'it''s about --no-verify'",
    ]) {
      expect(verdict(powerShell(command)), command).toBeNull();
    }
  });

  it("names the form it saw and says why", () => {
    const refusal = verdict(bash("git push --no-verify")) ?? "";

    expect(refusal).toContain("Refusing --no-verify: it skips the git hooks");
    expect(refusal).toContain("CI runs the same checks");
  });
});
```

Some entries are there on purpose. The heredoc outside quotes (`cat > message.txt <<'EOF'`) and
`git tag -a v1 -m --no-verify` keep the suite failing when the heredoc bodies are kept or when
the values of `-m` are read as options, since a quoted message is one word and `git commit`
skips its `-m` value through its short-option letters anyway. The here-strings with apostrophes
fail when PowerShell's here-strings are read as quotes. `cp -r .git/hooks /tmp/backup` and
`cp node_modules/.bin/biome /tmp/biome` fail when a copier's sources are treated as written. The
messages that quote a backquoted or `$(…)` command fail when single quotes or a backslash stop
keeping a `$` or backquote literal. `PATH=/tmp/bin git status`, `HOME=/tmp/x git log` and
`git --git-dir=.git log` hold the hook finders to the commands that run hooks, and
`export PATH="$HOME/.bun/bin:$PATH"`, which this repository's own instructions ask for, to a
prefix of one.

In `hooks/shell.test.ts`, add `import { execFileSync } from "node:child_process";` after the
`bun:test` import, import `basename` beside `join` from `node:path`, and add at the end:

```ts
describe("the shell's git directories", () => {
  it("names a worktree's git directory, the one it shares with its clone, and its hooks", async () => {
    const clone = await mkdtemp(join(tmpdir(), "ccgh-shell-directories-"));
    const worktree = `${clone}-side`;
    const git = (...args: string[]) => execFileSync("git", args, { cwd: clone, stdio: "pipe" });

    git("init", "-q", "-b", "main");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "a");
    git("worktree", "add", "-q", "-b", "side", worktree);

    expect(shell({ directory: worktree }).gitDirectories()).toEqual([
      join(clone, ".git", "worktrees", basename(worktree)),
      join(clone, ".git"),
      join(clone, ".git", "hooks"),
    ]);
  });

  it("names the hooks directory core.hooksPath moves, relative to the worktree", async () => {
    const repository = await mkdtemp(join(tmpdir(), "ccgh-shell-hooks-path-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: repository, stdio: "pipe" });

    git("init", "-q");
    git("config", "core.hooksPath", ".husky/_");

    expect(shell({ directory: repository }).gitDirectories().at(-1)).toBe(
      join(repository, ".husky", "_"),
    );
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

In `hooks/rules/require-a-home.test.ts`, the `Context` literal gains, after `check: () => "",`:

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

In `hooks/context.ts`, after `check`:

```ts
  // The git directory, the one a worktree shares with its clone, and the directory git runs hooks
  // from, absolute; none outside a repository.
  gitDirectories: () => string[];
```

In `hooks/shell.ts`, import `resolve` from `node:path`, and after `check`:

```ts
    gitDirectories: () => {
      try {
        return git("rev-parse", "--git-dir", "--git-common-dir", "--git-path", "hooks")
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
import { commandOf, commandsOf, gitOf, textsRunBy, withoutHereStrings } from "../shell-words";

type Finding = { form: string; why: string };
type GitDirectories = () => string[];
type Scope = { from: string; gitDirectories: GitDirectories };

const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=/;
const guardedVariable = /^(?:HUSKY|GIT_CONFIG_(?:PARAMETERS|COUNT|GLOBAL|SYSTEM|KEY_\d+))$/i;
const hooksPath = /^core\.hookspath$/i;
const includedConfiguration = /^include(?:if\..+)?\.path$/i;
const noVerify = /^--no-veri(?:fy?)?$/;
const skippingAlias = /--no-veri|\bcommit\b.*\s-[a-zA-Z]*n\b/;
// An alias of these takes -n or --no-verify where no rule reads it as the command it stands for;
// one that starts with `!` runs a shell.
const hookRunningAlias = /^\s*(?:!|(?:commit|push|merge|am|rebase|cherry-pick|revert)\b)/i;
// The sections that hold core.hooksPath, or bring configuration in.
const guardedSection = /^(?:core|include|includeif\..+)$/i;
const hookRunning = new Set(["commit", "push", "merge"]);
// With the relative core.hooksPath Husky writes, another work tree or git directory makes git look
// for the hooks elsewhere and run none; HOME and XDG_CONFIG_HOME move Husky's init.sh, and PATH
// the programs the hooks run.
const hookFinders = new Set(["GIT_DIR", "GIT_WORK_TREE", "HOME", "XDG_CONFIG_HOME", "PATH"]);
const hookFinderOptions = new Set(["--git-dir", "--work-tree"]);
const hookPrograms = /(?:^|\/)node_modules\/(?:\.bin|@biomejs)(?:\/|$)/;
const messageOptions = new Set(["-m", "--message", "-F", "--file"]);
// Letters of a `git commit` short-option word: these take the rest of the word or the next word
// as their value, so an `n` after them is part of a value.
const valueLetters = new Set(["m", "F", "c", "C", "t", "U"]);
const attachedValueLetters = new Set(["S", "u"]);
// They run no hook, and their patterns may be anything, `--no-verify` included.
const searches = new Set(["grep", "log", "show", "shortlog", "rev-list", "reflog", "blame"]);
const configValueOptions = new Set(["-f", "--file", "--blob", "--type", "--default", "--comment"]);
const configWriteOptions = new Set(["--unset", "--unset-all", "--add", "--replace-all"]);
const declarers = new Set(["export", "set", "declare", "typeset", "local", "readonly"]);
const writers = new Set([
  "rm",
  "mv",
  "tee",
  "chmod",
  "truncate",
  "set-content",
  "add-content",
  "out-file",
  "remove-item",
  "move-item",
  "new-item",
  "sc",
  "ac",
  "ri",
  "mi",
  "del",
  "erase",
  "rd",
  "rmdir",
]);
// Only their last operand is written; the others are read.
const copiers = new Set(["cp", "ln", "copy-item", "cpi", "copy"]);

const skipping = "it skips the git hooks that check every commit and push made from this clone";

const variableFinding = (name: string): Finding => ({
  form: `setting ${name}`,
  why:
    name.toUpperCase() === "HUSKY"
      ? "Husky runs no hook when HUSKY is 0, and any value of it is refused"
      : "it injects git configuration, core.hooksPath included",
});

const keyFindings = ({
  key,
  value,
  form,
}: {
  key: string;
  value: string | null;
  form: string;
}): Finding[] => {
  if (hooksPath.test(key)) return [{ form, why: "core.hooksPath decides which hooks git runs" }];
  if (includedConfiguration.test(key)) {
    return [{ form, why: "it loads configuration that may set core.hooksPath" }];
  }
  // A value git reads from a variable cannot be read here.
  if (
    /^alias\./i.test(key) &&
    (value === null || skippingAlias.test(value) || hookRunningAlias.test(value))
  ) {
    return [{ form, why: "an alias that skips the git hooks skips them under another name" }];
  }

  return [];
};

const normalized = (path: string): string => {
  const slashes = path.replaceAll("\\", "/").replace(/\/+$/, "");

  return process.platform === "win32" ? slashes.toLowerCase() : slashes;
};

const userConfiguration = (): string[] => {
  const configuration = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");

  return [
    join(homedir(), ".gitconfig"),
    join(configuration, "git", "config"),
    join(configuration, "husky", "init.sh"),
  ].map(normalized);
};

// Claude Code runs what these files export before every later Bash command of the session.
const sessionEnvironment = (): string[] =>
  [join(homedir(), ".claude", "session-env"), process.env.CLAUDE_ENV_FILE ?? ""]
    .filter(Boolean)
    .map(normalized);

const guardedPath = ({ path, scope }: { path: string; scope: Scope }): boolean => {
  const target = normalized(resolve(scope.from, nativePath(path)));

  return (
    /\$\{?CLAUDE_ENV_FILE\b/.test(path) ||
    sessionEnvironment().some(
      (guarded) => target === guarded || target.startsWith(`${guarded}/`),
    ) ||
    userConfiguration().includes(target) ||
    target.split("/").includes(".git") ||
    hookPrograms.test(target) ||
    scope
      .gitDirectories()
      .map(normalized)
      .some((directory) => target === directory || target.startsWith(`${directory}/`))
  );
};

// The variables an assignment sets, wherever a shell or PowerShell reads one as such.
const assignedVariables = (words: string[]): string[] => {
  const [name = "", ...rest] = words;
  const lower = name.toLowerCase();
  const powerShell = /^\$\{?env:([A-Za-z_]\w*)\}?(.*)$/i.exec(name);

  if (powerShell) {
    const assigns = (powerShell[2] ?? "").includes("=") || /^\+?=/.test(rest[0] ?? "");

    return assigns ? [powerShell[1] as string] : [];
  }
  if (declarers.has(lower)) return rest.flatMap((word) => assignment.exec(word)?.[1] ?? []);
  if (lower === "setx") return rest.filter((word) => !word.startsWith("/")).slice(0, 1);
  if (["set-item", "new-item", "si", "ni"].includes(lower)) {
    return rest.flatMap((word) => /^env:\/?([A-Za-z_]\w*)$/i.exec(word)?.[1] ?? []);
  }

  return [];
};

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
  const verb = ["set", "unset", "get", "list", "remove-section", "rename-section"].includes(first)
    ? first
    : "";
  const [key = "", ...values] = verb ? others : positional;
  const changesSection =
    verb.endsWith("-section") ||
    options.some((option) => option === "--remove-section" || option === "--rename-section");

  if (changesSection) {
    return guardedSection.test(key)
      ? [
          {
            form: `git config … ${key}`,
            why: "removing or renaming the section drops core.hooksPath, and git runs no hook",
          },
        ]
      : [];
  }

  const writes =
    verb === "set" ||
    verb === "unset" ||
    options.some((option) => configWriteOptions.has(option)) ||
    (verb === "" && values.length > 0);

  return writes ? keyFindings({ key, value: values.join(" "), form: `git config … ${key}` }) : [];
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

const gitFindings = (git: NonNullable<ReturnType<typeof gitOf>>): Finding[] => {
  const { options, subcommand, rest } = git;
  const findings = options.flatMap(({ name, value }) => {
    if (hookFinderOptions.has(name) && hookRunning.has(subcommand)) {
      return [{ form: `git ${name} ${value} ${subcommand}`, why: skipping }];
    }
    if (name !== "-c" && name !== "--config-env") return [];

    const [key = "", assigned = ""] = value.split(/=(.*)/s);

    return keyFindings({
      key,
      value: name === "-c" ? assigned : null,
      form: `git ${name} ${value}`,
    });
  });

  if (subcommand === "commit-tree" || (subcommand === "update-ref" && !rest.includes("-d"))) {
    findings.push({
      form: `git ${subcommand}`,
      why: "it makes or moves a commit without running any hook",
    });
  }

  if (subcommand === "config") findings.push(...configFindings(rest));
  if (searches.has(subcommand)) return findings;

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

const writeFindings = ({ words, scope }: { words: string[]; scope: Scope }): Finding[] => {
  const targets = words.flatMap((word, at) =>
    (word === ">" || word === ">>") && words[at + 1] !== undefined ? [words[at + 1] as string] : [],
  );
  const name = (words[0] ?? "").toLowerCase();
  const operands = words.slice(1).filter((word) => !word.startsWith("-"));
  const inPlace = name === "sed" && words.some((word) => /^(?:-i|--in-place)/.test(word));
  const written =
    writers.has(name) || inPlace ? operands : copiers.has(name) ? operands.slice(-1) : [];
  const found = [...targets, ...written].find((path) => guardedPath({ path, scope }));

  return found
    ? [
        {
          form: `writing ${found}`,
          why: "it holds the hooks, or the configuration that decides which git runs",
        },
      ]
    : [];
};

const shellFindings = ({ text, scope }: { text: string; scope: Scope }): Finding[] => {
  const findings = [
    ...text.matchAll(/SetEnvironmentVariable\(\s*["']([A-Za-z_]\w*)["']/gi),
  ].flatMap((match) =>
    guardedVariable.test(match[1] as string) ? [variableFinding(match[1] as string)] : [],
  );

  for (const words of commandsOf(text)) {
    const { variables, command } = commandOf(words);
    const git = gitOf(command);

    for (const variable of [...variables, ...assignedVariables(command)]) {
      if (guardedVariable.test(variable)) findings.push(variableFinding(variable));
    }

    if (git && hookRunning.has(git.subcommand)) {
      const moved = variables.find((variable) => hookFinders.has(variable.toUpperCase()));

      if (moved)
        findings.push({ form: `setting ${moved} for git ${git.subcommand}`, why: skipping });
    }

    if (git) findings.push(...gitFindings(git));
    findings.push(...writeFindings({ words: command, scope }));
  }

  return findings;
};

export const decide: Decide = ({ input, context }) => {
  let known: string[] | undefined;
  const scope: Scope = {
    from: input.cwd ?? context.repository(),
    // Asked of git only when a path could be inside it, and then once.
    gitDirectories: () => {
      known ??= context.gitDirectories();
      return known;
    },
  };
  const file = input.tool_input?.file_path;
  const command = input.tool_input?.command;
  let findings: Finding[] = [];

  if (typeof file === "string") {
    if (guardedPath({ path: file, scope })) {
      findings = [
        {
          form: `writing ${file}`,
          why: "it holds the hooks, or the configuration that decides which git runs",
        },
      ];
    }
  } else if (typeof command === "string") {
    // PowerShell spells paths with backslashes, which the shell reading would take for escapes.
    const text =
      input.tool_name === "PowerShell"
        ? withoutHereStrings(command).replaceAll("\\", "/")
        : command;

    findings = textsRunBy(text).flatMap((run) => shellFindings({ text: run, scope }));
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

In `CLAUDE.md`, section *Checks*, the bullet task 5 wrote on the Claude commit hook becomes:

```markdown
- The Claude commit hook runs `check` from `ccgh.json` before each of Claude's commits, whatever
  git hooks the clone has, and other Claude hooks refuse every recognised way of skipping them.
```

In `README.md`, the opening list's entry becomes:

```markdown
- **Nine hook rules** that refuse what the workflow forbids: committing on `main`, writing a
  generated field by hand, landing code that belongs to no iteration, skipping the git hooks.
```

and the first bullet of *What checks what*:

```markdown
- **The Claude hooks** run inside Claude Code, before each tool call. They refuse what the
  workflow forbids, and before each of Claude's commits they run the commands of `check` in
  `ccgh.json`, whatever git hooks the clone has: Claude can make git skip its hooks in more ways
  than a hook can read, so `check` never counts on them. They also refuse every recognised way
  of skipping the git hooks, so that Claude does not skip the ones that guard people's commits
  and pushes: `--no-verify`, `git commit -n`, setting `HUSKY`, writing `core.hooksPath`,
  removing its section, or an alias of a command that runs hooks, the plumbing that commits
  without a hook, another git directory or work tree for a commit or a push, writes into the git
  directory, the hooks directory, the programs the hooks run from `node_modules` or the
  session's environment file. They do so wherever the shell runs it, in a substitution or a
  string handed to a shell included.
```

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks tests/plugin.test.ts
bun run verify
```

Expected: PASS, the twenty tests of the rule among them. Each of these mutations fails a test:

- reading the heredoc bodies back in, or the values of `-m` as options: *lets through what only
  names them*;
- `textsRunBy` reading no deeper than the text itself: *refuses a skip inside text the shell
  runs*;
- dropping `commandOf`, so keywords and wrappers hide the command: *refuses a skip behind a shell
  keyword*;
- leaving here-strings in: *lets through what only names them*;
- dropping `--git-path hooks` from `hooks/shell.ts`: the first two tests of *the shell's git
  directories*;
- treating every operand of a copier as written: *lets through what only names them*;
- dropping the `-d` exemption of `update-ref`: *lets through what only names them*;
- dropping the section guard: *refuses removing or renaming the section that holds
  core.hooksPath*;
- dropping `hookRunningAlias` from the alias test: *refuses an alias of a command that runs
  hooks*;
- dropping the hook-finder variables, or the hook-finder options: *refuses moving what a commit
  or push finds its hooks through*;
- dropping `hookPrograms` from `guardedPath`: *refuses a write to the programs the git hooks run
  from node_modules*;
- dropping the `$CLAUDE_ENV_FILE` pattern: *refuses a write to the session's environment file*;
- dropping `iex` from task 1's evaluators, or `env -S` or `find -exec`: *refuses a skip in what
  env -S, git rebase --exec, find -exec or a wrapper runs*.

- [ ] **Commit**

```bash
git add hooks/rules/refuse-hook-bypass.ts hooks/rules/refuse-hook-bypass.test.ts hooks/commit.ts hooks/context.ts hooks/shell.ts hooks/shell.test.ts hooks/run.ts hooks/hooks.json tests/plugin.test.ts hooks/rules/require-a-home.test.ts CLAUDE.md README.md
git commit -m "Refuse every recognised way of skipping the git hooks"
```
