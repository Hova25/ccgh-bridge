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
