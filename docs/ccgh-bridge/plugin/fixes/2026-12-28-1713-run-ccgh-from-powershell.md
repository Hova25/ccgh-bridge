---
title: Run ccgh from PowerShell
date: 2026-12-28
issue: null
pr: null
---

# Run ccgh from PowerShell

On Windows, `ccgh` typed in Claude's PowerShell tool ran nothing. A window asked which program should open
the file, and PowerShell answered 0 with no output, so the failure looked like a success. The command is
the file `bin/ccgh`, without an extension: Git Bash reads its first line and starts Bun, PowerShell hands
it to Windows, which knows no program for it.

`bin/ccgh.ps1` now stands beside it. PowerShell finds it by the same bare name, and it starts Bun on
`bin/ccgh` with the arguments it was given. Git Bash still takes the file without an extension.

A `.cmd` was tried first and rejected. `cmd` reads the arguments a second time: with one, `ccgh 'a|b'` ran
`b` as a command, which no hook could have seen, since they read a quoted text there. The script hands over
`|`, `&`, `^` and `%OS%` as they were typed.

When Bun is missing, PowerShell prints its own error and leaves the last exit code alone, which made the
script answer 0. It sets 127 beforehand, the code a POSIX shell gives a command it does not find.

A script obeys the execution policy. Claude Code 2.1.318 lifts it for the PowerShell it starts, seen on
2026-12-28. Where a company enforces a policy that refuses unsigned scripts, PowerShell is expected to
refuse this one with an error; that was not tried. `ccgh` still runs from Git Bash there.

The tests run the command through Windows PowerShell 5.1, on Windows only. They stop before the window
would open, so that a failure opens none. PowerShell 7 was not tried, nor PowerShell on Linux or macOS.
