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
   active: `--no-verify` on any git command, `-n` on `git commit`, setting `HUSKY`, and changing
   `core.hooksPath`; and a Write or Edit inside the git directory.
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
  follows `core.hooksPath` and worktrees, resolved against `directory`.
- `absent` when no file is there. `absent` when it is there but git would not run it: on Windows a
  file Git for Windows does not treat as executable (it reads the first two bytes for `#!`); on
  other platforms a file without an execute bit for the user.
- When the file is Husky's wrapper (`core.hooksPath` ends in `.husky/_`): `absent` if
  `environment.HUSKY` is `"0"`, or if the script it runs, `.husky/<name>`, does not exist, since
  Husky then exits 0 without running anything.
- `unknown` when git fails or the file cannot be read.

### `check-staged-files`

- `Context.check` takes no argument and runs each command of `check` as written, split on spaces
  as today, in the repository's root; nothing is appended.
- When a commit stages a checkable file and `check` is configured: if `gitHookState` for
  `pre-commit` is `active`, the rule allows the commit and leaves it to the git hook; if `absent`
  or `unknown`, it runs `check` as before and refuses on failure.
- A new `Context.gitHook: (name) => HookState` keeps the rule a decision; `hooks/shell.ts` wires it
  to `gitHookState`.

### `refuse-hook-bypass`, a new rule

Registered in `hooks/run.ts` and `hooks/hooks.json`, for `Bash|PowerShell` and for `Write|Edit`.
It refuses, with a message that names the form it saw and says why:

| Form | Example |
| --- | --- |
| `--no-verify`, or a prefix git accepts (`--no-veri`, `--no-verif`), on any git command | `git push --no-verify` |
| `-n` on `git commit`, alone or in a cluster of short options before one that takes a value (`m`, `F`, `c`, `C`, `t`) | `git commit -nm "x"`, `git commit -an` |
| an assignment to `HUSKY`, any value | `HUSKY=0 git commit`, `export HUSKY=0`, `env HUSKY=0 …`, `$env:HUSKY = "0"` |
| `core.hooksPath`, any case, outside a read | `git -c core.hooksPath=/dev/null commit`, `git config core.hooksPath x`, `git config --unset core.hooksPath`, `--config-env=core.hooksPath=…` |
| an assignment to `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT` or `GIT_CONFIG_KEY_<n>` | `GIT_CONFIG_COUNT=1 …` |
| a Write or Edit whose path is inside the repository's git directory | `.git/config`, `.git/hooks/pre-commit` |

Reads stay allowed: `git config --get core.hooksPath`, `git config get core.hooksPath`,
`git rev-parse --git-path hooks`. `git push -n` is `--dry-run` and stays allowed.

### The commit's directory

When `hooks/run.ts` resolves the directory a `git` command runs in and that directory does not
exist (a variable such as `$dir`, a path not yet created), the hook refuses with a message saying
which directory it could not find and asking for the literal path, instead of `ENOENT`.

### `ccgh doctor`

Two findings, read-only, after the existing ones and before the note:

- **Git hooks**, from `gitHookState` in the repository root. Both active:
  `ok    git hooks run before a commit and before a push (<hooksPath>)`. Otherwise `note`, naming
  what is missing and that commits made outside Claude Code are then checked by CI only; for
  `unknown`, `?`. No `fix`: the git hooks are a developer's convenience, and CI the gate.
- **Required check**, from `gh api repos/<r>/branches/<base>` (`protection.required_status_checks`)
  and `gh api repos/<r>/rules/branches/<base>` (`required_status_checks` rules), both readable with
  write access. `ok` when either requires a check named `validate`. `fix` when both answer and none
  does, with the setting, verbatim:
  `Settings > Rules > Rulesets > New ruleset > New branch ruleset: Enforcement Active; target the
  default branch; Require status checks to pass before merging, add "validate" from GitHub
  Actions, untick "Require branches to be up to date before merging"; keep Block force pushes and
  Restrict deletions`, followed by the side effect: `while the bridge commits with GITHUB_TOKEN,
  validate stays pending on a pull request whose last commit is the bridge's until someone
  approves its runs in the Actions tab`. `?` when either read fails.

`fix` makes `ccgh doctor` exit 1 where it exited 0 before, on every repository whose base branch
requires no `validate`: a contract change, stated in the README.

### Documentation

- `CLAUDE.md`, section *Checks*: what each layer runs and for whom, replacing "The commit hook runs
  the same command".
- README: a section *What checks what*, with one line each for the Claude hooks, the git hooks and
  CI; the new meaning of `check`; the ruleset and its side effect; how to give a GUI client the
  PATH to `bunx` (Husky reads `~/.config/husky/init.sh`).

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
  a form it misses is a gap, closed by CI.
- `HUSKY: "0"` in generated workflows changes the files `ccgh init` writes for every repository
  using ccgh; it is inert where Husky is not used.
- The test suite cannot run on macOS here: Windows locally, Linux in CI.

## Open questions

- **Partially staged files.** Refuse a commit in which a file is both staged and modified on disk,
  so that Biome's answer is exact, at the cost of `git add -p` workflows? Recommended: refuse, with
  a message saying to stage or stash the rest. To answer before launching.
