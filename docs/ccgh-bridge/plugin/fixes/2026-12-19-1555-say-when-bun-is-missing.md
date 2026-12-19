---
title: Say at session start when Bun is missing and no hook can run
date: 2026-12-19
issue: null
pr: null
---

# Say at session start when Bun is missing and no hook can run

Every hook the plugin registers is `bun …/hooks/run.ts <rule>`. When Bun cannot be found, each
of them fails to start, and Claude Code treats a hook that exits with anything but 0 or 2 as a
non-blocking error: the tool call goes ahead, and at most a `hook failed` notice shows the shell's
error, which says neither that every guard is off nor how to bring them back. A
user without Bun, or with Bun installed after Claude Code was started, therefore works with no
refusal of commits on the default branch, no home required for a change and no protected
generated fields, while believing all of them are on. It happened on the machine this was
found on: Bun was installed, but the running application had been started before it reached the
PATH, and every hook failed with `'bun' is not recognized`.

A `SessionStart` hook now runs `hooks/require-bun.sh`, plain `sh` so that it runs precisely when
Bun does not. When `bun` is on the PATH it prints nothing. Otherwise it answers with a
`systemMessage`, which Claude Code shows the user, and an `additionalContext`, which tells Claude
that no guard is enforced and that it must say so and follow the rules itself. The message tells
apart the two causes: Bun missing, with the install command for Windows, macOS and Linux, and Bun
present in `~/.bun/bin` but absent from the PATH the application was started with, which a new
terminal or a full restart of the desktop app usually cures, and adding `~/.bun/bin` to the PATH
otherwise. Commands are set between backquotes, so that a user who copies one does not take the
sentence's punctuation with it. It runs at `startup`, `resume` and `clear`, not after `compact`,
where it would only repeat itself.

A Bun installed elsewhere than `~/.bun/bin` (`BUN_INSTALL`, scoop, winget, npm) gets the install
message, which still asks for the new start it needs.

Claude Code runs a hook command in Git Bash on Windows and in `sh` elsewhere, and only falls back
to PowerShell on a Windows machine without Git Bash. There this check fails like every other hook
of the plugin, whose commands assume a POSIX shell too; that case is left to the study of shipping
the plugin without Bun.
