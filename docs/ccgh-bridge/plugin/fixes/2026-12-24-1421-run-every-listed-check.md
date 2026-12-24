---
title: Run every listed check whole, or refuse the commit and say why
date: 2026-12-24
issue: null
pr: null
---

# Run every listed check whole, or refuse the commit and say why

A repository that listed `"check": ["bun run lint && bun test"]` in `ccgh.json` never had its tests
run before Claude's commits, and nothing said so: the commit went through as soon as the lint passed.
The hook starts each command without a shell and split it at every space, so `&&`, `bun` and `test`
were handed to the lint script as arguments. `;`, `|` and a line break did the same, on every system.
Quotes were handed over too: `eslint "src/**/*.ts"` failed when it should have passed, and
`bun -e "process.exit(1)"` passed when it should have failed.

Commands are still started without a shell, but read more carefully:

- Quotes keep words together, and several blanks count as one.
- An operator that only a shell can act on, outside quotes, refuses the commit with the reason and
  what to write instead: one command per entry, or a script that runs them. So does an open quote or
  an empty command. The other commands of the list still run.
- Nothing else has a meaning. A backslash stays a path separator for Windows, and a pattern such as
  `src/**/*.ts` reaches the tool that expands it.

A repository that lists such a command will see its next commit refused. That is the point: part of
its check was not running.

Two other ways were tried and dropped. Bun's own shell, `bun exec`, expands patterns itself and eats
the backslashes of a Windows path. The reader the other hooks use for Claude's commands also eats
them, and takes the parentheses of `process.exit(1)` for a subshell.

What remains: `$NAME` and `$(…)` are handed over as text, as before.
