---
title: Guard commits made outside Claude
status: draft
depends_on: []
impacts: []
---

# Guard commits made outside Claude

## Problem

Everything that checks a commit in this repository today is a Claude Code hook. A commit made
from a terminal or an IDE runs nothing, and CI binds nobody, because `main` requires no check.
The brainstorm records what was measured on 2026-12-20:

- `main` has no branch protection and no ruleset: `branches/main` answers `protected: false`,
  `rules/branches/main` and `rulesets` answer `[]`.
- `check-staged-files` appends the staged file names to every command of `check`. With
  `"check": ["bun run verify"]`, Bun appends them to the script's last command, so `bun test` runs
  only the staged test files, and `CLAUDE.md`'s "the commit hook runs the same command" is false.
- `biome check --staged` (Biome 2.5.14) checks the working-tree copy of each staged file, not the
  staged content.
- `cd $dir && git commit` makes every Bash hook fail with `ENOENT … uv_spawn 'git'`, because the
  commit's directory is resolved from the literal text `$dir`.

## Goals

1. Anyone who runs `bun install` in a clone of this repository gets two git hooks, through
   Husky 9.1.7: before a commit, Biome on the staged files; before a push, `bun run verify`.
   They work wherever git does: Windows (Git for Windows), macOS and Linux.
2. A commit by Claude runs each check once: when a git pre-commit hook is active, the Claude hook
   leaves the commit to it; otherwise it runs `check` as before. When it cannot tell, it runs
   `check`.
3. The Claude hooks refuse every recognised way of skipping the git hooks, whether or not they are
   active: `--no-verify` on any git command, `-n` on `git commit`, setting `HUSKY`, changing
   `core.hooksPath` or the git configuration it is read from, the plumbing that commits without
   hooks, and writes into the git directory; without refusing a commit message or a search that
   merely names them.
4. The commands of `check` run as written, in the repository's root, with no file names appended.
5. `CLAUDE.md` and the README say exactly what checks what: the Claude hooks, the git hooks, CI.
6. `ccgh doctor` reports, without installing or changing anything, whether git hooks run on commit
   and push, and whether the base branch requires the `validate` check, with the exact ruleset to
   create and its side effect on the bridge's commits.
7. Each case is pinned by a test written first: with Husky, without, unknown, each bypass, the
   unappended `check`, the Biome options, and the two doctor findings.

## Non-goals

- **Changing a setting on GitHub.** The ruleset is created by the repository's admins; this
  iteration documents it and reports its absence.
- **Installing git hooks in repositories that use ccgh**, or offering to in `ccgh init`. Adding a
  dev dependency and a `prepare` script there is their decision.
- **lint-staged**, and any second dependency. Decided in the brainstorm.
- **The bridge's token** (item 8 of decision 002), which is what makes a required check wait on
  the bridge's commits.
- **`protect-main-branch` failing in a repository with no commit yet.** Recorded in the
  brainstorm; left to a fix.
- **Recognising every possible bypass.** An alias, a script file or a program that edits
  `.git/config` itself is not text a hook can read. CI is the gate that binds everyone.

## Contract

### Dependency and installation

- `package.json`: `husky` `^9.1.7` in `devDependencies`, locked by `bun.lock`;
  `"prepare": "husky"` in `scripts`. Bun runs the root package's `prepare` on `bun install`.
- `.husky/pre-commit`, one command: `bunx biome check --staged --no-errors-on-unmatched`. No
  `--write`: a commit is refused, never rewritten.
- `.husky/pre-push`, one command: `bun run verify`.
- Every `bun install` that is not a developer's carries `HUSKY: "0"` in its environment: the
  install step of `action.yml`, and the install steps `ccgh init` writes into workflows
  (`src/commands/init.ts`), regenerated into `.github/workflows/` with
  `bun bin/ccgh init --from ./`.

### Is a git hook active

`src/git-hooks.ts` exports, for the Claude hooks and `ccgh doctor`:

```ts
export type HookState = "active" | "absent" | "unknown";
export const gitHookState: (input: {
  directory: string;
  name: "pre-commit" | "pre-push";
  environment?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
}) => HookState;
```

- The path is the one git uses: `git rev-parse --git-path hooks/<name>` in `directory`, which
  follows `core.hooksPath` (any case) and worktrees; its answer is relative to `directory` or
  absolute, and is resolved against `directory`.
- `absent` when git would not run anything there. On Windows, Git for Windows runs the file if it
  exists, with or without a shebang or an execute bit (a file it cannot start makes the commit
  fail, which is not a skip), and also runs `<name>.exe`. On other platforms a file without an
  execute bit for the user is skipped.
