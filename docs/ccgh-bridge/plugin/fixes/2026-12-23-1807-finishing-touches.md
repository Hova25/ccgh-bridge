---
title: Declare superpowers, verify on every system, guard an exit status
date: 2026-12-23
issue: null
pr: null
---

# Declare superpowers, verify on every system, guard an exit status

Three small gaps were left at the end of the overhaul's first part. `/ccgh:open-iteration` told
Claude to use `superpowers:brainstorming`, a skill of another plugin that nothing installs and no
document named, so without it nobody was sure to be questioned before a specification was
written. CI ran `bun run verify` on Linux only, while the hooks and the `ccgh` command run on the
machine of whoever uses the plugin. And the bridge read the exit status of a failed comparison
through a cast, so a throw that was not an object was replaced by a `TypeError` of the cast's own.

What changed:

- The README lists superpowers among the requirements, as recommended, with the command that
  installs it, and the skill says what to do without it: ask the questions oneself, one at a time.
  It is not a dependency. A test finds every skill of another plugin the skills name and refuses
  one the README does not list.
- A `verify` workflow runs `bun run verify` on Windows and macOS, on pull requests and on `main`.
  It is a file of its own because `ccgh init` rewrites `ccgh-validate.yml`, and a matrix there
  would reach every repository that uses ccgh. `validate`, on Linux, stays the check a ruleset
  requires.
- `hasExitStatus`, in `src/errors.ts`, replaces the cast. It accepts only an `Error` that carries
  a number, so a command that could not start, whose status is `null`, is passed on as it was
  thrown.

What the overhaul taught was kept in notes outside the repository, where the next person would not
find it. Each lesson now stands where it is needed, with what made it one:

- The lifecycle block of `CLAUDE.md`, through its template, asks for `git commit` in a command of
  its own, and the skills' command blocks no longer put it beside `git add`: a hook that reads an
  empty index lets the commit through. A consumer receives it by running `ccgh init` again.
- `open-fix` and `ship-iteration` hand over a merge with `--match-head-commit`, as
  `validate-iteration` already did: the bridge rewrote the head of #240 after it had been judged.
- `ship-iteration` and `validate-iteration` pass the body with `--body-file`, read back first: #238
  was opened with the body of an earlier pull request.
- `launch-iteration` has the worktree leave a task's branch before the merge that deletes it: `gh`
  removed the iteration's worktree along with the branch of #194, then of #235.
- `open-iteration` keeps what superpowers produces inside the iteration: the first repository to
  try ccgh went on under `docs/superpowers/` and left the lifecycle.
- This repository's `CLAUDE.md` says to write a release's notes for its consumers, to try the npm,
  pnpm and Yarn steps in a throwaway repository when they change, and to start a repair with a
  failing test.
