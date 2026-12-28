---
title: Keep the tests from annotating the CI run
date: 2026-12-28
issue: null
pr: null
---

# Keep the tests from annotating the CI run

Every Linux run of this repository's CI carried ten annotations saying `check is missing from ccgh.json`,
although its `ccgh.json` has one. They came from the tests. They run `ccgh validate` in scratch repositories
that chose no checks, and the command inherited `GITHUB_ACTIONS=true` from the CI. There, `validate` writes
its warning as `::warning`, which GitHub shows on the run. A real warning would have been lost among them.

The preload every test file shares, `tests/temporary-directory.ts`, now removes `GITHUB_ACTIONS`, as it
already removes the git variables of a hook. No test had to change: the one that checks the annotation passes
the variable itself. `ccgh validate` is unchanged, so a repository that uses ccgh still gets its annotation.

Bun also reads that variable, to annotate the tests that fail. It reads it when it starts, before the preload
runs, so those annotations stay: tried with Bun 1.5.0 on 2026-12-28.

A test runs a suite with the preload and `GITHUB_ACTIONS=true`, and checks that the `ccgh validate` it starts
prints a plain warning. Only a run of the CI shows that no annotation is left.
