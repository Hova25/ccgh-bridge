---
title: Start test processes without git variables
date: 2026-12-21
issue: null
pr: null
---

# Start test processes without git variables

The suite failed under the pre-push hook while it passed when run by hand: `hooks/run.test.ts`
saw a hook allow a commit on `main` that it refuses. Git exports `GIT_DIR` to the hook, pointing
at the repository being pushed. The test preload removes every `GIT_*` from `process.env` and
sets `GIT_CONFIG_GLOBAL` to an empty file, but `Bun.spawn` and `Bun.spawnSync` without an
explicit `env` hand the child the environment the process started with, ignoring both: a probe
deleting a variable from `process.env` still found it in the child. The hook started by the test
inherited `GIT_DIR`, read the branch of the pushed repository instead of its scratch one, and
let the commit through. The same calls also gave their children the developer's own global git
configuration. `node:child_process` and `Bun.$` honour `process.env`, so the git commands the
tests run through `execFileSync` were never affected. It went unseen until the clone's git hooks
were turned on, the first time the suite ran inside one.

Every test now starts its processes through `tests/processes.ts`, whose `spawn` and `spawnSync`
always pass an explicit environment: the one given, or `process.env`, without any `GIT_*`
variable but the preload's `GIT_CONFIG_GLOBAL`. `tests/processes.test.ts` checks what a child
receives, reruns the hook test with a `GIT_DIR` set as the pre-push hook sets it, which failed
before the change, and refuses a test file that calls Bun's spawn API directly. The preload is
unchanged. Production code keeps inheriting its environment on purpose: its only `Bun.spawn`,
in `src/commands/docs.ts`, already passes an explicit one built from `process.env`, and nothing
there removes a git variable.
