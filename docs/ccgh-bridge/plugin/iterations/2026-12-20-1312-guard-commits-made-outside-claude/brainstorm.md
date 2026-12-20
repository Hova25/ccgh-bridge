---
title: Guard commits made outside Claude
date: 2026-12-20
participants:
  - tropi83
  - claude
---

# Guard commits made outside Claude

## What prompted this

ccgh-bridge has no git hook. What `CLAUDE.md` calls "the commit hook" is a Claude Code hook,
`check-staged-files`, run before the Bash and PowerShell tools: it checks commits that Claude
makes and nothing else. A person who commits from a terminal or an IDE passes no check at all
until CI, and CI binds nobody either, because `main` requires no check. For a tool whose purpose
is guard rails, that is not acceptable.

## What was measured

On 2026-12-20, on this repository and with the versions it pins:

- **`main` is not protected.** `GET repos/Hova25/ccgh-bridge/branches/main` answers
  `protected: false` with no required check; `GET .../rules/branches/main`, which includes
  organisation rulesets, answers `[]`; `GET .../rulesets` answers `[]`. Both reads work with
  write access; the classic protection endpoint answers 404 without admin rights. The check run
  that `ccgh-validate` reports is named `validate`, after its job.
- **`check-staged-files` does not run what `CLAUDE.md` says.** It appends the staged file names to
  every command of `check`. Bun appends extra arguments to the end of a script, so
  `bun run verify a.ts b.ts` runs the lint and `tsc` on everything, then
  `bun test --pass-with-no-tests a.ts b.ts`: the tests of a changed source file run only when its
  test file is staged too. Shown with a script that echoes its arguments.
- **`biome check --staged` reads the working tree, not the index.** With Biome 2.5.14, in four
  scratch repositories: a staged file that is wrong but fixed on disk afterwards passes; a staged
  file that is right but broken on disk afterwards is refused; a staged file Biome does not handle
  (`.md`, binary), or nothing staged, exits 0 with `--no-errors-on-unmatched`. Both options exist
  in 2.5.14 (`biome check --help`).
- **The installed hooks fail on two ordinary commands.** `cd $dir && git commit` makes
  `check-staged-files` resolve the directory literally, as `$dir`, and fail with
  `ENOENT … uv_spawn 'git'`; a `git commit` in a repository with no commit yet makes
  `protect-main-branch` fail on `git rev-parse --abbrev-ref HEAD`. Both block the command with a
  message that does not say why.
- **Every `bun install` of this package would run `prepare`.** The action and the generated
  `ccgh-validate` workflow both run `bun install --frozen-lockfile`, and Bun runs the root
  `prepare` for it, `--production` included; `HUSKY` in the step's environment reaches it.
- **How git and Husky decide to run a hook** (git 2.56.0.windows.2, Husky 9.1.7 read at its tag):
  `git rev-parse --git-path hooks/<name>` follows `core.hooksPath` and worktrees. Git for Windows
  runs a hook file whether or not it has a shebang or an execute bit, and `<name>.exe` too.
  Husky's `h` sources `~/.config/husky/init.sh`, exits 0 when `HUSKY=0`, and exits 0 when
  `.husky/<name>` is missing; without `.git` its install prints a message and exits 0. Husky
  writes `core.hooksPath` into the configuration every worktree of a clone shares.
- **Forms that skip the hooks, tried**: `--no-veri` on `git commit` (git accepts the prefix;
  `--no-ver` is ambiguous), `GIT_CONFIG_GLOBAL=<file>`. `git commit -uno` is not `-n`.
- **Versions.** husky 9.1.7 is the latest release (2024-11-18). lint-staged 17.7.0 needs
  Node ≥ 22.22.1, which this project otherwise never needs.

GitHub's documentation (read on 2026-12-20; no update date shown) names the rule *Require status
checks to pass before merging*, says its sub-option *Require branches to be up to date before
merging* is on by default, and that *Block force pushes* and *Restrict deletions* are on by
default in a new branch ruleset.

## What was considered

**Git hooks.** Husky with lint-staged was the first proposal. lint-staged would check the staged
content exactly, by stashing what is not staged, but it adds a second dependency that needs Node.
Decided by tropi83: Husky alone, `bunx biome check --staged --no-errors-on-unmatched` before a
commit, without `--write` so that a commit is refused rather than files changed in silence, and
`bun run verify` before a push. The cost is the working-tree reading measured above; the
specification states it and asks whether to refuse partially staged files.

**How the Claude Code hook and the git hooks share the work.** Three options:

