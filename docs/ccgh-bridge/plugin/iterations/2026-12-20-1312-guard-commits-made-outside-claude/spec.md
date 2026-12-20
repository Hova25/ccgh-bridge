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
   Husky 9.1.7: before a commit, Biome on the staged content itself, not the working-tree copy;
   before a push, `bun run verify`. They work wherever git does: Windows (Git for Windows), macOS
   and Linux.
2. A commit by Claude runs each check once: when `ccgh.json` declares `"gitHooks": true`, git
   would run both the pre-commit and the pre-push hook, and the commit is a command of its own
   rather than text inside another, the Claude hook leaves the commit to them; otherwise it runs
   `check` as before. When it cannot tell, it runs `check`.
3. The Claude hooks refuse every recognised way of skipping the git hooks, whether or not they are
   active: `--no-verify` on any git command, `-n` on `git commit`, setting `HUSKY`, changing
   `core.hooksPath`, the git configuration it is read from, an include or an alias that skips the
   hooks, the plumbing that commits without hooks, and writes into the git directory or the hooks
   directory; wherever the shell runs them, inside a substitution or a string handed to a shell
   included; without refusing a commit message or a search that merely names them.
4. The commands of `check` run as written, in the repository's root, with no file names appended.
5. `CLAUDE.md` and the README say exactly what checks what: the Claude hooks, the git hooks, CI.
6. `ccgh doctor` reports, without installing or changing anything, whether git hooks run on commit
   and push, and whether the base branch requires the `validate` check, with the exact ruleset to
   create and its side effect on the bridge's commits.
7. Each case is pinned by a test written first: with Husky, without, unknown, each bypass, the
   unappended `check`, the `gitHooks` key, the staged-content check over real repositories, and
   the two doctor findings.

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
- **Recognising every possible bypass.** An alias defined before this iteration, a script file
  or a program that edits `.git/config` itself is not text a hook can read. CI is the gate that
  binds everyone.

## Contract

### Dependency and installation

- `package.json`: `husky` `^9.1.7` in `devDependencies`, locked by `bun.lock`;
  `"prepare": "husky"` in `scripts`. Bun runs the root package's `prepare` on `bun install`.
- `.husky/pre-commit`, one command: `bun hooks/git/check-staged.ts`. No `--write`: a commit is
  refused, never rewritten.
- `.husky/pre-push`, one command: `bun run verify`.
- The test preload, `tests/temporary-directory.ts`, deletes every `GIT_*` variable from the
  environment it gives the tests. Measured with Git for Windows: from a worktree, git exports
  `GIT_DIR` to `pre-commit` and `pre-push`, and `GIT_INDEX_FILE` to `pre-commit`. The pre-push
  hook runs the suite, whose tests create scratch repositories with `git init`, `git config` and
  `git commit`; inherited, those variables send all three into the repository being pushed. A
  test reproduces it: before the preload deletes them, a nested run commits into the repository
  it was given.
- The same preload points `GIT_CONFIG_GLOBAL` at an empty file of the run's own: a developer's
  global configuration, a `core.hooksPath` above all, would change what git answers the tests on
  one machine and not on another. A test checks that `git config --global --list` is empty.
- Every `bun install` that is not a developer's carries `HUSKY: "0"` in its environment: the
  install step of `action.yml`, and the install steps `ccgh init` writes into workflows
  (`src/commands/init.ts`), regenerated into `.github/workflows/` with
  `bun bin/ccgh init --from ./`.

### Checking the staged content

`hooks/git/check-staged.ts`, run by `.husky/pre-commit` from the repository's root, checks what
the commit records rather than the working-tree copy. The brainstorm records why Biome's own
`--stdin-file-path` cannot: in stdin mode its exit code is 1 on every input, and with `--write` a
lint error without a safe fix passes.

1. The staged regular files: `git diff --cached --raw -z --no-renames --diff-filter=ACMT`, keeping
   the entries whose new mode is `100644` or `100755`. A rename is then an addition, so each entry
   carries one path; a deletion has nothing to check. Symbolic links (`120000`) and submodules
   (`160000`) are left out, since their blob is a path or a commit. NUL separation keeps names
   with spaces, quotes or non-ASCII characters intact. No staged regular file: exit 0 without
   running Biome. A repository without a commit yet works the same way.
2. A temporary directory under the system's temporary directory receives, for each such path, the
   blob's bytes, `git cat-file blob :<path>`, unconverted: the bytes the commit records, as CI
   checks them out on Linux. The root `biome.json` or `biome.jsonc`, when present and not itself
   staged, is copied beside them: a staged configuration is the one the commit records.
