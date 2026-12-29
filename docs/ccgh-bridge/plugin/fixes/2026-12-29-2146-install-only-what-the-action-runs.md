---
title: Install only what the action runs
date: 2026-12-29
issue: null
pr: null
---

# Install only what the action runs

The action installed all of this repository's packages in the CI of every project that uses it: Biome, TypeScript, Prettier,
Husky and secretlint came along, and no command of the action runs any of them. It now installs with `--production
--ignore-scripts`. On Linux that is 218 packages instead of 250, and 285 MB instead of 470.

- **Both options go together.** `--production` leaves Husky out, and the `prepare` script, which starts Husky, then fails the
  install. `--ignore-scripts` keeps that script from running, so the action no longer has to set `HUSKY`.
- **No time is gained**: on GitHub's Linux the whole install took about a second.
- **Astro stays**, although only `docs` uses it. Without it, 21 packages would be left, but `docs` would need an install of
  its own.

Tried on Linux with Bun 1.5.0, in a container: `validate` passes, `docs --build` builds the site, and the bridge's tests pass
with these packages alone. A full install made afterwards in the same directory, as this repository's `ccgh-validate` does,
brings the missing ones back.