- Husky's wrapper is recognised by its content (it sources the `h` script beside it), not by the
  directory it sits in, since `husky <dir>` installs elsewhere. Husky 9.1.7's `h` sources
  `${XDG_CONFIG_HOME:-$HOME/.config}/husky/init.sh`, exits 0 when `HUSKY` is `0`, then runs
  `.husky/<name>` with `sh -e`, and exits 0 when that file is missing. So, for the wrapper:
  - `absent` when `.husky/<name>` is missing, or holds no command (only blank lines and comments);
  - `absent` when `environment.HUSKY` is `"0"`;
  - `unknown` when `init.sh` mentions `HUSKY`, or when one of the user's shell start-up files
    mentions it: `~/.bashrc`, `~/.bash_profile`, `~/.profile`, `~/.zshrc`, the file
    `CLAUDE_ENV_FILE` names, and the PowerShell profiles under `Documents/PowerShell` and
    `Documents/WindowsPowerShell`. The shell that runs `git commit` may set it there, and the
    Claude hook's own environment would not show it.
- `unknown` when git fails, when `directory` does not exist, or when a file cannot be read.

### `check-staged-files`

- `Context.check` takes no argument and runs each command of `check` as written, split on spaces
  as today, in the repository's root; nothing is appended.
- When a commit stages a checkable file and `check` is configured: if `gitHookState` for
  `pre-commit` is `active`, the rule allows the commit and leaves it to the git hook; if `absent`
  or `unknown`, it runs `check` as before and refuses on failure. Which git hook counts is the
  open question below.
- A new `Context.gitHook: (name) => HookState` keeps the rule a decision; `hooks/shell.ts` wires it
  to `gitHookState`.

### `refuse-hook-bypass`, a new rule

Registered in `hooks/run.ts` and `hooks/hooks.json`, for `Bash|PowerShell` and for `Write|Edit`.

It reads a command as shell words, not as raw text: a quoted string is one word, a heredoc's body
is no word at all, and the value of `-m`, `--message` or `-F` is a value, never an option. Only
the words of a `git` invocation are read as git options, and only a word in an assignment
position (before the command, or after `export`, `env`, `set`, `setx`) as an assignment. So
`git commit -m "Refuse --no-verify and HUSKY=0"`, `rg hooksPath src/` and
`git log -S core.hooksPath` pass.

It refuses, with a message that names the form it saw and says why:

| Form | Example |
| --- | --- |
| `--no-verify`, or a prefix git accepts (`--no-veri`, `--no-verif`), as an option of any git command | `git push --no-verify`, `git merge --no-veri` |
| `n` in a short-option word of `git commit`, read up to the first letter that takes a value (`m`, `F`, `c`, `C`, `t`, `U`) or keeps the rest of the word as its value (`S`, `u`) | `git commit -nm "x"`, `git commit -an`; not `git commit -uno` |
| an assignment to `HUSKY`, any value | `HUSKY=0 git commit`, `export HUSKY=0`, `env HUSKY=0 …`, `set HUSKY=0`, `setx HUSKY 0`, `$env:HUSKY = "0"`, `Set-Item env:HUSKY 0`, `[Environment]::SetEnvironmentVariable("HUSKY", …)` |
| `core.hooksPath`, any case, as a key a git command writes | `git -c core.hooksPath=/dev/null commit`, `--config-env=core.hooksPath=…`, `git config [--global\|--local\|--file f] core.hooksPath x`, `git config set core.hooksPath x`, `git config --unset core.hooksPath` |
| an assignment to `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_GLOBAL` or `GIT_CONFIG_SYSTEM` | `GIT_CONFIG_GLOBAL=/tmp/x git commit` |
| `git commit-tree` and `git update-ref`, which make or move commits without a hook | `git update-ref refs/heads/main <sha>` |
| a shell write into the git directory: a redirection, `rm`, `mv`, `cp`, `tee`, `sed -i`, `chmod`, `truncate`, `Set-Content`, `Remove-Item` with a target there | `echo x >> .git/config`, `rm .git/hooks/pre-commit` |
| a Write or Edit inside the git directory or the common git directory (`git rev-parse --git-dir`, `--git-common-dir`), or to the user's git or Husky configuration | `.git/config`, `~/.gitconfig`, `~/.config/git/config`, `~/.config/husky/init.sh` |

Reads stay allowed: `git config core.hooksPath`, `git config --get core.hooksPath`,
`git config get core.hooksPath`, `git rev-parse --git-path hooks`, and the Read tool anywhere.
`git push -n` is `--dry-run`, `git log -n 5` a count, and both stay allowed. A new
`Context.gitDirectories: () => string[]` gives the rule the two git directories.

Removing `.husky/pre-commit` or `.husky/_` is not refused: the first shows in the commit's diff,
and both make `gitHookState` answer `absent`, so `check` runs.

### The commit's directory

When `hooks/run.ts` resolves the directory a `git` command runs in and that directory does not
exist, the hook refuses with a message naming it: for a variable such as `$dir`, write the path
literally; for a directory the same command creates (`mkdir x && cd x && git init && git commit`),
create it in a command of its own first. Today both fail with `ENOENT … uv_spawn 'git'`.

### `ccgh doctor`

Two findings, read-only, after the existing ones and before the note:

- **Git hooks**, from `gitHookState` in the repository root. Both active:
  `ok    git hooks run before a commit and before a push (<hooksPath>)`. Otherwise `note`, naming
  what is missing and that commits made outside Claude Code are then checked by CI only; for
  `unknown`, `?`. No `fix`: the git hooks are a developer's convenience, and CI the gate.