3. Biome runs in that directory, through `process.execPath` on the repository's
   `node_modules/@biomejs/biome/bin/biome`: `check --no-errors-on-unmatched
   --files-ignore-unknown=true <paths>`, the paths relative and passed as arguments, in batches of
   at most 8,000 characters so that a large commit stays under Windows' command-line limit. Files
   that `biome.json` excludes or that Biome does not handle are skipped by Biome itself. Without
   Biome in `node_modules`, the script refuses and says to run `bun install`.
4. The script exits with 0 when every batch passes and otherwise with a failing batch's code, 1 if
   Biome could not start, after removing the
   directory in every case. Every git and Biome process is started without a shell.

Its limits, written in the README: a nested configuration or an `extends` that points at another
file is not copied, so it is not seen; one git process runs per staged file.

### `gitHooks` in `ccgh.json`

- A new optional boolean key, `gitHooks`, in the schema of `src/configuration-file.ts`, with the
  error `ccgh.json: gitHooks must be true or false`. `null` reads as absent, like the other keys.
- It declares that the repository's git hooks run the checks of `check`. This repository sets it
  to `true`, in the same pull request as `.husky/`.
- It changes nothing else: `ccgh doctor` reports the hooks whether or not it is set.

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
- When a commit stages a checkable file and `check` is configured, the rule allows the commit
  and leaves it to the git hooks only when all three hold:
  - `ccgh.json` sets `"gitHooks": true`;
  - `gitHookState` is `active` for both `pre-commit` and `pre-push`, since `check` may hold what
    only the pre-push hook runs (here, `bun run verify`);
  - every `git commit` the command's text holds is one of its top-level commands, read as shell
    words: a commit inside a substitution, a string handed to a shell or a heredoc may skip the
    hooks in ways no rule reads. PowerShell here-strings are set aside first.

  In every other case it runs `check` as before and refuses on failure.
- A new `Context.gitHook: (name) => HookState` keeps the rule a decision; `hooks/shell.ts` wires it
  to `gitHookState`.

### `refuse-hook-bypass`, a new rule

Registered in `hooks/run.ts` and `hooks/hooks.json`, for `Bash|PowerShell` and for `Write|Edit`.

It reads a command as shell words, not as raw text: a quoted string is one word, a heredoc's body
is no word at all, and the value of `-m`, `--message` or `-F` is a value, never an option. Only
the words of a `git` invocation are read as git options, and only a word in an assignment
position (before the command, or after a declarer, `env`, `set`, `setx`) as an assignment. The
command is found behind leading assignments, the keywords `if then elif else do while until ! {
}`, wrappers (`rtk`, `command`, `exec`, `sudo`, `nice`, `time`, `nohup`, `builtin`), and `env`,
`timeout` and `xargs` with their options. The searches `git grep`, `log`, `show`, `shortlog`,
`rev-list`, `reflog` and `blame` run no hook and take any pattern, so their words are not read as
`--no-verify`. So `git commit -m "Refuse --no-verify and HUSKY=0"`, `rg hooksPath src/` and
`git log -S core.hooksPath` pass.

It reads again, as commands, the text the shell runs inside a command, up to four levels deep:
each `$(…)` and backquoted command, the string after `-c` (alone or among other letters) of `sh`,
`bash`, `zsh`, `dash` and `ksh`, what follows `eval`, what follows `-Command` or any prefix of it
for `pwsh` and `powershell`, what follows `/c` or `/k` for `cmd`, and a heredoc's body when the
command it is fed to is a shell. For PowerShell, here-strings (`@'…'@`, `@"…"@`) become an empty
word before anything is read, since their apostrophes would be taken for quotes, and backslashes
are read as slashes.

It refuses, with a message that names the form it saw and says why:

