---
title: Give the minimum age in seconds
date: 2026-12-29
issue: null
pr: null
---

# Give the minimum age in seconds

`bunfig.toml` asked for `minimumReleaseAge = "7d"`, which Bun reads only since 1.4.4. An older Bun refuses the whole file and
runs no install. Dependabot has Bun 1.4.2: its first run after that line reached `main` failed, and it closed its pull
request for Biome, number 315, as no longer possible. No package could be updated.

The age is now 604800, the same seven days in seconds, which is how Bun documents it. It was tried with Bun 1.4.0, 1.4.2, 1.4.5
and 1.5.0: each installs from the lockfile, and 1.4.0, 1.4.2 and 1.5.0 were seen to refuse a version one day old.

- **1.4.0 is the oldest Bun that installs this repository** from its lockfile, with or without this line: the lockfile is
  in a format that 1.3.14 does not read.
- **The plugin was not affected.** Claude Code 2.1.318 copies `package.json` and the lockfile to a directory of its own and
  installs there, without `bunfig.toml`: a real installation from `main`, with Bun 1.4.2 alone, went through.
- **Nor was the action**, whose `v1` had not moved.

The line had been tried with one version of Bun only, the latest.
