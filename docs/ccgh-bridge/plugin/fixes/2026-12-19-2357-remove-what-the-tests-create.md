---
title: Remove what the tests create
date: 2026-12-19
issue: null
pr: null
---

# Remove what the tests create

The tests build their repositories under the system's temporary directory and never remove
them: one run of `src/format.test.ts` alone left 29 directories, and a developer's temporary
directory held 2,150 of them after a few days of work. Some hold junctions into the checkout's
`node_modules`, which dangle once the worktree is removed.

A preload, `tests/temporary-directory.ts`, named in `bunfig.toml`, gives each `bun test` run a
directory of its own: it points `TMPDIR`, `TEMP` and `TMP` there, so every test and every process
a test starts writes under it, and removes it once the run ends. `rmSync` removes a junction
without entering it, so what a junction points to is never touched; a test proves both on a real
`bun test` run. No test changed: they still call `tmpdir()`.

A run that is killed before its end still leaves its one directory behind, and the directories
left by earlier runs stay where they are.
