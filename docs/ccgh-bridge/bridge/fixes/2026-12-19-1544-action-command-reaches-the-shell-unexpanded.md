---
title: Hand the action's command to bash as words, never as code
date: 2026-12-19
issue: null
pr: null
---

# Hand the action's command to bash as words, never as code

The composite action ran `${{ github.action_path }}/bin/ccgh ${{ inputs.command }}`. GitHub
pastes an expression into the script before bash reads it, so whatever the command held was
read as shell code. `ccgh-validate` builds that command from the pull request itself — the
target branch and the name of every changed file — which meant a file named
`a$(touch PWNED).ts` ran `touch PWNED` on the runner, and a command spread over two lines ran
its second line as a command of its own. Under the `pull_request` trigger the author of a pull
request can already change the workflow, so the hole grants nothing they lacked today; it
becomes a real escalation the day a workflow passes untrusted text under a trigger that runs
with the base repository's permissions, and every caller of the action inherits it.

The command now reaches the step as the `CCGH_COMMAND` variable, and the script splits it with
globbing turned off: bash yields the command's words and performs no substitution and no
expansion. The action's own path comes from `GITHUB_ACTION_PATH`, which the runner sets, so
no expression is left inside a `run:` at all. A consumer pinned to `v1` is protected once the
tag moves, without re-running `ccgh init`.

Two things a caller could once rely on are gone with it: quotes no longer group words, so
`--message "a b"` arrives as two words with their quote marks, and a glob such as `*.md` arrives
as written instead of expanded. No workflow `ccgh init` writes passes either.

The tests replay the step the way the runner does — expressions pasted in, then bash — against
a stand-in for `bin/ccgh` that prints what it received. On Windows they use the bash that Git
for Windows ships, because the first `bash` on the PATH is often the WSL launcher; it is found by
searching upward from wherever `git` resolves, which is `Git\cmd` from PowerShell but
`Git\ucrt64\bin` or `Git\mingw64\bin` from Git Bash.

A file name containing a space is still split in two: the action receives one string and has
no way to tell where a name ends. The fix that follows has `ccgh require-a-home` read the
changed files itself, so that no file name travels through the command at all.