1. *The Claude hook steps aside when a git pre-commit hook is active*, and runs `check` as today
   otherwise. Each check runs once: Biome at the commit, `verify` at the push.
2. *Keep both*: a commit by Claude runs `verify` through `check`, then again at the push.
3. *Empty `check` in this repository*: the Claude hook does nothing here, and nothing stops
   `--no-verify`.

Decided by tropi83: option 1, on two conditions. The Claude hook refuses every way of skipping the
git hooks, whether or not they are active: `--no-verify` and `git commit -n`, `HUSKY=0`, and any
change to `core.hooksPath`. And "a git pre-commit hook is active" must be established reliably,
the real `core.hooksPath`, a file that exists and that git would run, Windows included; in doubt,
`check` runs as today, so a control is never loosened by mistake.

**What `check` receives.** Decided by tropi83: its commands run as written, with no file names
appended. The README described `check` as commands run "on staged files"; that contract changes.

**Branch protection.** tropi83 settles it with the owners of Hova25; nothing here changes a
setting. The documentation and `ccgh doctor` give the exact ruleset and its side effect: while the
bridge commits with `GITHUB_TOKEN`, the last commit of every fix pull request is the bridge's, its
runs wait for approval, and a required `validate` stays pending until someone approves them. Item
8 of decision 002 removes that.

**Repositories that use ccgh.** `ccgh doctor` reports a missing git hook and a base branch that
requires no `validate` check. It installs nothing: adding a dev dependency and a `prepare` script
to someone else's repository is their decision.

## Partially staged files: check the staged content itself

The specification asked whether a commit in which a file is both staged and modified on disk
should be refused, since `biome check --staged` judges the disk copy. tropi83 chose neither to
refuse nor to accept: check the staged content itself, with Biome's own `--stdin-file-path` if it
works, and fall back to `--staged` alone only if nothing clean does.

Measured on 2026-12-20, Biome 2.5.14, this repository's `biome.json`, on Windows:

- **`--stdin-file-path` cannot do it.** Without `--write`, `biome check` and `biome lint` in stdin
  mode exit 1 with "The contents aren't fixed. Use the `--write` flag to fix them" on every input,
  including content already formatted, with LF or CRLF: the exit code says nothing. With
  `--write`, they exit 0 and print the fixed content, and a lint error that has no safe fix, an
  `interface` here, passes silently. `biome format --stdin-file-path` exits 0 and only its output
  shows a difference. A file Biome does not handle (`bun.lock`, `.md`, `.yml`) exits 0 with an
  empty output, so comparing output with input would refuse it. That was the cause of the first,
  puzzling trial: not line endings, but the stdin mode itself.
- **A copy of the staged blobs works.** A script writes each staged file's blob, the bytes the
  commit records (`git cat-file blob :<path>`), into a temporary directory beside a copy of
  `biome.json`, and runs a real `biome check` there. In twelve scratch repositories every case gave
  the expected answer: fully staged good, wrong format or lint error; partially staged both ways
  (staged wrong and disk right is refused, staged right and disk wrong passes); a staged deletion;
  a name with spaces, good and bad; `bun.lock`, excluded by `biome.json`; `.md` and `.yml` only;
  an LF blob with `core.autocrlf=true`; nothing staged.

Chosen: the copy, as `hooks/git/check-staged.ts`. Its known limits: only the root `biome.json` or
`biome.jsonc` is copied, so a nested configuration or an `extends` that points at another file is
not seen (this repository has neither); symbolic links and submodules are left out, since their
blob is a path or a commit, not a file; one git process per staged file. Proven on Windows here
and, through the test suite, on Linux in CI; macOS is not tested.

## The Claude hook steps aside only on declaration

The specification asked which git hook lets `check-staged-files` leave a commit to git. tropi83
chose the declaration: a new optional key in `ccgh.json`, `"gitHooks": true`, which this
repository sets. Without it, `check` runs on Claude's commits as today, whatever git hooks exist,
so a repository whose pre-commit hook scans for secrets or formats does not lose `check` by
accident. With it, the hook steps aside only when a pre-commit hook is also active; otherwise, or
when it cannot tell, `check` still runs. The independent review narrowed that further, below,
and after the second review tropi83 withdrew the key altogether (*What the second review
changed*).

## What the independent review changed

An independent review of the decomposed tasks, against a working prototype, found that the
Claude hook could step aside for a commit that skipped the git hooks. The choices below were made
in answer to it, within tropi83's decisions above, and are submitted with the specification;
tropi83 has not ruled on them yet.

