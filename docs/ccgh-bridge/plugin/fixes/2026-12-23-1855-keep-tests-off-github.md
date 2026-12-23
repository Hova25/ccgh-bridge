---
title: Give the init tests GitHub's answer instead of asking gh
date: 2026-12-23
issue: null
pr: null
---

# Give the init tests GitHub's answer instead of asking gh

Two tests of `ccgh init` started the real `gh`: a clone that does not name its default branch makes
`init` ask GitHub. Their result then depended on a program and a network outside the repository.
On the first Windows run of the `verify` workflow, the test "refuses, writing nothing, when it
cannot tell the default branch" passed its five seconds and was stopped; on a second run of the
same commit it succeeded in 4.7 seconds, close enough to fail again any day. A stand-in for `gh`
that blocks gives the same failure and the same output. Why the test takes that long on that runner
is not known; signed out, `gh` answers in 0.14 seconds on a Windows desktop.

`run` in `src/commands/init.ts` now takes the way it runs that command, `shell`, as it already takes
the doctor, with the real one by default: nothing changes for whoever runs `ccgh init`. The two
tests give it the answer of a `gh` that is signed out, and check what they checked before. A third
covers what nothing did: `init` adopting from the branch GitHub names.

The whole suite was run with a stand-in that records its calls: those two tests were the only ones
to reach `gh`, and the `init` tests no longer do.
