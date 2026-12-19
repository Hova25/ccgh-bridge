---
title: Default branch and doctor
date: 2026-12-19
participants:
  - tropi83
  - claude
---

# Default branch and doctor

## What prompted this

ccgh assumes the repository it serves works on a branch called `main`. The name is written in
the bridge (the pull request it opens when an iteration branch is gone targets `--base main`,
starts from `main`, and every issue links to `blob/main/…`), in `ccgh init` (which refuses to
run anywhere but `main` and cuts the adoption branch from it), in the hook that refuses commits
on `main`, in the triggers of four generated workflows, in five skills and in the instructions
`ccgh init` writes into `CLAUDE.md`. A repository whose default branch is `master`, `trunk` or
`develop` cannot adopt ccgh at all, and nothing says why until a command fails.

A second kind of failure is silent. Adoption leaves a repository depending on settings ccgh
neither checks nor mentions: `gh` installed and signed in, Bun on the PATH, the action's
repository reachable by `uses:`, and the GitHub setting that lets workflows open pull requests,
off by default on most repositories, without which the bridge's pull request at the end of an
iteration is refused. And since mid-2026, every commit the bridge pushes with `GITHUB_TOKEN`
leaves the workflows it triggers waiting for a human to approve them: the pull requests of the
overhaul that opened this iteration (#137 to #147) each had three runs stuck in
`action_required` until someone approved them. GitHub's documentation confirms the behaviour
and names the remedy, a GitHub App or personal token in place of `GITHUB_TOKEN`.

## Where the default branch is kept

Chosen: a `base` key in `ccgh.json`, written by `ccgh init` when it adopts a repository. It
detects the branch, from `git symbolic-ref refs/remotes/origin/HEAD` first and from
`gh repo view --json defaultBranchRef` when the clone has no `origin/HEAD`, and writes it. Every
reader, `init` run again included, treats a missing key as `main`, so a repository that adopted
ccgh before this keeps working unchanged and is never asked for a network it may not have. A
repository whose branch is not `main`, or whose branch was renamed, writes the key and runs
`ccgh init` again, which rewrites the workflows and the `CLAUDE.md` block with it.

Rejected: detecting the branch on every command. The generated workflows need the name frozen
when they are written anyway, because a trigger's `branches:` list is read by GitHub before any
of ccgh runs; detecting it elsewhere would give two sources that can disagree. Detection also
needs either an `origin/HEAD` the clone may lack or a network call, which a hook that runs
before every shell command cannot afford, and which fails offline. A written key is also
visible: a reader of the repository sees which branch ccgh guards.

Rejected: falling back silently to `main`, or to the branch the clone is on, when detection
fails during an adoption. The first breaks exactly the repositories this iteration is for; the
second guesses from wherever the user happened to stand. The adoption refuses instead, before
writing anything, in one line saying how to write the key by hand.

## How the skills learn the branch

Skills belong to the plugin, not to one repository, so `ccgh init` cannot write the name into
them the way it writes it into workflows and into the `CLAUDE.md` block.

Chosen: a `ccgh base` command that prints the branch, the key or `main`, and the skills call it
where they now write `main`. The rule "missing means main" then lives in one function that
every reader shares, under test.

Rejected: telling the skills to read `ccgh.json`. Each skill would restate the default, and a
model reading JSON by hand is one more place for the default to drift.

## What `ccgh doctor` does

Chosen with tropi83: a read-only report, run on demand and at the end of `ccgh init`. Each check
answers ok, to fix (with the command or setting that fixes it), or cannot tell (with the
reason). It checks `gh` installed and signed in, that `base` names the repository's default
branch on GitHub, that the action `ccgh.json` points at is reachable, and the workflow setting
that lets Actions create pull requests. Bun is not among them: `ccgh` itself runs on Bun, so a
doctor that runs has its answer, and the session-start hook already reports a missing Bun. It also states, as a warning rather than a failure, that
runs triggered by the bridge's own commits will wait for approval while the bridge writes with
`GITHUB_TOKEN`, and that the action's `token` input takes a GitHub App or personal token to
avoid it.

Rejected: a doctor that fixes what it finds. Changing a repository's Actions settings needs
admin rights the person running it may not have, and a command that quietly changes a security
setting is the wrong default; the report says what to change and where.

Rejected: running it only on demand. The person adopting ccgh is the one who needs the report
and the one least likely to know the command exists. After `init` it only prints: an adoption is
never refused because a setting is off, since several checks need rights or a network the
adopter may not have yet.

The workflow setting can only be read with admin rights (the API answered 403 to an account
with write access during this iteration's research), so "cannot tell" is a normal answer there,
not an error.

## Not settled here

- An empty repository, and skipping the adoption iteration on a new project: the next part of
  the overhaul, the mode for new projects.
- Making the bridge write with a GitHub App token by default, and narrowing each workflow's
  permissions: the bridge iteration planned after this one. Here the doctor only says so.
- Waiting for a pull request's checks before `validate-iteration` merges it, and the stale
  wording in `launch-iteration`: two fixes planned next.
- The link in `src/bridge/relink.ts` to `blob/main/apps/development-documentation/…` names the
  repository ccgh came from, not a consumer's branch, and stays as it is.
- Hooks under PowerShell on a Windows machine without Git Bash, where no hook of the plugin
  runs: left to the study of shipping the plugin without Bun.
