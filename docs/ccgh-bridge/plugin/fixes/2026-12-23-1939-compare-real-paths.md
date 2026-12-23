---
title: Compare real paths in the test of the check's directory
date: 2026-12-23
issue: null
pr: null
---

# Compare real paths in the test of the check's directory

On macOS, the test "runs each command as written, in the repository's root, with nothing appended"
of `hooks/shell.test.ts` failed while the code it covers was right. macOS keeps its temporary
directory under `/var`, a link to `/private/var`, and a process started there names the place the
link leads to. The test compared the two spellings of one directory as text. The first macOS run of
the `verify` workflow showed it: 817 tests passed and this one failed.

The test now resolves both paths before comparing them, and checks the number of arguments on its
own. It still fails when the command runs where the session is rather than in the repository's
root, and when something is appended to it; both were tried by breaking the code.

The cause was reproduced on Linux behind a link of the same kind. The macOS run itself comes with
the pull request that adds the `verify` workflow.
