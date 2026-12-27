---
title: Keep the iteration's worktree when it is validated
date: 2026-12-27
issue: null
pr: null
---

# Keep the iteration's worktree when it is validated

The last step of `/ccgh:validate-iteration` removed the iteration's worktree and cut a new one at the
same path. The session usually stands in that worktree, since it is where the iteration was written. On
Windows, git cannot delete a directory in use: it emptied it, took it off its list, then failed with
`Permission denied`. The session was left in an empty directory outside any repository, and the hooks,
which refuse what they cannot judge, refused every command, `cd` included. Only a new session got out
of it. It happened in the end-to-end trial of 1.7.0.

The step was wrong elsewhere too. It began with `git switch` to the base branch, which git refuses in a
worktree while the clone has that branch checked out, as this lifecycle asks it to.

The worktree now stays. The pull request is merged from it, and its branch is then moved forward to the
updated base with `git merge --ff-only`, which gives the branch a new worktree would have had. Git refuses
that move when the branch holds a commit the pull request did not carry, so nothing is lost. The clone is
not touched, and the packages installed in the worktree remain.

The merge has to be run from the worktree because of what `gh pr merge --delete-branch` does there: it
deletes the branch on GitHub, leaves the worktree and its branch alone, and suggests removing both. Run
from elsewhere, it removes the worktree itself. Read in the source of `gh` 2.102.0 on 2026-12-27; what an
older `gh` does there was not checked.

A test reads the commands of that step in the skill and runs them in a worktree whose branch was merged
and deleted on the remote. The hooks are unchanged: they still refuse a session left outside any
repository, however it got there.
