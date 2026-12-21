---
title: Stop rewriting an open ship pull request
date: 2026-12-21
issue: null
pr: null
---

# Stop rewriting an open ship pull request

Once an iteration's branch is deleted, the bridge writes its last changes, the `shipped` status
among them, on a `bot/ship/<reference>` branch rebuilt from the base branch, and opens a pull
request from it. Every run rebuilt that branch and force-pushed it before looking for an open
pull request, and every run stamps `synced_at` anew, so until the pull request merged each sync
and each nightly reconcile replaced its head with a commit identical but for that timestamp. On
#240 the reconcile moved the head from `272ec85` to `9e2ad52` while it was being merged:
`gh pr merge --match-head-commit` refused, and the new commit's runs, pushed with
`GITHUB_TOKEN` onto a branch whose pull request is open, waited for approval again.

When a ship pull request is already open, `commitToIterationBranch` now fetches its branch and
compares the files it just wrote with `git diff --name-only -I '^ *synced_at:'`; when nothing
but `synced_at` differs, it pushes nothing and reports no commit. Any other difference, a task
reopened for instance, is force-pushed as before, and without an open pull request nothing
changes. The comparison is limited to the files the run wrote, so a base branch that moved
elsewhere does not count as a change. `synced_at` itself is untouched: it is still stamped on
every run, and the staleness check that reads it on the base branch works as it did. `-I`
needs git 2.30 or later.
