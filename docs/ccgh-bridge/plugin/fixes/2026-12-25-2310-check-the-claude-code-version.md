---
title: Check the Claude Code version
date: 2026-12-25
issue: null
pr: null
---

# Check the Claude Code version

ccgh asks Claude Code to refuse a call its hook could not judge, with a field Claude Code knows from
2.1.295 on. On an older one, a hook that crashes lets the call go ahead, as it did before, and
nothing tells the person that their guards are weaker than the README says.

`ccgh doctor` now asks `claude --version`. An older version is a `warn`, which says what it costs and
how to update; no answer, or one that is not a version, is a `?`. A `claude` that hangs is given up on
after ten seconds, and nothing it does stops the rest of the report.

It asks the `claude` on the PATH, the one a terminal starts. The desktop app brings its own, which can
be newer or older and which no command can ask, so the report names the one it speaks of.

The minimum is written once, in `src/claude-code.ts`, and a test holds the README to it. It was read
in [the documentation of hooks](https://code.claude.com/docs/en/hooks) on 2026-12-25.
