---
title: Ship an iteration whose branch was kept
date: 2026-12-24
issue: null
pr: null
---

# Ship an iteration whose branch was kept

When an iteration's last issue closes, the bridge marks it `shipped`: on the iteration's branch while
that branch exists, and through a `bot/ship/<reference>` pull request once it is gone. GitHub does
not delete a branch at the merge unless it is told to. When the shipping pull request was merged and
the branch kept, the bridge wrote `shipped` on a branch nobody would merge again, opened no pull
request, and the iteration stayed `active` on the base branch without a word. It happened to
`plugin/2026-12-24-1433-judge-the-file-itself`, the first one merged here without `--delete-branch`.

At the moment it ships an iteration, the bridge now asks whether the branch still holds work the base
branch does not have. When every commit it is ahead by is one of the bridge's own, recognised by the
`[bot] ` prefix it gives them, the iteration ships through the pull request, whose text says that the
branch is merged. The kept branch is not touched. An iteration already caught this way is repaired by
the next sync, with nothing to run.

A branch that holds anyone else's commit is written to as before. That covers issues closed by hand
before the merge, and also a branch merged by squash or rebase, whose commits never reach the base
branch: ccgh asks for `--merge`. Looking for a merged pull request instead was set aside, because the
one that validates an iteration comes from a branch of the same name.

Only shipping changes. A state mirrored later, when an issue of a shipped iteration is reopened, still
goes to the kept branch: a shipped iteration with an open task is not valid content on the base branch.
