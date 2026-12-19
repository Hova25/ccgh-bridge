---
title: Let require-a-home read the changed files itself
date: 2026-12-19
issue: null
pr: null
---

# Let require-a-home read the changed files itself

`ccgh-validate` checked that every pull request belongs to an iteration or a fix by listing the
changed files in a shell step, joining them with spaces, and pasting the list and the target
branch into the command it handed `ccgh require-a-home`. A file name holding a space arrived as
two names, and a file name holding `$(…)` was run as code by the action. The workflow also
declared no permissions, so it ran with whatever the repository grants by default, which can
include writing.

`ccgh require-a-home` now reads what it needs itself. Called with no argument, it takes the
target branch from `GITHUB_BASE_REF`, which GitHub sets on every `pull_request` run, fetches it
from `origin` by its full ref, and lists the changes with `git diff -z`, which keeps every name
whole whatever it contains. With neither an argument nor that variable it refuses, exit 2,
rather than guess, and it refuses the same way, in one line naming the branch, when that branch
cannot be fetched. The old forms still work: `require-a-home <base>` lists the changes itself,
and `require-a-home <base> <files…>` checks the files it is given.

The workflow template drops its shell step, calls `require-a-home` with nothing else, and asks
for `contents: read` and nothing more: it only reads the repository. A consumer gets this the
next time they run `ccgh init`; until then their workflow keeps its old step, which stops
running code only once the action's own fix is released and their `v1` tag has moved to it.