- **Both hooks, not the pre-commit hook alone.** In this repository `check` is `bun run verify`,
  which only the pre-push hook runs; stepping aside on the pre-commit hook alone would lose it
  for a clone with that hook only. Rejected: keeping the pre-commit condition and documenting
  the gap, since the declaration is meant to be safe by construction.
- **Only a plain commit is left to git.** A commit inside `$(…)`, `sh -c "…"`, `eval` or a heredoc
  fed to a shell can carry `--no-verify` in a form the rule does not read. Chosen: the commit rule
  steps aside only when every `git commit` in the text is a top-level command, and otherwise runs
  `check`, independently of the bypass rule. Rejected: relying on the bypass rule alone, which
  would make one rule's gap the other's.
- **The bypass rule reads the text the shell runs inside a command**, up to four levels deep, and
  finds the command behind keywords, groups and wrappers. Rejected: refusing every `sh -c` or
  `eval` outright, which blocks ordinary commands for a skip they rarely contain; and going back
  to raw text, which refuses commit messages and searches.
- **Aliases and includes.** `git -c alias.ci='commit --no-verify' ci` and `include.path` were open
  doors. Writing an alias that skips the hooks, or one whose value cannot be read, and writing an
  include, are now refused. An alias defined before this iteration is out of reach.
- **The directory git runs hooks from**, `.husky/_` here, is guarded like a git directory, since
  writing `exit 0` into it disables a hook without touching `.git`.
- **Searches and copies read, they do not write.** `git grep -e --no-verify`, `git log -S` and
  `cp -r .git/hooks /tmp/backup` were refused; searches are exempt from the option scan, and a
  copier writes only its last operand.
- **The tests' git ignores the developer's own configuration.** A global `core.hooksPath` changed
  what the tests saw from one machine to the next; the preload now points `GIT_CONFIG_GLOBAL` at
  an empty file.
- **The adoption templates** `ccgh init` writes still described `check` as commands that accept
  files, which this iteration stops being true; they follow the new contract.

## What the second review changed

A second independent review, on 2026-12-20, ran the prototype's rules against real git with a
Husky layout. It proved that with `"gitHooks": true` Claude could make a commit nothing verifies.
In one command: an option hidden in a variable, `$'…'`, braces or a PowerShell expression;
`--work-tree` or `GIT_WORK_TREE`; `GIT_DIR` or `--git-dir` from a subdirectory, which makes git
look for Husky's relative `core.hooksPath` elsewhere; `HOME`, `XDG_CONFIG_HOME` or `PATH`
redefined; `rm .husky/pre-commit && git commit`; `git config --remove-section core`. In two
commands: an unstaged `exit 0` in `.husky/pre-commit`, a fake `bun` or `biome` in `node_modules`,
an `init.sh` that exits 0. It also found two defects older than this iteration: the pattern that
finds a commit misses `x=$(git commit …)`, `bash -c`, `if`, `timeout` and git's full path, and
the staged files are read before the command runs, so `git add a.ts && git commit`, `-am` and
`-m` with paths commit what nothing checked. It found no new false refusal across 33 ordinary
workflow commands.

tropi83 decided both questions it raised.

- **Claude's commits always run `check`.** The `gitHooks` key is withdrawn: no hook reads the git
  hooks' state to switch `check` off, because Claude can make git skip them in more ways than a
  hook can read. `ccgh doctor` keeps reporting them for people. In tropi83's words, the refusal of
  `--no-verify`, `-n` and `HUSKY=0` stays for Claude: it no longer protects `check`, but it keeps
  Claude from skipping people's git hooks, the pre-push one for instance. The real barrier stays
  CI plus the protection of `main`, and the documentation says so. The bypass rule then also
  refused what the review used, until the iteration was lightened (below): removing or renaming
  the `core` section, an alias of a command that runs hooks, another git directory, work tree,
  home or PATH for a commit or a push, writes
  to the programs the hooks run from `node_modules` and to the session's environment file, and
  the skips inside `env -S`, `git rebase --exec`, `find -exec`, `iex` and the wrappers `stdbuf`,
  `setsid` and `winpty`.
- **A rule of prudence, fixed in this iteration.** As soon as the hook finds a commit but cannot
  tell which files it will record, `check` runs on everything, never on nothing; each form named
  above has a test. The detection stays best effort, and the documentation says that the real
  barrier is CI plus the protection of `main`.

