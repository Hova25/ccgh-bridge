---
title: Start an empty project
status: shipped
depends_on: []
impacts: []
validated_by: tropi83
validated_at: 2026-12-26T22:27:13.441Z
launched_by: tropi83
launched_at: 2026-12-26T22:53:20.428Z
launched_tasks:
  - tasks/01-find-the-base-of-an-empty-project.md
  - tasks/02-say-when-checks-are-not-chosen.md
  - tasks/03-scaffold-the-checks-task.md
  - tasks/04-report-settings-only-the-doctor-sees.md
  - tasks/05-propose-the-ruleset.md
  - tasks/06-prepare-the-first-commit.md
  - tasks/07-document-the-start.md
  - tasks/08-prove-it-end-to-end.md
---

# Start an empty project

## Problem

A project cannot start with ccgh. In a repository with no commit, `ccgh init` answers "cannot tell the
default branch", then, once `base` is written in `ccgh.json`, "the repository has no commit yet". Its
first commit is made outside the lifecycle, without anything of ccgh in it, and an adoption follows: a
full cycle of validation, launch and shipping to choose the checks of code that does not exist.

Two more things go unsaid today. A project whose `check` is missing from `ccgh.json` is reported as
valid by `ccgh validate` and healthy by `ccgh doctor`, while nothing of it is checked. And the README
does not say that the plugin can be installed for one project, nor that such an installation leaves
worktrees without guards until its settings file is committed.

## Goals

- In a repository with no commit, `ccgh init` prepares the first commit: it writes and stages its own
  files, shows what enters the commit and what does not, and names the steps that follow, each with its
  command. A human agrees to the commit, through the hook of 1.6.2 when Claude makes it.
- That agreement replaces the adoption iteration. The choice of the checks becomes a task of the first
  iteration.
- `base` is always written, so that the hooks guard the branch the project really uses.
- Nobody can overlook that the checks are not chosen.
- The exception to "code belongs to an iteration or a fix" is written, narrow and tested.
- The README covers the installation for one project, and `ccgh doctor` sees its main trap.

## Non-goals

- Creating the GitHub repository, changing its settings, or making a commit or a push. ccgh gives the
  commands and runs none of them.
- Any command that makes a repository public.
- Choosing what the project is, its stack or its iterations: the third step does that, with
  `/ccgh:start-project`.
- Judging direct pushes in CI.
- Running `check` before a commit for languages other than those the hook knows today.
- Changing the adoption of a repository that has a commit.

## Contract

### When it applies

`ccgh init` starts a project when `git rev-list --all --max-count=1` succeeds and prints nothing: no
commit on any branch, tag or remote branch. This is asked before the content directory is looked for, so
that a second run before the commit does the same thing again. When git fails, `init` behaves as before.

A branch without a commit, in a repository that has some, is not an empty project. The adoption still
refuses it, and now says to run `git switch <base>` instead of asking for a commit.

### The base branch

In this order: `base` in `ccgh.json`; the default branch GitHub gives, read with
`gh api repos/{owner}/{repo}` because `gh repo view` answers nothing for an empty repository; the
branch git is on, when there is no remote or when `gh` says that no remote is on a GitHub host.

`init` refuses, exits 1 and writes nothing when:

- any remote has commits, or cannot be read. For one that has commits it says to fetch it, switch to its
  default branch and run `ccgh init` again;
- a remote exists, `ccgh.json` names no base, and GitHub gives no answer or `gh` is signed out;
- several remotes exist and `ccgh.json` names no base. `gh` answers for one of its own choosing: seen on
  2026-12-27 with gh 2.102.0, `upstream` before `origin`, which is the one pushed to;
- the base is not a plain branch name;
- the base is not the branch git is on: it gives `git branch -m <base>`.

### What it writes and stages

| File | When it is already there |
| --- | --- |
| the workflows `init` writes for any repository | refused when ccgh did not write it, as today |
| `ccgh.json`, with `base`, without `check` | completed; the added keys and values are shown |
| `CLAUDE.md`, with the ccgh block | completed; the lines the block takes are shown, with the command that reads them, `git diff --cached -- CLAUDE.md` |
| the `ccgh` domain's `index.md` | left as it is |
| `.gitignore`: `.ccgh/`, `.env`, `.env.*` except `.env.example`, `.claude/settings.local.json` | left as it is; the lines missing for ccgh's cache and the local settings are given |
| `README.md`: the directory's name and one sentence on ccgh | left as it is, whatever its extension |

It stages these paths by name, never with `git add -A`, and nothing else. A file it left as it is, and
whose content is not the one it writes, stays unstaged. It also writes `.ccgh/github/ruleset.json`,
which git ignores.

When any step fails, the files it created are removed, those it completed are put back, and so is the
index.

### What it prints

1. The secrets, before anything else: every `.env`, `.env.*` and `.claude/settings.local.json` that git
   did not ignore, saying whether it is staged already, still not ignored, or ignored from now on.
2. What it wrote; what it completed, with the additions; what was staged before; what is there and not
   staged.
