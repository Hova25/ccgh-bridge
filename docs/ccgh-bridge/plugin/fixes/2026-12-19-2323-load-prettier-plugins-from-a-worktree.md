---
title: Load Prettier plugins from a worktree
date: 2026-12-19
issue: null
pr: null
---

# Load Prettier plugins from a worktree

Lifecycle work happens in worktrees under `../worktrees/`, which usually have no `node_modules`
of their own, so ccgh finds the host's Prettier in the clone's. Prettier, though, loads the
plugins its configuration names from its working directory, which was the worktree. A host whose
`.prettierrc` names a plugin, such as `prettier-plugin-tailwindcss`, therefore got
"could not format" for every file `init`, `promote` and `scaffold` wrote and for every file the
model wrote through the hook, each with Prettier's stack trace. The trial of the neutral
formatting iteration on a copy of a real host found it.

When Prettier comes from another directory's `node_modules` than the repository's, ccgh now runs
it from that directory, gives it the file by its absolute path in the worktree, which still
selects the worktree's configuration, and points `--ignore-path` at the worktree's `.gitignore`
and `.prettierignore`, which Prettier would otherwise read from the clone. A repository that holds
its own `node_modules`, and Biome, run as before. `Formatter` gains `home`, the directory whose
`node_modules` holds it. The README no longer describes the limit.