| Form | Example |
| --- | --- |
| `--no-verify`, or a prefix git accepts (`--no-veri`, `--no-verif`), as an option of any git command but the searches | `git push --no-verify`, `git merge --no-veri`; not `git log --grep=--no-verify` |
| `n` in a short-option word of `git commit`, read up to the first letter that takes a value (`m`, `F`, `c`, `C`, `t`, `U`) or keeps the rest of the word as its value (`S`, `u`) | `git commit -nm "x"`, `git commit -an`; not `git commit -uno` |
| an assignment to `HUSKY`, any value | `HUSKY=0 git commit`, `export HUSKY=0`, `declare -x HUSKY=0` (and `typeset`, `local`, `readonly`), `env HUSKY=0 …`, `set HUSKY=0`, `setx HUSKY 0`, `$env:HUSKY = "0"`, `${env:HUSKY} = "0"`, `Set-Item env:HUSKY 0`, `New-Item Env:\HUSKY`, `[Environment]::SetEnvironmentVariable("HUSKY", …)`; not `$env:HUSKY` read |
| `core.hooksPath`, any case, as a key a git command writes | `git -c core.hooksPath=/dev/null commit`, `--config-env=core.hooksPath=…`, `git config [--global\|--local\|--file f] core.hooksPath x`, `git config set core.hooksPath x`, `git config --unset core.hooksPath` |
| `include.path` or `includeIf.<condition>.path` as a key a git command writes, which loads configuration that may set `core.hooksPath` | `git -c include.path=/tmp/x commit`, `git config --global include.path /tmp/x` |
| `alias.<name>` as a key a git command writes, when its value holds `--no-veri…` or `commit … -…n`, or comes from a variable (`--config-env`) and cannot be read | `git -c alias.ci='commit --no-verify' ci`, `git config alias.ci 'commit -n'` |
| an assignment to `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_GLOBAL` or `GIT_CONFIG_SYSTEM` | `GIT_CONFIG_GLOBAL=/tmp/x git commit` |
| `git commit-tree`, and `git update-ref` unless it deletes (`-d`), which make or move commits without a hook | `git update-ref refs/heads/main <sha>`; not `git update-ref -d refs/remotes/origin/old` |
| a shell write into a git directory (a path with a `.git` segment, or inside one of the three directories below), or to the user's git or Husky configuration: a redirection; every operand of `rm`, `mv`, `tee`, `sed -i`, `chmod`, `truncate`, `Set-Content`, `Add-Content`, `Out-File`, `Remove-Item`, `Move-Item`, `New-Item` and their aliases; the last operand of `cp`, `ln`, `Copy-Item` and theirs, the others being read | `echo x >> .git/config`, `rm .git/hooks/pre-commit`, `echo 'exit 0' > .husky/_/h`, `echo x >> ~/.gitconfig`; not `cp -r .git/hooks /tmp/backup` |
| a Write or Edit inside the git directory, the common git directory or the directory git runs hooks from (`git rev-parse --git-dir`, `--git-common-dir`, `--git-path hooks`), or to the user's git or Husky configuration | `.git/config`, `.husky/_/pre-commit`, `~/.gitconfig`, `~/.config/git/config`, `~/.config/husky/init.sh` |

Reads stay allowed: `git config core.hooksPath`, `git config --get core.hooksPath`,
`git config get core.hooksPath`, `git rev-parse --git-path hooks`, and the Read tool anywhere.
`git push -n` is `--dry-run`, `git log -n 5` a count, and both stay allowed. A new
`Context.gitDirectories: () => string[]` gives the rule the three directories, asked of git only
when a path could be inside one, and then once.

Writing or removing `.husky/pre-commit` is not refused: it shows in the commit's diff, and an
empty or missing one makes `gitHookState` answer `absent`, so `check` runs. What lies under
`.husky/_`, the directory git runs hooks from, is refused like a git directory.

### The commit's directory

When `hooks/run.ts` resolves the directory a `git` command runs in and that directory does not
exist, the hook refuses with a message naming it: for a variable such as `$dir`, write the path
literally; for a directory the same command creates (`mkdir x && cd x && git init && git commit`),
create it in a command of its own first. Today both fail with `ENOENT … uv_spawn 'git'`. Only a
commit is refused this way: any other tool call is left to its rule, even when the session's
own directory has gone.

### `ccgh doctor`

Two findings, read-only, after the existing ones and before the note:

- **Git hooks**, from `gitHookState` in the repository root; `diagnose` takes an optional
  `gitHook` reader in its place, so that its tests need no repository. Both active:
  `ok    git hooks run before a commit and before a push`. Otherwise `note` when one is absent,
  naming each missing one and that CI alone checks then; `?` when none is absent and one is
  `unknown`. No `fix`: the git hooks spare a developer a round trip to CI, and CI is the gate.
- **Required check**, from `gh api repos/<r>/branches/<base>` (`protection.required_status_checks`)
  and `gh api repos/<r>/rules/branches/<base>?per_page=100` (`required_status_checks` rules), both
  readable with write access, each with a `--jq` that keeps only the names of the required
  checks, so that each answer is a list of strings. `ok` when either requires a check named
  `validate`, exactly, in `protection.required_status_checks.contexts`, `.checks[].context`, or a
  rule of type `required_status_checks` in `parameters.required_status_checks[].context`. A
  branch answer without `protection` counts as requiring nothing; a ruleset list longer than one
  page of 100 is not followed. `fix` when both answer and none requires it, with the setting,
  verbatim:
  `Settings > Rules > Rulesets > New ruleset > New branch ruleset: name it; Enforcement Active;
  target the default branch; Require status checks to pass before merging, add "validate" from
  GitHub Actions, untick "Require branches to be up to date before merging"; keep Block force
  pushes and Restrict deletions`, followed by the side effect: `while the bridge commits with
  GITHUB_TOKEN, validate stays pending on a pull request whose last commit is the bridge's until
  someone approves its runs in the Actions tab`. `?` when a read fails or answers something else
  than a list of names, and the other read does not show `validate` required.

