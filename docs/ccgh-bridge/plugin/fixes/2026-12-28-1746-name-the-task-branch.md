---
title: Name the branch of a task and say what its pull request carries
date: 2026-12-28
issue: null
pr: null
---

# Name the branch of a task and say what its pull request carries

`/ccgh:launch-iteration` ends by handing over the first task, and left out two things the rest of the
lifecycle depends on.

**The name of its branch.** In the end-to-end trial of 1.7.0, Claude proposed
`<domain>/<iteration>/01-<slug>`. Git refuses that name on every system: a branch cannot stand under
`<domain>/<iteration>` while the iteration's own branch has that name. The step now gives the two commands:
pull the bridge's commit, then `git switch -c task/<nn>-<slug>`, the name of the task's file without `.md`.

**What its pull request carries.** No skill said that it goes into the iteration's branch, nor that its body
needs `Closes #<issue>`. The bridge finds the task by that line when the pull request is merged. Without it
the task keeps `pr: null`, and `/ccgh:ship-iteration` stops. Found by reading the bridge while repairing the
name; it was not seen to happen. The skill now has a section on it, which also takes in the warning about
`--delete-branch` that stood in the last step.

Neither rule is new. The commit hook already accepts code on `task/<nn>-<slug>` and names that form when it
refuses another branch, the bridge has always read that line, and the tasks of this repository follow both.
Only the skill was silent. Nothing in the bridge reads the name of a task's branch, so a task opened under
another name is not affected.

The tests read the skill. They run the commands of the step in an iteration's worktree the bridge has just
pushed to, and check that the branch starts from the bridge's commit and that the commit hook accepts code
there. They hand the line of the body to the function the bridge uses, and check that it finds the task.
