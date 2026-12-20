---
title: Validate ccgh.json, read error messages in one place, move to TypeScript 7.1.2
date: 2026-12-20
issue: null
pr: null
---

# Validate ccgh.json, read error messages in one place, move to TypeScript 7.1.2

`ccgh.json` was cast to its type without being checked, so a value of the wrong type went
unnoticed until it misbehaved somewhere else. Two cases:

- `"content": 5` made the content root fall back to the default directory in silence, so the
  checks ran against a directory the repository never named.
- `"check": "bun run lint"` reached the commit hook as a string where it expected a list.

Only `format` and `base` were checked, each in its own way. Separately, sixteen places read an
error's message with `(error as Error).message`, which prints `undefined` when what was thrown
is not an `Error`. TypeScript was at 7.0.2 while 7.1.2 is the stable release.

`ccgh.json` is now parsed once, through a zod schema in `src/configuration-file.ts`, by both
`configuration()` and `contentRoot()`. A value of the wrong type is refused with a message that
names each key at fault, such as `ccgh.json: site must be a string; format must be true or
false`. Every shape ccgh, the README and this repository have written is read as before, and a
test pins them. Unknown keys are still kept. The existing message for `format` is unchanged,
so its tests did not move.

`messageOf` in `src/errors.ts` now reads every error message, and a test refuses the cast
anywhere in `src` and `hooks`.

TypeScript is at 7.1.2: `package.json` and the TypeScript entries of `bun.lock`, nothing else.
`bun run verify` passes, and `tsc` still refuses a planted type error.

`bridge.ts`, `format.ts` and `init.ts` are deliberately not split: that waits for the rework.
