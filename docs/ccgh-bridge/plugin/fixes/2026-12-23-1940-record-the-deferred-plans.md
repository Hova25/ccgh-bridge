---
title: Record the plans of the deferred work, one note each
date: 2026-12-23
issue: 264
pr: 263
---

# Record the plans of the deferred work, one note each

Decision 002 gives one sentence to each piece of work it defers. The reasoning behind them, what was
considered, what was measured and what was left open, existed only in conversations and in a file
outside the repository, so a team resuming the work would have had to start again.

Each piece now has a note in the domain that owns it, and decision 002 points to them:

- `plugin/guide/a-mode-for-a-new-project.md`
- `plugin/guide/a-light-plugin.md`
- `plugin/guide/several-agents.md`
- `bridge/guide/the-plan-in-github.md`, which decides nothing: it gives the present state, what is
  missing and the questions to answer.

They are guide pages rather than decisions, because a decision record is either accepted or
superseded and none of this has been brainstormed; and rather than draft iterations, which the board
would show as begun. What each says of the repository was checked against it on 2026-12-23, and two
limits set by others come from their documentation: the workflow's token cannot reach a GitHub
project, and Claude Code ignores the hooks of an agent that a plugin ships. Only documentation
changes.
