---
title: Leave files outside the repository
date: 2027-01-01
issue: null
pr: null
---

# Leave files outside the repository

`language.refuse` lists the words a repository keeps out of its prose. The Claude hook that refuses them judged every `Write` and
`Edit` on its text alone, without looking at where the file is: in a session opened in such a repository, a letter in French
written among someone's own documents, in no repository at all, was refused.

The hook now lets a file through when no repository holds it. Everything else is judged as before:

- a file of the repository or of one of its worktrees, by whatever path: one with `..`, or a link that comes back into it;
- a path the disk cannot follow, such as a link to a directory that is gone, or two links that lead to each other: it may lead
  into the repository, so its words are refused;
- a file of another repository, which is judged by the `ccgh.json` of that one;
- the message of a commit.

A link inside the repository that leads out of it is still judged, since the repository holds the file under that name. The other
rules on `Write` and `Edit` do not change.

The tests go through the hook as Claude Code starts it, on real repositories, a real worktree and real links to directories.
