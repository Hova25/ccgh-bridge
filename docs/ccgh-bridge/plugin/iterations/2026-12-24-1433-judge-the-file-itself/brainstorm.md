---
title: Judge the file itself
date: 2026-12-24
participants:
  - tropi83
  - claude
---

# Judge the file itself

## What prompted this

A review of what behaves differently on Linux, macOS and Windows, asked for after two repairs of
that kind. It found that the hooks that watch `Write` and `Edit` judge the path they are given, from
the session's directory, rather than the file that is about to change. The guards then stay silent
where they exist to speak, which is worse than having none, because they are believed.

## What was measured

On 2026-12-24, on Windows, by running the rules on a clone with a worktree beside it:

- **From a session open in the clone, a change to `hooks/` or `.claude/` in a worktree is not asked
  about.** `require-decision-notice` makes the path relative to the session's repository, gets
  `../worktrees/fix-x/hooks/run.ts`, and recognises nothing. Every iteration and every fix is
  written in such a worktree. Only `CLAUDE.md`, which is matched anywhere, was asked about.
- **In a worktree kept under `.claude/worktrees/`, the opposite happens:** every ordinary file is
  taken for a change to the harness, since its path starts with `.claude/`.
- **The content directory under another name is not recognised.** `Notes/` for `notes/`, a link to
  it, or the short name Windows keeps (`HANDBO~1`) let a generated field be written by hand. The
  file that changes is the same one.
- **`hooks/format.ts` already looks for the repository that holds the file**, and has none of this.

## Decision: settle it once, at the entry point

- **In each rule.** Three rules read a path today, and each would carry the same care. The next rule
  would forget it. Rejected.
- **At the entry point, `hooks/run.ts`.** It already turns backslashes into slashes for every rule.
  It would also find the repository that holds the file and the name the disk gives it, so that the
  rules stay comparisons of text and do not change. Chosen. It also suits the work that comes next,
  one process for all the hooks, where this will be done once per write.

## Decision: ask the disk for the name

- **Compare without regard to capitals.** Wrong on Linux, where `Notes` and `notes` are two
  directories, and blind to links and short names. Rejected for files.
- **Compare the identity of directories**, device and file number. Right in the nine cases tried,
  but every rule would have to ask it instead of comparing text, and some network disks give no
  number. Rejected.
- **Ask the system for the real path**, `realpathSync.native`. Right in the same nine cases, and it
  gives a text the rules can compare. Chosen. What a file not there yet will be called is only known
  from the name it was given, so the part of the path that exists is asked about and the rest kept.

## Decision: keep every name, not only the real one

Found after the launch, before any code was written, by trying the first design on Linux. It kept only
the real path, and lost what the guards see today: with `CLAUDE.md` a link to `AGENTS.md`, or
`.claude`, `skills` or `package.json` a link to another name, the question was no longer asked. Such
links are common on Linux and macOS.

- **Only the real name.** Misses the four cases above. Rejected.
- **Only the name given.** What is done today, and blind to a link that leads into the harness or
  the content. Rejected.
- **Every name, and the first one that is refused or asked about decides.** Right in the eighteen
  cases tried on Linux. Chosen. The price is a second look for a file that has two names, and a
  question or a refusal when either name calls for it, which is the side a guard should err on.

## Decision: a command stays text

`refuse-bash-writes-to-content` reads a shell command, not a path, and cannot ask the disk about
every word of it. It ignores capitals on every system. The price is on a disk that tells them apart:
a write to a directory named like the content but for its capitals is refused. The same goes for the
names `require-decision-notice` looks for, where the price is a question.

## Accepted: more questions

Asking before `hooks/`, `skills/` or `.claude/` change was always the rule; it did not work in
worktrees. Once it does, working on the plugin itself asks at each such write. That is the rule as it
was decided, and this iteration does not soften it.

## Not settled here

- Whether one answer could cover a whole task that changes the hooks, rather than each write. It
  needs a place to remember the answer, and belongs with the work on a single process.
- A write made by a script, such as `python edit.py`, which no hook that reads commands can see.
- A broken `ccgh.json`: every rule that reads it refuses the write, the one that would repair it
  included. It was so before, and is worth its own fix.
