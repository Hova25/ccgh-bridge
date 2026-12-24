---
title: Start Biome, TypeScript and Husky without the launchers Windows blocks
date: 2026-12-24
issue: null
pr: null
---

# Start Biome, TypeScript and Husky without the launchers Windows blocks

On Windows with Smart App Control on, a new worktree of this repository could not be worked in:
`bun install` failed on its `prepare` script, and `bun run lint` and `bun run typecheck` answered
`bun: unknown error`. Every commit was then refused, since the hooks run those commands, while the
same commands passed in the clone.

The scripts of `package.json` named the tools alone, as in `biome check`. On Windows that goes
through `node_modules/.bin/biome.exe`, a small launcher that Bun writes. It is the same for every
tool, it is not signed, and each install writes a new copy. Smart App Control asks Microsoft's cloud
about an unsigned program it has not judged, and blocks it when it gets no answer. For each of the
17 refusals of that morning, Windows' log says the question was wanted and never sent; why is not
known. The clone kept working, most likely because its launchers had been judged earlier. The tools
themselves passed: Bun links them to its cache, so they are files Windows had already seen.

The scripts now start each tool by the path of its entry, with Bun, which is signed:
`bun node_modules/typescript/bin/tsc`. `hooks/git/check-staged.ts` already did so for Biome. Smart
App Control stays on and still judges the tools, which are the same; a program nobody needs is no
longer started.

A test refuses a script that names a tool alone or a path that does not exist. The test that pins
`prepare` expects its new value.

The other ways that were compared, in a folder where Windows was refusing the launchers:

- `bun x --no-install biome` works, because Bun then does itself what the launcher would do. That is
  not something to rely on, and without `--no-install` a missing tool is downloaded by its bare name,
  which may be somebody else's package.
- `bun run --bun lint` still fails.
- Installing again fails the same way, on a new copy.

What remains: a new version of Biome, whose program is not signed either, is a file Windows has not
judged, and could be refused until it is. A repository that uses ccgh is not concerned when the
plugin is installed, because Claude Code runs no script then, but its own `check` commands go through
the same launchers when they name a tool alone.
