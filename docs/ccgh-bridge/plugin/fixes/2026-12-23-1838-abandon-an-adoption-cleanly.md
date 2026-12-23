---
title: Leave nothing behind when an adoption fails, and say when the path is too long
date: 2026-12-23
issue: null
pr: null
---

# Leave nothing behind when an adoption fails, and say when the path is too long

`ccgh init` adopts a repository on a branch and in a worktree of its own, and removes both when it
fails. It did so only when `git worktree remove` agreed. On Windows, when the path of the clone made
the adoption's files exceed the 260 characters git can open, the worktree stayed; when
`git worktree add` itself failed, for instance on a `post-checkout` hook, the error was thrown raw
and the branch and the worktree stayed too.

Worse, at some lengths the adoption was reported as done while it was not: `git add -A` skips a
directory whose path is too long with a warning and exits 0, so the commit held the workflows but
neither the brainstorm, the specification nor the task. Measured on Windows by the length of the
directory that holds the clone: 120 characters adopts, 135 and 150 fail, 158 to 172 report an
incomplete adoption as done, 180 fails when the worktree is made.

What changed:

- Making the worktree is inside what a failure undoes. The removal asks git with `--force` twice,
  which a locked worktree needs, deletes the files itself when git cannot, then has git forget the
  worktree, and deletes the branch. The `worktrees` directory goes too when this run created it and
  it is empty. What still could not be removed is named rather than left unsaid.
- An adoption is done only once git has recorded every file of it. This also refuses a repository
  whose `.gitignore` excludes part of the content directory, which used to pass in silence.
- A path that is too long is said in those words, with what to do: move the clone to a shorter
  path, or, on Windows, set `core.longpaths` in it. The setting is not proposed when git refuses
  the length of its own directory, because it does not raise that limit; both were tried. The
  wording macOS and Linux give, `ENAMETOOLONG: name too long`, is recognised too; it was fed to a
  test, not produced by a real path there.

An interruption, such as Ctrl+C, still leaves what was made so far: nothing runs after it.
