---
title: Warn when GitHub can rewrite a merge
date: 2026-12-29
issue: null
pr: null
---

# Warn when GitHub can rewrite a merge

ccgh merges every pull request with a merge commit, and the block it writes in `CLAUDE.md` says never
to squash and never to rebase-merge: both rewrite commits, which forces every branch stacked on the
merged one to be rebased. Nothing checked that the repository agrees. GitHub offers all three methods
on a new repository, so one set up by following `ccgh doctor` line by line still let anyone squash from
the pull request page, and the report said nothing of it.

`ccgh doctor` now reads the three merge methods. It is `ok` when only the merge commit is allowed. A
repository that allows squash or rebase is a `warn`, and so is one that refuses merge commits; each line
gives the command that changes it. When both apply, the line that allows merge commits comes first, so
that someone following the lines in order always keeps a way to merge.

The methods are read in the request that already read whether merged branches are deleted, so the doctor
asks GitHub nothing more. The note about those branches is unchanged.

There are two reasons for a `?`, and the text tells them apart. GitHub answers `null`, without an error,
to an account that cannot write to the repository: `cli/cli` answered so on 2026-12-29. Write access is
enough, admin is not needed: an account with only the former read the settings of this repository the
same day, and the [REST documentation](https://docs.github.com/en/rest/repos/repos#get-a-repository) asks
for permission to read and write contents. The other reason is that `gh` failed, or answered something
that is not these settings.

Right after a change, GitHub can answer with the setting as it was: on 2026-12-29 it gave the new value,
then the old one for about five seconds, then the new one again. The doctor repeats what it is told, so
a line that contradicts a change made a moment ago is worth asking for again.

A `?` never fails the command. A `warn` fails only `ccgh doctor --strict`, which can therefore start to
fail on a repository where it passed.