3. `.claude/settings.json`, when it enables ccgh and git does not track it: the plugins and marketplaces
   it holds, the names of its other keys without their values, since `env` may hold a token, why the file
   matters, and `git add .claude/settings.json`.
4. That the checks are not chosen.
5. The steps, in this order: the commit; creating the repository, private, and pushing, with
   `gh auth login` named, or `git push` when a remote exists; letting Actions open pull requests;
   deleting merged branches; requiring `validate`, with its limit on a free account; `ccgh doctor`. With
   a remote on another host, it says instead that ccgh mirrors its work on GitHub only. No command shown
   makes a repository public. The push names `origin`, or the only remote there is. It says `<remote>`,
   with the names beside the command, when there are several without an `origin`, or when the name is not
   a plain one: git accepts `up;id`, and the command is there to be copied. With several remotes,
   `gh repo set-default` comes before the commands that act on a repository.
6. Last, the command that opens the first iteration and, while the checks are not chosen, the one that adds
   the task choosing them: `ccgh scaffold task <domain>/<iteration> configure-the-checks --checks`.

The doctor's report is not printed at that point. File names are printed with their control characters
escaped.

The command on Actions' rights always carries `default_workflow_permissions=read`.

### The ruleset

It targets `~DEFAULT_BRANCH`, is active, and names nobody who may bypass it. It refuses deletion and
force pushes, and requires the check `validate` from the integration 15368, GitHub Actions, without
requiring the branch to be up to date.

Nothing ccgh's workflows do may need to go round it. The bridge pushes to the branch of an iteration or of
a fix, and to `bot/ship/<iteration>`, whose pull request a human merges; it never pushes to the base. That
is read in the code today, and the last task proves it on GitHub with the ruleset in place. If a workflow
does push to the base, the work stops there and the maintainer decides.

### The checks

- `check` missing means that nobody has chosen; `[]` means none, on purpose.
- While it is missing, `ccgh validate` prints a warning and keeps its exit code. On GitHub Actions it is
  a `::warning` annotation, because nobody opens the log of a green run. `ccgh doctor` gives a `warn`.
- `ccgh scaffold task <domain>/<iteration> <slug> --checks` writes the adoption's *Configure the checks*
  task, numbered after those already there, from the same template and the same proposal. It refuses a
  second task of the same slug, and `--checks` with any other kind of scaffold.

### `ccgh doctor`

Three more findings, each silent when there is nothing to say:

- `warn` when `.claude/settings.json` enables ccgh and git does not track it;
- `note` when GitHub keeps the branches of merged pull requests;
- `note` instead of `?` when GitHub answers that the repository's plan has no rulesets.

### The exception

Written in the README and in the `CLAUDE.md` block:

> the first commit of a repository that has none, alone in its command, confirmed by a human

with the sentence that whatever a human pushes straight to the base escapes CI, and that only a ruleset
prevents it.

## What changes for repositories already adopted

- A repository without a `check` key sees the new warning. Its CI stays green, and
  `ccgh doctor --strict` fails there until it writes `"check": []` or its commands.
- `ccgh doctor` may show the other findings above.
- Running `ccgh init` again brings the new sentence into the `CLAUDE.md` block.

The release notes say it, with what to run.

## Tests

- The adoption of a repository that has a commit keeps its tests untouched, and writes the same bytes as
  in 1.6.2.
- **One test is replaced.** "refuses a repository with no commit" checked the behaviour this iteration
  changes. It becomes: an empty repository without a remote is prepared, on the branch git is on,
  without `gh`. The refusal that remains has its own test: a remote exists, `gh` is signed out or
  silent, and `init` refuses instead of guessing.
- **The doctor's fixture chooses its checks.** The healthy repository of `doctor.test.ts` gains
  `"check": []`, or the new warning would be part of every healthy report. No expectation changes.
- A test proves why `base` is written: on `develop`, after the first commit, the hook refuses the next
  one with the key and lets it through without it.
- The ruleset is compared whole.
- The end-to-end trial covers what no local test can: it is the last task, on throwaway repositories. The
  one on GitHub is public, because a free account has rulesets there only. The maintainer creates it empty
  and deletes it.

## Failure modes

- **A first commit without `.claude/settings.json`.** Sessions opened in a worktree have no guard. `init`
  explains it, and `ccgh doctor` warns until git tracks the file.
- **An existing `.gitignore` that excludes one of ccgh's files.** `git add` refuses, and the start is
  abandoned with git's reason.
- **A private repository on a free account.** No ruleset is possible, so nothing stops a push straight to
  the base. `init` and `ccgh doctor` say so.
- **`gh` changes the words it uses for a remote on another host.** The branch is then refused rather than
  guessed, and naming `base` in `ccgh.json` settles it.
- **The checks task is written before the code exists.** There is no `package.json` to propose commands
  from, and the task says so; whoever does it lists them.

## Risks

- The first commit is agreed to once, by one person, and no pull request shows it. The list of files and
  the hook's question are all the review it gets.
- A warning can be ignored. The task makes the choice visible, but nothing forces the first iteration to
  carry it.
- The order of the steps, the ruleset after the push, rests on the documentation and on reasoning until
  the last task has tried it on GitHub.

## Open questions

None blocking.
