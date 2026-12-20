---
title: Correct the launch wording
date: 2026-12-20
issue: null
pr: null
---

# Correct the launch wording

`/ccgh:launch-iteration` described a launch that no longer happens. It said the promotion was
committed and pushed on its own, by a `documentation-to-github` workflow, while `ccgh promote`
only writes the specification and the workflow is `ccgh-push`: a model following it waited
for issues that a push nobody made would have created. It spoke of a pull request to merge
that a launch never opens, and its last step, copied from another skill, spoke of a merge. It
and `/ccgh:open-fix` still said `ccgh init` came from "the iteration that builds the bridge".
Nothing said what a commit the bridge pushes with `GITHUB_TOKEN` does not trigger, which is
why the last commit of every fix pull request shows red.

The launch skill now commits and pushes the promotion itself, names `ccgh-push`, says the
issues close with the shipping pull request, and says the bridge's commit starts no run. The
open-fix skill says why its pull request's last commit shows red. The README records what was
measured on 2026-12-20: a bridge commit on a branch with no open pull request starts nothing;
on one with an open pull request, its runs wait for approval and end as failures with no job
when the pull request closes (run 50557175198 changed state one second after #187 merged);
when a person opens the pull request afterwards, its runs are theirs and run as usual, as on
#198 and #199. Item 7 of decision 002 is marked done. Tests in `tests/plugin.test.ts` pin the
launch's commit and push, the workflow's name, the stale phrase in every skill, and the README
paragraph.