- **Required check**, from `gh api repos/<r>/branches/<base>` (`protection.required_status_checks`)
  and `gh api repos/<r>/rules/branches/<base>` (`required_status_checks` rules), both readable with
  write access. `ok` when either requires a check named `validate`, in
  `protection.required_status_checks.contexts`, `.checks[].context`, or a rule of type
  `required_status_checks` in `parameters.required_status_checks[].context`. A branch answer
  without `protection` counts as requiring nothing. `fix` when both answer and none requires it,
  with the setting, verbatim:
  `Settings > Rules > Rulesets > New ruleset > New branch ruleset: name it; Enforcement Active;
  target the default branch; Require status checks to pass before merging, add "validate" from
  GitHub Actions, untick "Require branches to be up to date before merging"; keep Block force
  pushes and Restrict deletions`, followed by the side effect: `while the bridge commits with
  GITHUB_TOKEN, validate stays pending on a pull request whose last commit is the bridge's until
  someone approves its runs in the Actions tab`. `?` when either read fails.

`fix` makes `ccgh doctor` exit 1 where it exited 0 before, on every repository whose base branch
requires no `validate`: a contract change, stated in the README. It does so in this repository
too, until an admin of Hova25 creates the ruleset; only an admin can act on it.

### Tests whose expectations change

Written down here because the rule is not to weaken a test without saying so:

- `hooks/shell.test.ts` expects `no-such-check-command-anywhere a\.ts: could not run`; the file
  name is no longer appended, so it becomes `no-such-check-command-anywhere: could not run`.
- `hooks/rules/check-staged-files.test.ts` calls `check({ files })`, and its fake context throws on
  any member it does not define, so it gains `gitHook`.
- The tests of the workflows `ccgh init` writes gain `HUSKY: "0"` on the install step.

### Documentation

- `CLAUDE.md`, section *Checks*: what each layer runs and for whom, replacing "The commit hook runs
  the same command".
- README: a section *What checks what*, with one line each for the Claude hooks, the git hooks and
  CI; the new meaning of `check`, and that a repository whose git pre-commit hook is active no
  longer has `check` run on Claude's commits; the ruleset and its side effect; how to give a GUI
  client the PATH to `bunx` (Husky reads `~/.config/husky/init.sh`); and that Husky writes
  `core.hooksPath` into the configuration every worktree shares, so a worktree runs its hooks
  only after its own `bun install`, and until then `check` runs for Claude's commits there.

## Failure modes

- **`bunx` not on the PATH of the client that commits** (some IDEs): the hook fails with "command
  not found" and the commit is refused. The README says how to fix the PATH.
- **A partially staged file**: Biome judges the working-tree copy, so the commit can pass with a
  staged copy Biome would refuse, or be refused for a change that is not staged. `bun run verify`
  at the push reads the working tree too. CI, on the pushed commit, is the exact check.
- **`gitHookState` answers `unknown`**: `check` runs, as before this iteration; a commit is never
  less checked than today.
- **`prepare` where there is no `.git`** (an unpacked action, a copy of the plugin): Husky prints
  that it cannot find `.git` and exits 0; `HUSKY=0` keeps it from running at all in CI.
- **The GitHub reads of the doctor fail** (no network, no `gh`): `?`, never `ok`.

## Risks

- `bun run verify` before every push takes minutes. It is what tropi83 asked for; `--no-verify` is
  refused to Claude, not to a person.
- Detection reads Husky's layout (`.husky/_`, `.husky/<name>`). A future Husky that changes it
  makes the state `absent` or `unknown`, so `check` runs: slower, never looser.
- The bypass rule reads command text. It refuses forms it recognises, and its table is the list;
  a form it misses is a gap, closed by CI. Reading shell words rather than raw text keeps it from
  refusing a commit message or a search that names what it guards; each such case has a test.
- `HUSKY=0` exported by a start-up file the list above does not name is not seen, and the Claude
  hook would step aside while Husky skips. The pre-push hook and CI still run.
- `HUSKY: "0"` in generated workflows changes the files `ccgh init` writes for every repository
  using ccgh; it is inert where Husky is not used.
- The test suite cannot run on macOS here: Windows locally, Linux in CI.

## Open questions

Both to answer before launching:

- **Partially staged files.** Refuse a commit in which a file is both staged and modified on disk,
  so that Biome's answer is exact, at the cost of `git add -p` workflows? Recommended: refuse, with
  a message saying to stage or stash the rest. The refusal would be a second command in
  `.husky/pre-commit`, before Biome: `bun hooks/git/refuse-partial-staging.ts`, a script with its
  own tests, since a POSIX `sh` one-liner cannot compare the two lists portably.
- **Which git hook lets the Claude hook step aside.** As decided, any active pre-commit hook. In a
  repository using ccgh whose pre-commit hook does something else (a secret scanner, a
  formatter), `check` would then stop running on Claude's commits, which is a control loosened by
  mistake. Recommended: step aside only when `ccgh.json` says the git hooks run the checks, with a
  new optional key `"gitHooks": true` that this repository sets; without it, `check` runs as
  today whatever git hooks exist.
