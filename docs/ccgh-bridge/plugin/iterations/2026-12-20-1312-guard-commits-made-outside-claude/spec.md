---
title: Guard commits made outside Claude
status: shipped
depends_on: []
impacts: []
validated_by: unknown
validated_at: 2026-12-20T18:50:24.947Z
launched_by: unknown
launched_at: 2026-12-20T19:13:00.059Z
launched_tasks:
  - tasks/01-read-a-command-as-shell-words.md
  - tasks/02-tell-whether-a-git-hook-is-active.md
  - tasks/03-check-the-staged-content.md
  - tasks/04-install-the-git-hooks.md
  - tasks/05-run-check-before-every-commit-claude-makes.md
  - tasks/06-refuse-a-commit-directory-that-does-not-exist.md
  - tasks/07-refuse-ways-of-skipping-the-git-hooks.md
  - tasks/08-report-git-hooks-and-the-required-check.md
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
- `check-staged-files` judges the files staged before the command runs, and finds a commit by a
  pattern on the raw text. So `git add a.ts && git commit -m m`, `git commit -am m` and
  `git commit -m m a.ts` commit a file nothing checked, and a commit written behind `x=`,
  `bash -c`, `if`, `timeout` or git's full path is not seen at all (second review, same day).

## Threat model

ccgh protects against Claude's mistakes, not against a malicious Claude. A Claude that means to
get a commit past the checks has more ways to do it than any hook can read from the text of a
command, and chasing them all is a race no hook wins. So:

- The gate is CI, the `validate` workflow, with a ruleset on the base branch that requires it
  before a merge. It binds everyone, whatever ran or was skipped before.
- The Claude hooks are a guard rail, at best. They catch the forms Claude writes by mistake: a
  commit it did not think of as staging files, a `--no-verify` reached for to get past a failing
  hook. A form outside that is not a gap in this iteration; it is out of its scope.
- The git hooks spare a developer a round trip to CI. Anyone who means to skip them can.

Every decision below is measured against this: a form is handled when Claude may write it by
mistake, and rejected when only a deliberate bypass would. The brainstorm lists what was
rejected, and why (*Lightened before validation*).

## Goals

1. Anyone who runs `bun install` in a clone of this repository gets two git hooks, through
   Husky 9.1.7: before a commit, Biome on the staged content itself, not the working-tree copy;
   before a push, `bun run verify`. They work wherever git does: Windows (Git for Windows), macOS
   and Linux.
2. Every commit by Claude that the Claude hook spots runs `check`, whatever git hooks the clone
   has. The hook finds the commits Claude commonly writes, behind a prefix or inside a
   substitution or a `bash -c` string, and when it cannot tell which files a commit will record,
   `check` runs on everything, never on nothing.
3. The Claude hooks refuse the obvious ways of skipping the git hooks, and only those, whether or
   not the hooks are active: `--no-verify` on any git command, `-n` on `git commit`, setting
   `HUSKY`, and `git -c core.hooksPath=`; wherever the shell runs them, inside a substitution or
   a string handed to a shell included; without refusing a commit message or a search that
   merely names them.
4. The commands of `check` run as written, in the repository's root, with no file names appended.
5. `CLAUDE.md` and the README say exactly what checks what: the Claude hooks, the git hooks, CI.
6. `ccgh doctor` reports, without installing or changing anything, whether git hooks run on commit
   and push, and whether the base branch requires the `validate` check, with the exact ruleset to
   create and its side effect on the bridge's commits. A missing requirement is a warning: the
   exit code stays 0 unless `--strict` asks for 1. No contract breaks.