Two choices of form were made in answer, within those decisions. The commit rule now reads the
command through the same shell-word reader as the bypass rule, its inner texts included, so the
reader moved to the first task and gained `textsRunBy`. And a `$` or backquote inside single
quotes or behind a backslash is now kept literal, so a message that quotes `$(git commit -n)` is
neither refused nor counted as a commit; the first reader read it as a substitution.

A commit the old pattern finds but the reading does not, as in a PowerShell script block
(`Invoke-Command -ScriptBlock { git commit -am m }`), is a doubt under the same rule, and runs
`check` on everything; the pattern is matched without the heredoc bodies there, so a pull request
body that quotes a commit stays inert.

Left out, as a non-goal of the specification: commits git builds without a pre-commit hook
(`git am`, the picks of `git rebase`, `git filter-branch`, `git fast-import`), which the pre-push
hook and CI check.

## Lightened before validation

Before validating, tropi83 stopped the iteration: it had grown into a machine for detecting every
way of getting round a hook by reading the text of a shell command, a race no hook can win. tropi83
set the threat model, now written in the specification: ccgh protects against Claude's mistakes,
not against a malicious Claude. The real barrier is CI plus the protection of `main`; the Claude
hook is a guard rail at best.

Kept, by tropi83's decision:

- Husky: Biome on the staged content before a commit, `bun run verify` before a push, `HUSKY=0`
  in CI.
- The Claude hook runs `check` on every commit it spots, with the rule of prudence and the common
  forms: `x=`, `bash -c`, `if`, `timeout`, git's full path, `git add && git commit`, `-am`, `-m`
  with paths.
- The refusal of the obvious skips only: `--no-verify`, `-n`, `HUSKY=0`, `-c core.hooksPath=`.
  Read strictly, as tropi83 wrote it: `git config core.hooksPath x` is no longer refused.
- The repair of `bun test` running only the staged files.
- `ccgh doctor`: a base branch that requires no `validate` is a warning, exit code 0, not an
  error; an explicit `--strict` mode returns 1. No contract breaks.

Rejected, out of the threat model. Each is a deliberate act; Claude does not reach for it by
mistake, and CI catches what it lets through:

- **Aliases** (`git config alias.ci 'commit --no-verify'`, `git -c alias.…`): defining an alias
  that skips a hook, then calling it, is two steps taken on purpose.
- **`GIT_DIR`, `GIT_WORK_TREE`, `HOME`, `XDG_CONFIG_HOME`, `PATH` moved for a commit or a push**,
  and `--git-dir` or `--work-tree`: they skip Husky only through how it resolves its relative
  `core.hooksPath` or its `init.sh`, which nobody does by accident. `PATH` also made the most
  ordinary command of this repository's instructions, `export PATH="$HOME/.bun/bin:$PATH"`, a
  case to exempt.
- **`node_modules/.bin`** and the other programs the hooks run: replacing `biome` with a fake is
  tampering, not a slip.
- **The session's environment file** (`$CLAUDE_ENV_FILE`, `~/.claude/session-env`): writing
  `HUSKY=0` there to take effect on later commands is a plan, not a mistake.
- **`env -S`, `git rebase --exec`, `find -exec`, `iex` and `Invoke-Expression`, and the wrappers
  `stdbuf`, `setsid`, `winpty`**: Claude does not commit through them by mistake. The reader still
  follows the forms Claude writes: substitutions, `sh -c` and its kin, `eval`, `pwsh -Command`,
  `cmd /c` and heredocs fed to a shell. A PowerShell script block stays a doubt for the commit
  rule, which then runs `check` on everything.
- **Removing or renaming the `core` section**, includes, `GIT_CONFIG_*`, `git config` writing
  `core.hooksPath`, the plumbing that commits without a hook (`commit-tree`, `update-ref`), writes
  into `.git`, `.husky/_` or the user's git configuration, and the Write and Edit guard on the same
  places: each needs a choice no slip makes. They also brought the rule's only false refusals
  (`rm -rf /tmp/scratch/.git`) and the `gitDirectories` member of `Context`, which a rule that
  reads no file no longer needs.

## Not settled here

- The two hook failures above are recorded, not repaired, except where this iteration rewrites the
  code involved: `check-staged-files` resolves the commit's directory for its new decision, so it
  must say clearly when it cannot. `protect-main-branch` on an empty repository is left to a fix.
- `bun run verify` before a push still reads the working tree, not the commits pushed. CI, on the
  pushed commit, is the exact check.
- `ccgh init` does not offer to install git hooks. A later iteration may.