`fix` makes `ccgh doctor` exit 1 where it exited 0 before, on every repository whose base branch
requires no `validate`: a contract change, stated in the README. It does so in this repository
too, until an admin of Hova25 creates the ruleset; only an admin can act on it.

### Tests whose expectations change

Written down here because the rule is not to weaken a test without saying so:

- `hooks/shell.test.ts` expects `no-such-check-command-anywhere a\.ts: could not run`; the file
  name is no longer appended, so it becomes `no-such-check-command-anywhere: could not run`.
- `hooks/rules/check-staged-files.test.ts` calls `check({ files })`, and its fake context throws on
  any member it does not define, so it gains `gitHook`.
- `hooks/rules/require-a-home.test.ts` builds a whole `Context` literal, so it gains
  `gitHook: () => "absent"` and `gitDirectories: () => []` to type-check; nothing it asserts
  changes.
- The tests of the workflows `ccgh init` writes gain `HUSKY: "0"` on the install step.
- `src/commands/doctor.test.ts` passes `gitHook: () => "active"` to every `diagnose` it calls,
  and the verdict lists it compares gain the two findings before the note; its fake `gh`
  answers the two new reads as a repository that requires `validate`. Its "only reads" pattern
  is unchanged: the new reads match it.
- `hooks/run.test.ts` asserts, for both causes of a missing commit directory, both halves of the
  one message, where it asserted one half each: the hook cannot tell the causes apart. Stronger,
  not weaker.
- `hooks/git/check-staged.test.ts`'s line-ending test writes CRLF to disk after staging LF, so
  that reading the working tree instead of the blob fails it. Stronger, not weaker.

### Documentation

- `CLAUDE.md`, section *Checks*: what each layer runs and for whom, replacing "The commit hook runs
  the same command".
- README: a section *What checks what*, with one line each for the Claude hooks, the git hooks and
  CI; the new meaning of `check`, and that a repository which sets `"gitHooks": true` and whose
  two git hooks are active no longer has `check` run on Claude's plain commits; `gitHooks` in
  *Configuring it*; what the pre-commit hook checks and its limits (staged content, root
  `biome.json` only); the ruleset and its side effect; how to give a GUI client the PATH to `bun`
  (Husky reads `~/.config/husky/init.sh`); and that Husky writes
  `core.hooksPath` into the configuration every worktree shares, so a worktree runs its hooks
  only after its own `bun install`, and until then `check` runs for Claude's commits there.
- The adoption templates `ccgh init` writes into every repository it adopts
  (`src/templates/adoption/task.md`, `spec.md`, `brainstorm.md`) describe `check` as commands
  that accept files. They follow the new contract: each command runs as written in the root,
  each is run once by hand before it is listed, and `"gitHooks": true` is named as a reason to
  leave `check` empty.

## Failure modes

- **`bun` not on the PATH of the client that commits** (some IDEs): the hook fails with "command
  not found" and the commit is refused. The README says how to fix the PATH.
- **A partially staged file**: the pre-commit hook judges the staged blob, so the commit passes or
  fails on exactly what it records. `bun run verify` at the push still reads the working tree; CI,
  on the pushed commit, is the exact check there.
- **The temporary directory cannot be written, or a blob cannot be read**: the script fails, so
  the commit is refused with the error; it never passes unchecked.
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
  It errs the other way where the reading is coarse: a single-quoted string that contains `$(…)`
  is read as if it ran, and `rm -rf /tmp/scratch/.git` is refused for its `.git` segment.
- The commit rule steps aside only for a plain commit, so a commit written inside another command
  always runs `check`, even where the git hooks would have run: slower, never looser.
- `HUSKY=0` exported by a start-up file the list above does not name is not seen, and the Claude
  hook would step aside while Husky skips. The pre-push hook and CI still run.
- `HUSKY: "0"` in generated workflows changes the files `ccgh init` writes for every repository
  using ccgh; it is inert where Husky is not used.
- The test suite cannot run on macOS here: Windows locally, Linux in CI.

## Open questions

None blocking. The two asked after the review are answered in the brainstorm: partially staged
files are handled by checking the staged content itself (*Checking the staged content*), and the
Claude hook steps aside only on the declaration `"gitHooks": true` (*`gitHooks` in `ccgh.json`*).
