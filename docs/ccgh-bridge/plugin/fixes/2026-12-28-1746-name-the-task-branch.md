---
title: Name the task branch
date: 2026-12-28
issue: null
pr: null
---

# Name the task branch

`/ccgh:launch-iteration` ends by handing over the branch of the first task, and never said how to name it.
In the end-to-end trial of 1.7.0, Claude proposed `<domain>/<iteration>/01-<slug>`. Git refuses that name
on every system: a branch cannot stand under `<domain>/<iteration>` while the iteration's own branch has
that name.

The step now gives the two commands: pull the bridge's commit, then `git switch -c task/<nn>-<slug>`, the
name of the task's file without `.md`. It says why the other name fails.

The name is not new. The commit hook already accepts code on `task/<nn>-<slug>` and names that form when it
refuses another branch, and the tasks of this repository use it. Only the skill was silent. Nothing in the
bridge reads the branch of a task, so a task opened under another name is not affected.

A test reads the commands of that step in the skill and runs them in an iteration's worktree the bridge has
just pushed to. It checks that the branch starts from the bridge's commit, and that the commit hook accepts
code there.
