---
title: The order of the overhaul
date: 2026-12-19
status: accepted
supersedes: null
---

# The order of the overhaul

An audit of the plugin in December 2026 found one security hole, one proven reason the plugin
fails to graft onto an existing repository, several probable ones, and a workflow heavier than
current guidance on agent harnesses recommends. This record fixes the order the repairs are made
in, so that whoever picks up the work next starts from the same list.

## What was decided

Most urgent first: what is unsafe, then what blocks a consumer today, then what makes a new
project possible, then the rework. Each item goes through the lifecycle like any other change —
a fix when it is one or two files and takes no decision, an iteration otherwise — and each is
tried on an existing repository and on an empty one.

**Now: safety and compatibility with the host project.**

1. Fix in `bridge`: the action hands its command to bash as words, never as code.
2. Fix in `bridge`: `ccgh require-a-home <base>` reads the changed files itself, so no file name
   travels through a command line; `ccgh-validate` asks for `contents: read` only.
3. Fix in `plugin`: a `SessionStart` hook checks that Bun is installed and, when it is not, says
   how to install it on Windows, macOS and Linux. Every hook runs under Bun, and a hook that
   cannot start fails open without a word: the user believes they are guarded while nothing runs.
4. Iteration in `plugin`: every file ccgh writes is formatted with the host project's own tool —
   its package script when that script accepts file paths, its formatter's configuration
   otherwise — and only those files. Re-running `ccgh init` must not rewrite them in a loop.
   This is the proven cause: an adoption pull request failed the host's formatting check.
5. Iteration in `plugin`: the default branch is detected, recorded in `ccgh.json`, and used
   everywhere `main` is written today — code, hooks, generated workflows, skills and issue links.
   It carries a `ccgh doctor` that checks the GitHub settings the bridge depends on, such as
   whether Actions may open pull requests.
6. Fix in `plugin`: `validate-iteration` waits for the pull request's checks and merges only when
   they pass.
7. Fix in `plugin`: stale wording in `launch-iteration`, and documentation of what a
   `GITHUB_TOKEN` commit does not trigger.
8. Iteration in `bridge`: workflow permissions narrowed job by job, and actions pinned by commit,
   with the trade-off written down.
9. Study iteration: removing Bun from what a user must install, for instance by shipping the
   hooks and the command compiled. Feasibility on Windows, macOS and Linux is checked against the
   documentation and the cost measured — plugin size, publishing binaries, updates — and the
   options are presented before one is chosen.

**Next: a real mode for a new project.** Accept an empty repository, skip or shrink the adoption
iteration there, a brainstorm the plugin owns or declares, and a step that turns a product idea
into an ordered list of iterations.

**Then: the rework.** A light plugin of hooks separated from the optional iteration lifecycle; a
check that code is written in English after every edit as well as at commit; skills trimmed to
the locks that guard what cannot be undone and the rules that carry their reason; and a
multi-agent mode built on a contract task done first and alone, waves planned from each task's
Files and Interfaces, contract tests after every merge, and an orchestrator that does not code.

## What was rejected

**Starting with the rework.** It is the largest change and fixes nothing a consumer hits today,
while a security hole and a failing adoption are both open.

**One iteration for the whole of the first part.** The items touch different files, carry
different risks, and the security fix has to reach consumers without waiting for the rest.

## What this leaves open

The order of the second and third parts is settled only in outline; each will be brainstormed
when it is reached, and may reorder what follows it.