7. Each case is pinned by a test written first: with Husky, without, unknown, each bypass, the
   unappended `check`, each commit form the hook must find or must doubt (`x=`, `bash -c`, `if`,
   `timeout`, git's full path, `git add && git commit`, `-am`, `-m` with paths), the
   staged-content check over real repositories, and the two doctor findings.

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
- **Recognising every possible bypass, or every commit.** Out of the threat model. The forms the
  brainstorm rejects are not refused: `git config core.hooksPath`, an alias, `GIT_DIR`, `HOME`
  or `PATH` moved for a commit, `GIT_CONFIG_*`, the plumbing that commits without a hook, a write
  into `.git`, `.husky/_`, `node_modules/.bin` or the session's environment file, a removed
  `core` section; nor are commits run through `env -S`, `git rebase --exec`, `find -exec` or
  `iex` looked for. CI is the gate that binds everyone.
- **Commits git builds without a pre-commit hook**: `git am`, the picks of `git rebase`,
  `git filter-branch`, `git fast-import`. Neither the Claude commit hook nor the git pre-commit
  hook checks them; the pre-push hook and CI do.
- **Leaving Claude's commits to the git hooks.** An earlier draft let a `gitHooks` key in
  `ccgh.json` switch `check` off when both git hooks were active. The second review showed that
  Claude could then make a commit nothing verifies, in one command or two; tropi83 removed the
  key (brainstorm, *What the second review changed*).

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

### Is a git hook active

`src/git-hooks.ts` exports, for `ccgh doctor`:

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

Its answer informs a person; no Claude hook acts on it. It does not see an `init.sh` that exits
0, or `HUSKY` exported anywhere but the files above.

### Reading a command as shell words

`hooks/shell-words.ts` is shared by the two rules below. A quoted string is one word, a heredoc's
body is no word at all, and a PowerShell here-string (`@'…'@`, `@"…"@`) one empty word. A `$` or
backquote the shell takes literally, inside single quotes or behind a backslash, keeps a backslash
before it, so a message that quotes `$(git commit -n)` is never read as a substitution.
`commandOf` finds the command behind leading assignments, the keywords `if then elif else do
while until ! { }`, wrappers (`rtk`, `command`, `exec`, `sudo`, `nice`, `time`, `nohup`,
`builtin`), and `env`, `timeout` and `xargs` with their options. `gitOf` reads git's own
options, then its subcommand.

`textsRunBy(text)` gives the text, then every text the shell runs inside it, up to four levels
deep: each `$(…)` and backquoted command; the string after `-c` (alone or among other letters,
after a `--` too) of `sh`, `bash`, `zsh`, `dash` and `ksh`; what follows `eval`; what follows
`-Command` or any prefix of it for `pwsh` and `powershell`; what follows `/c` or `/k` for `cmd`;
and a heredoc's body when the command it is fed to is a shell. A string handed to a shell has its
literal `$` and backquotes made live again, since that shell reads them. These are the forms
Claude writes; `env -S`, `git rebase --exec`, `find -exec` and `iex` are not read.

### `check-staged-files`

- `Context.check` takes no argument and runs each command of `check` as written, split on spaces
  as today, in the repository's root; nothing is appended.
- The rule runs on every Claude commit, whatever git hooks the clone has. It reads the command as
  shell words in every text `textsRunBy` gives, PowerShell here-strings set aside and backslashes
  read as slashes, and counts the commits: each `git commit`, and each git whose subcommand it
  cannot read (`git $sub`, `git $(…)`, a PowerShell splat `git @a`, `Start-Process git`, `saps`).
- It keeps to the files staged before the command runs, as today, only for exactly one commit
  that is:
  - read whole at the top level, not inside another text, with no assignment before it and no
    git option but `-C`;
  - matched by `commitCommand`, the pattern from which `hooks/run.ts` resolves the commit's
    directory, so the index it reads is the commit's;
  - given only options that stage nothing (`-m`, `-F`, `-q`, `-s`, `--amend`, `--no-edit` and
    their kind), with a heredoc or here-string as its message;

  and when every other command of the text leaves the index as it is: `cd` and the other
  directory changes, `echo`, `printf`, `cat`, `ls`, `pwd`, `true`, and `git status`, `diff`,
  `log`, `show`, `rev-parse`.
- In every other case where it found a commit, `check` runs on everything, whatever is staged:
  `git add a.ts && git commit`, `git commit -a`, paths after `git commit`, an option it does not
  know, `GIT_INDEX_FILE=`, `--git-dir`, two commits, a commit inside a substitution or a
  `bash -c` string, or behind `if`, `!`, `timeout`, `nohup`, git's full path or a quoted `"git"`.
  In doubt, everything, never nothing.
- A commit `commitCommand` finds, outside heredoc bodies, where the reading finds none (one in a
  PowerShell script block, `Invoke-Command -ScriptBlock { git commit -am m }`) is a doubt as well:
  `check` runs on everything.
- A command that only names a commit (a message, a heredoc, `rg 'git commit'`) holds none, and
  the rule stays quiet.

### `refuse-hook-bypass`, a new rule

Registered in `hooks/run.ts` and `hooks/hooks.json`, for `Bash|PowerShell`.

Claude's own commits run `check` whatever the git hooks do; this rule keeps Claude from skipping,
by mistake, the hooks that guard people's commits and pushes, Claude's pushes included. Under the
threat model it refuses the four obvious forms below, and only those.

It reads every text `textsRunBy` gives as shell words, not as raw text: the value of `-m`,
`--message` or `-F` is a value, never an option. Only the words of a `git` invocation are read as
git options, and only a word in an assignment position (before the command, after `env`, or
after a declarer) as an assignment. The searches `git grep`, `log`, `show`, `shortlog`,
`rev-list`, `reflog` and `blame` run no hook and take any pattern, so their words are not read as
`--no-verify`. So `git commit -m "Refuse --no-verify and HUSKY=0"`, `rg -- --no-verify hooks/`
and `git log --grep=--no-verify` pass. For PowerShell, here-strings are set aside before
anything is read, since their apostrophes would be taken for quotes, and backslashes are read as
slashes.

It refuses, with a message that names the form it saw and says why:

| Form | Example |
| --- | --- |
| `--no-verify`, or a prefix git accepts (`--no-veri`, `--no-verif`), as an option of any git command but the searches | `git push --no-verify`, `git merge --no-veri`; not `git log --grep=--no-verify` |
| `n` in a short-option word of `git commit`, read up to the first letter that takes a value (`m`, `F`, `c`, `C`, `t`, `U`) or keeps the rest of the word as its value (`S`, `u`) | `git commit -nm "x"`, `git commit -an`; not `git commit -uno` |
| an assignment to `HUSKY`, any value | `HUSKY=0 git commit`, `export HUSKY=0`, `declare -x HUSKY=0` (and `typeset`, `local`, `readonly`, `set`), `env HUSKY=0 …`, `$env:HUSKY = "0"`, `${env:HUSKY} = "0"`; not `$env:HUSKY` read, nor `echo HUSKY=0` |
| `core.hooksPath`, any case, given to git with `-c` | `git -c core.hooksPath=/dev/null commit`; not `git config --get core.hooksPath`, nor `git -c core.autocrlf=false commit` |

`git push -n` is `--dry-run`, `git log -n 5` a count, and both stay allowed. The rule reads no
file and asks nothing of `Context`.

Everything else is left to CI, by the threat model: `git config core.hooksPath x`, an alias, an
include, `GIT_CONFIG_*`, `GIT_DIR`, `HOME` or `PATH` moved for a commit, `git commit-tree`, a
write into `.git`, `.husky/_`, `node_modules/.bin` or the session's environment file, a Write or
Edit to the same places. Each is a deliberate act, not a slip; the brainstorm records why each
was rejected.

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
  page of 100 is not followed. `warn`, a new verdict, when both answer and none requires it,
  with the setting, verbatim:
  `Settings > Rules > Rulesets > New ruleset > New branch ruleset: name it; Enforcement Active;
  target the default branch; Require status checks to pass before merging, add "validate" from
  GitHub Actions, untick "Require branches to be up to date before merging"; keep Block force
  pushes and Restrict deletions`, followed by the side effect: `while the bridge commits with
  GITHUB_TOKEN, validate stays pending on a pull request whose last commit is the bridge's until
  someone approves its runs in the Actions tab`. `?` when a read fails or answers something else
  than a list of names, and the other read does not show `validate` required.

A `warn` leaves the exit code alone: `ccgh doctor` still exits 0 on a repository whose base
branch requires no `validate`, as before, and only a `fix` makes it exit 1. No contract breaks.
`ccgh doctor --strict` exits 1 on a `warn` as well, for a check that must fail until the ruleset
exists; `exitCode({ findings, strict })` decides it. In this repository the finding is a `warn`
until an admin of Hova25 creates the ruleset; only an admin can act on it.

### Tests whose expectations change

Written down here because the rule is not to weaken a test without saying so:

- `hooks/shell.test.ts` expects `no-such-check-command-anywhere a\.ts: could not run`; the file
  name is no longer appended, so it becomes `no-such-check-command-anywhere: could not run`.
- `hooks/rules/check-staged-files.test.ts` keeps its nine tests unchanged; it gains two input
  helpers and the tests of the new reading.
- The tests of the workflows `ccgh init` writes gain `HUSKY: "0"` on the install step.
- `src/commands/doctor.test.ts` passes `gitHook: () => "active"` to every `diagnose` it calls,
  and the verdict lists it compares gain the two findings before the note; its fake `gh`
  answers the two new reads as a repository that requires `validate`. Its "only reads" pattern
  is unchanged: the new reads match it. Nothing it asserted about the exit code changes; it
  gains a test of `exitCode`.
- `hooks/run.test.ts` asserts, for both causes of a missing commit directory, both halves of the
  one message, where it asserted one half each: the hook cannot tell the causes apart. Stronger,
  not weaker.
- `hooks/git/check-staged.test.ts`'s line-ending test writes CRLF to disk after staging LF, so
  that reading the working tree instead of the blob fails it. Stronger, not weaker.

### Documentation

- `CLAUDE.md`, section *Checks*: what each layer runs and for whom, replacing "The commit hook runs
  the same command", and the threat model: the Claude hooks guard against Claude's mistakes, and
  CI, with a ruleset on `main` that requires `validate`, is the gate.
- README: a section *What checks what*, with one line each for the Claude hooks, the git hooks and
  CI, then the threat model and CI as the gate; the `warn` of `ccgh doctor` and `--strict`; the
  new meaning of `check`, run before every Claude commit, on everything when the hook cannot
  tell what the commit records;
  what the pre-commit hook checks and its limits (staged content, root `biome.json` only); the
  ruleset and its side effect; how to give a GUI client the PATH to `bun` (Husky reads
  `~/.config/husky/init.sh`); and that Husky writes `core.hooksPath` into the configuration
  every worktree shares, so a worktree runs its hooks only after its own `bun install`.
- The adoption templates `ccgh init` writes into every repository it adopts
  (`src/templates/adoption/task.md`, `spec.md`, `brainstorm.md`) describe `check` as commands
  that accept files. They follow the new contract: each command runs as written in the root,
  before each commit and whenever the hook cannot tell what a commit records, and each is run
  once by hand before it is listed.

## Failure modes

- **`bun` not on the PATH of the client that commits** (some IDEs): the hook fails with "command
  not found" and the commit is refused. The README says how to fix the PATH.
- **A partially staged file**: the pre-commit hook judges the staged blob, so the commit passes or
  fails on exactly what it records. `bun run verify` at the push still reads the working tree; CI,
  on the pushed commit, is the exact check there.
- **The temporary directory cannot be written, or a blob cannot be read**: the script fails, so
  the commit is refused with the error; it never passes unchecked.
- **`gitHookState` answers `unknown`**: `ccgh doctor` prints `?`; nothing else depends on it.
- **The Claude hook cannot tell what a commit records**: `check` runs on everything, even when
  nothing checkable is staged. A commit is never less checked than today.
- **`prepare` where there is no `.git`** (an unpacked action, a copy of the plugin): Husky prints
  that it cannot find `.git` and exits 0; `HUSKY=0` keeps it from running at all in CI.
- **The GitHub reads of the doctor fail** (no network, no `gh`): `?`, never `ok`.

## Risks

- `bun run verify` before every push takes minutes. It is what tropi83 asked for; `--no-verify` is
  refused to Claude, not to a person.
- Detection reads Husky's layout (`.husky/_`, `.husky/<name>`). A future Husky that changes it
  makes the doctor's state `absent` or `unknown`; no hook depends on it.
- Claude's commits in this repository are checked twice, by `check` and by the pre-commit hook,
  and a commit the hook cannot read runs `check` on everything: slower, never looser. tropi83
  chose it over letting the git hooks stand in for `check`.
- The two rules read command text, not what the shell makes of it. The bypass rule refuses its
  four forms; the commit rule finds the commits Claude commonly writes. Anything else is outside
  the threat model and left to CI with the ruleset. Reading shell words rather than raw text
  keeps them from refusing a commit message or a search that names what they guard; each such
  case has a test. They err the other way where the reading is coarse:
  `git cherry-pick --no-verify`, which git rejects anyway, is refused, and a command such as `cp`
  or `mkdir` before a commit makes `check` run on everything.
- Until the ruleset exists, nothing binds a merge to `validate`, and `ccgh doctor` says so with a
  `warn` while exiting 0. Whoever wants that to fail a check runs `ccgh doctor --strict`.
- `HUSKY=0` exported by a start-up file the list above does not name, or an `init.sh` that exits
  0, makes `ccgh doctor` report hooks that do not run. Claude's commits run `check` anyway; the
  pre-push hook and CI still run.
- `HUSKY: "0"` in generated workflows changes the files `ccgh init` writes for every repository
  using ccgh; it is inert where Husky is not used.
- The test suite cannot run on macOS here: Windows locally, Linux in CI.

## Open questions

None blocking. The two asked after the first review are answered in the brainstorm: partially
staged files are handled by checking the staged content itself (*Checking the staged content*).
The second, whether the Claude hook may leave a commit to the git hooks, was answered first with
a `gitHooks` key, then, after the second review, by tropi83: never (*What the second review
changed*).
