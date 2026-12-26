---
title: Ask before the first commit of a repository
date: 2026-12-26
issue: null
pr: null
---

# Ask before the first commit of a repository

In a repository that has no commit yet, the hooks refused every commit Claude tried to make: they
read the branch with `git rev-parse --abbrev-ref HEAD`, which fails before the first commit. Since
the plugin is often installed for the whole machine, Claude could not make the first commit of any
new repository. It can now, once the user confirms it.

## What happens now

A repository has no commit when `git rev-list --all` finds none, on any branch, tag or remote branch
known to the clone. There, and only there, two new rules take over from `protect-main-branch` and
`require-a-home`; the other rules still apply, and a refusal still wins over a question.

| The first commit | Decision |
| ---------------- | -------- |
| on the branch checked out, `ccgh.json` naming no `base` | asked |
| on the `base` that `ccgh.json` names | asked |
| on another branch than that `base` | refused, with `git branch -m <base>` |
| in a command that may stage more, or that holds a second commit | refused |
| in `bypassPermissions` mode | refused |

The question names the branch and the files, forty at most, and counts the others. A character in a
file's name that would break the line or reorder the text is shown as its code.

**Without a `base`, the branch checked out counts as one.** `git init` still names it `master` unless
told otherwise, and requiring `main` would have left those repositories as blocked as before.

**With a `base`, no other branch may be born first.** This is chosen, not a side effect: a first commit
elsewhere would leave a repository whose base does not exist, from which no branch can be cut and
which no pull request can target. The refusal gives the command that renames the unborn branch; what
is staged stays staged. It holds whatever is staged, content included.

As soon as one commit exists anywhere, a commit on the base is refused as before, even when the base
itself is not born yet.

## A tag named like the base opened it

Once a tag has the name of the base, git shortens the branch to `heads/main` instead of `main`, and
`protect-main-branch`, which compares names, no longer recognised it. The case that passed:

- `main` checked out, with one commit, and a tag named `main`;
- `ccgh.json` holding `{"content":"docs/x"}`, and one staged file, `docs/x/a/index.md`;
- `git commit -m first`: `protect-main-branch` should have refused, and did not.

Code alone was still refused, by `require-a-home`, which never accepts it from a branch of that
name. Content alone has a home everywhere, so nothing else stopped it. The branch is now read whole,
with `git symbolic-ref -q HEAD`, and the test "is refused on main when a tag is named main too,
holding only content" holds it. This is the one decision that changes in a repository that already has commits.

## What was checked, on 2026-12-26

- git's documentation: `symbolic-ref -q` gives the branch HEAD points to, and exits in silence when
  HEAD is detached; `rev-list --all` covers every ref and HEAD; `diff --cached` shows all the staged
  files on an unborn branch. That `symbolic-ref` answers before the first commit was tried, with
  git 2.56 on Windows; the tests try it on the three systems.
- Claude Code's documentation of hooks: `permission_mode` is among the fields a `PreToolUse` hook
  receives, `bypassPermissions` among its values. It does not say whether a hook's `ask` is put to
  the user in that mode.
- Claude Code 2.1.318 itself, on Windows, in throwaway repositories, with a stand-in for the model and
  a program that answers the permission prompts:

| Mode | A hook that only answers `ask` | ccgh |
| ---- | ------------------------------ | ---- |
| `default`, `acceptEdits`, `dontAsk` | asked, then committed | asked, then committed |
| `bypassPermissions` | asked, then committed | refused, nothing committed |
| nobody to answer: `-p` alone | not committed (`bypassPermissions`) | not committed (`default`) |

So that version does ask in `bypassPermissions` mode. The rule refuses there all the same: the
documentation does not promise it, and another version may not. The terminal's own prompt and `auto`
mode were not tried.

## What it does not cover

The rules read the text of a command, like the others: a commit hidden in a script, or in a string
handed to another shell, is not seen, in a new repository as in any other. A clone knows only what it
has fetched, so a remote whose commits were never fetched does not count. `ccgh init` still refuses a
repository with no commit; that is the next step of the mode for a new project.

The part of `check-staged-files` that tells whether a command records what is staged and nothing more
moved, unchanged, to `hooks/read-commits.ts`, where the new rules share it.
