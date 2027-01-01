---
title: Keep the worktree when merging
date: 2027-01-01
issue: null
pr: null
---

# Keep the worktree when merging

`/ccgh:open-fix` and `/ccgh:ship-iteration` end by giving `gh pr merge … --delete-branch`, without saying where to run it. Run from
the clone, `gh` also removes the worktree that has the merged branch checked out, even when a session stands in it. On Windows it can
leave half of it: git takes the worktree off its list, then stops at the first path that is too long, with `Filename too long`, and the
directory stays. A project that uses ccgh reported it twice, on 2026-12-29 and 2027-01-01.

**The merge now names the repository**, with `-R <owner>/<repo>`. `gh` then deletes the branch on GitHub and touches nothing on the
machine, wherever it is run. Read in the source of `gh` 2.102.0: `CanDeleteLocalBranch` is false as soon as that option is given
(`pkg/cmd/pr/merge/merge.go`). The same project merged two fixes that way from its clone, and both worktrees stayed. No merge was made
to try it here.

**Both skills then say how to remove the worktree**, since nothing does it any more: from the clone, once the pull request is merged
and no session stands in the worktree, with `git -c core.longpaths=true worktree remove`, then `git branch -d`. That option was tried
on Windows with git 2.56.0 and a path of 335 characters: without it the removal stopped halfway, with it nothing was left.

`/ccgh:validate-iteration` gives the same command without `-R` and does not change: it says to run it from the iteration's worktree,
where `gh` leaves everything in place, and why (`2026-12-27-2250-keep-the-worktree`). `/ccgh:launch-iteration` gives no command for
the merge of a task, and already warns about the worktree.

The tests read both skills: the merge has to name the repository, and the commands that follow are run in a clone whose worktree holds
a path that long.
