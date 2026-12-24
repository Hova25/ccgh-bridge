---
title: Read the names of staged files as they are, accents included
date: 2026-12-24
issue: null
pr: null
---

# Read the names of staged files as they are, accents included

With a staged file whose name holds an accent, such as `src/café.ts`, three of the hooks that guard
Claude's commits were wrong, on every system. Files of two iterations went into one commit, the
repository's `check` was not run on a code file, and a commit holding only content was refused.

git writes such a name between quotes and in octal, `"src/caf\303\251.ts"`, unless it is asked for
the names as they are. The hooks compared that text with paths and extensions, and nothing matched.
`ccgh require-a-home`, which CI runs, and the git hook that checks the staged content were already
asking for the real names.

- The hooks now ask git for them, with `-z`, which ends each name with a NUL. A name that holds a
  space at its start, a quote or a tab is read whole too.
- The bridge read the files a fix adds in the same way, and split them at every space. A repository
  whose content directory has a space or an accent in its name got no issue for its fixes. It now
  asks with `-z` as well. `BRIDGE_ARRIVING`, which no workflow sets, is still split at spaces.

The tests stage real files in a real repository and ask the three hooks. Those for a quote and a tab
run on Linux and macOS only, since Windows allows neither in a name. The two tests of the bridge that
pinned the old git command expect the new one.
