---
title: Judge a call from a deleted directory
date: 2026-12-28
issue: 371
pr: 370
---

# Judge a call from a deleted directory

When the directory a session works in was deleted, a worktree removed after its merge for instance, the hooks
refused every command, `ls` and the `cd` that leaves the directory included, with
`hook failed in enforce-language, refuse-bash-writes-to-content: no repository above …`. The session could do
nothing more. The same happened in any directory that is not in a repository.

A call whose directory is in no repository is now judged from the one the session was opened in, which Claude Code
gives as `CLAUDE_PROJECT_DIR`, with every rule. When that one is in no repository either, the call is refused with
a message that says what may have happened and to open a new session in the clone. `hooks/judged-from.ts` holds the
choice.

What does not change:

- A call from a directory in a repository is judged there.
- A command that commits is judged where it commits, never from the session's repository: a commit from a deleted
  directory is still refused.
- A rule that cannot be asked, because `ccgh.json` cannot be read for instance, still refuses.

An error never changes who judges. The session's repository is asked only when the directory no longer exists, or
when no `.git` is found above it and git itself says that it is in no repository. Any other answer, git missing
included, refuses the call. Both are needed: git says `not a git repository` of a damaged one too, whose `HEAD` is
lost, and that one is still judged by its own settings.

A session opened in the deleted directory itself stays blocked, since both directories are the same. It now says
so.

Tried on 2026-12-28 on Windows 11, in real sessions of Claude Code 2.1.318 in throwaway repositories, with the hooks
of 1.8.0 and with these:

| Session opened in | Its directory, then | With 1.8.0 | With this fix |
| --- | --- | --- | --- |
| the clone, then `cd` into the worktree | emptied | `ls` and `cd` refused | both run, and the session is back in the clone |
| the clone, then `cd` into the worktree | gone | `ls` and `cd` refused | both run, and the session is back in the clone |
| the worktree | emptied | everything refused | everything refused, with the new message |

- `git worktree remove`, run from the worktree, empties the directory and fails to delete it, with
  `Permission denied`: Windows keeps a directory a process works in.
- Claude Code sends the deleted directory as `cwd`, gone or emptied. The hook itself starts in the emptied directory,
  and in the project's root when the directory is gone, as the documentation says.
- The documentation of hooks and of worktrees, read the same day at `code.claude.com/docs/en/hooks` and
  `code.claude.com/docs/en/worktrees`, says that `CLAUDE_PROJECT_DIR` is the directory the session started in, and
  that entering a worktree later does not change it. The trial showed the same.

The trial was not made on macOS or Linux, nor in the desktop app; there the tests alone cover the rule.
