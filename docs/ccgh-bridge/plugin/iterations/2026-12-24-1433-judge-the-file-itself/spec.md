---
title: Judge the file itself
status: shipped
depends_on: []
impacts: []
validated_by: unknown
validated_at: 2026-12-24T14:53:00.514Z
launched_by: unknown
launched_at: 2026-12-24T16:48:47.018Z
launched_tasks:
  - tasks/01-judge-a-file-where-it-is.md
  - tasks/02-ignore-capitals-where-only-text-is-known.md
---

# Judge the file itself

## Problem

The hooks that watch `Write` and `Edit` judge the path they are given, from the session's directory,
rather than the file that is about to change. Measured on 2026-12-24, with a session open in the
clone:

- A change to `hooks/`, `skills/` or `.claude/` in a worktree beside the clone is not asked about,
  though every iteration and every fix is written in one.
- In a worktree kept under `.claude/worktrees/`, every ordinary file is asked about.
- A generated field, such as an issue number, can be written by hand when the content directory is
  named with other capitals on Windows and macOS, through a link, or by the short name Windows
  keeps.
- A shell command that writes into the content directory named with other capitals is not refused.

## Goals

1. Each rule on `Write` and `Edit` is asked about the repository that holds the file, whatever
   directory the session is open in.
2. The content directory is recognised by every name the disk gives it: other capitals where the
   disk ignores them, a link, a short name.
3. A file outside every repository is judged as it is today, and can still be written.
4. A file that is a link, or sits behind one, is judged under the name it is given as well as under
   its real one. A `CLAUDE.md` that links to `AGENTS.md` is still asked about, as it is today.
5. A shell command that writes into the content directory is refused whatever its capitals, and a
   harness file is asked about whatever its capitals.
6. The same tests run on Linux, macOS and Windows, on real files, real worktrees and the real entry
   point. A test that depends on the disk asks the disk. One is skipped on Windows, which lets only
   an administrator link a file; links to directories are tested on all three.

## Non-goals

- **Asking less often.** The question before a harness change is the rule as decided; it will now be
  asked in worktrees too.
- **Following what a command does.** `cd docs && echo x > ccgh-bridge/a.md` and a script that writes
  are not seen, as today.
- **Running all the hooks in one process.** The next piece of work, which this one prepares.
- **`hooks/format.ts`,** which already finds the repository that holds the file.

## Contract

`hooks/written-file.ts` exports:

```ts
type NamedFile = { file: string; directory: string };
const onDisk: (path: string) => string;
const namesOf: (given: { file: string; cwd: string }) => NamedFile[];
```

- `onDisk` gives the name the disk has for the part of the path that exists, then the rest as given.
  When the system cannot answer, the path is returned as given.
- `namesOf` gives every name the file goes by, each once: the one given, the one the disk has, and,
  in the content directory, the one that starts as `ccgh.json` names that directory, so that a rule
  compares it with `context.content()`. An ordinary file has a single name.
- `file` is absolute, with forward slashes.
- `directory` is the root of the repository that holds the file under that name, or `cwd` when none
  does.

`hooks/run.ts` calls it once, for an input that carries a `file_path`. The rule is asked about each
name, with a context built from its directory: its `ccgh.json`, its content directory and its root.
The first name that is refused or asked about decides. An input without `file_path` is handled as
today.

In `refuse-bash-writes-to-content` every pattern ignores the capitals of the content directory's name,
and of nothing else: `perl -I` reads a file where `perl -i` rewrites it. In `require-decision-notice`
the harness prefixes and `CLAUDE.md` are recognised whatever their capitals.

No key of `ccgh.json`, no command and no workflow changes.

## Failure modes

- **The file, or its directories, do not exist yet.** The deepest directory that exists is asked
  about, and it names the repository.
- **The real path cannot be read** (rights, a drive that is not there). The path is judged as given,
  as today.
- **`ccgh.json` of the file's repository is broken.** The hook refuses, naming the file at fault, as
  it does today for the session's.
- **The file is in another repository.** It is judged by that repository's `ccgh.json`, its refused
  words included, instead of the session's.
- **A link leads from one repository to another.** The file is judged by both.

## Risks

- **More questions.** Working on this plugin in worktrees will ask at each write to `hooks/` or
  `skills/`. In a repository whose own code sits in a top-level `hooks/` directory, a session open
  elsewhere will now be asked too, as a session open there already is.
- **macOS has not been tried by hand.** The design was tried on Windows and Linux. That the system
  gives the disk's own capitals on macOS is what the tests of task 1 establish in CI; if it does not,
  that task is not merged as written.
- **A false refusal on a disk that tells capitals apart,** for a shell command that writes into a
  directory named like the content but for its capitals.
- **Cost:** one to two milliseconds for each write, measured on Windows on a local disk.

## Open questions

None blocking.
