---
title: Check commit messages
status: shipped
depends_on: []
impacts:
  - engine
validated_by: tropi83
validated_at: 2027-01-01T15:11:56.775Z
launched_by: tropi83
launched_at: 2027-01-01T16:14:51.947Z
launched_tasks:
  - tasks/01-judge-a-message.md
  - tasks/02-read-the-message-of-a-command.md
  - tasks/03-refuse-it-in-claudes-hook.md
  - tasks/04-follow-it-in-what-ccgh-writes.md
  - tasks/05-judge-the-commits-in-ci.md
  - tasks/06-follow-it-in-this-repository.md
  - tasks/07-judge-beside-a-projects-own-hook.md
---

# Check commit messages

## Problem

Nothing says how a commit is written, here or in a project that uses ccgh, and nothing checks it.

- On 2027-01-01, 37 % of the 288 commits of `main` that are neither merges nor the bridge's had no
  description, and 47 % of those of December. `git log` and `git blame` then say what changed, not why.
- 12 % of the descriptions named a record, an iteration or a number. The reasoning exists, in the records,
  but the commit does not lead to it.
- `/ccgh:open-fix` and `/ccgh:open-iteration` say `git commit` and nothing more, so each session improvises.

## Goals

1. One format: a typed title, a description that says why, and a line that names the record.
2. A commit by Claude that does not follow it is refused before it exists, in every project, as soon as the
   project has the plugin version that ships this.
3. CI refuses such a commit, whoever made it, in a project that turns this on. This repository does.
4. No commit made before is ever judged by CI, nor rewritten.
5. A project that checks its own messages keeps its own rule, and may ask for both.
6. One function decides. Claude's hook, CI and this repository's git hook all call it.
7. Claude gets it right the first time: the skills and `CLAUDE.md` show the format, and a refusal says what to
   write.

## Non-goals

- **Judging whether the description is good.** A program sees that it is there, not that it explains. The
  imperative is asked for, never checked, for the same reason.
- **Installing a git hook in the repositories that use ccgh.** Ruled out by
  `plugin/2026-12-20-1312-guard-commits-made-outside-claude`, and still so.
- **Computing a changelog or a version from the commits.** `plugin.json` and the pull requests do that.
- **The titles of pull requests, and the messages of merges.**
- **A list of types or a length that a project can change.** To be added when a project asks.
- **A new dependency.** commitlint was not retained: it does not know the records, and needs its own set-up
  in every project.

## Contract

### The message

```
fix(plugin): judge where a command writes

The guard looked for a few spellings, so it refused harmless copies and let some
in-place edits through.

Record: 2027-01-01-1040-judge-where-a-command-writes
Co-Authored-By: Claude <noreply@anthropic.com>
```

**The title** is `<type>(<domain>): <subject>`, with an optional `!` before the colon for a breaking change.

- The type is one of `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`,
  `test`.
- The domain is a directory of the content directory.
- The subject does not start with a capital, and does not end with a period. It may start with a digit or a
  backquote.
- The whole title holds 72 characters at most.

**The description** is at least one paragraph between the title and the trailers. Its lines are not measured.

**The record** is a git trailer, `Record:`, which `git log --format='%(trailers:key=Record)'` reads. It names,
under the domain of the title:

| The commit belongs to | `Record:` holds | The file that must exist |
| --- | --- | --- |
| a fix | `<fix>` | `<domain>/fixes/<fix>.md` |
| an iteration | `<iteration>` | `<domain>/iterations/<iteration>/spec.md` |
| a task | `<iteration>/<task>` | `<domain>/iterations/<iteration>/tasks/<task>.md` |

git reads trailers in the last paragraph only, tried on 2027-01-01 with `git interpret-trailers --parse`: a
`Record:` followed by a blank line and then `Co-Authored-By:` is not a trailer. It is therefore refused, and the
refusal says to put both in one paragraph.

**What is lighter or exempt:**

| Message | What is asked |
| --- | --- |
| Changes only files of the content directory that are in no `fixes/` or `iterations/`, such as a decision | No `Record:` |
| `docs(<domain>): validate <iteration>` and `docs(<domain>): launch <iteration>`, exactly | The title alone, without its length |
| A merge, or a revert with the message git writes | Nothing |
| The first commit of a repository | Nothing |
| In CI, a commit whose title starts with `[bot] `, or whose author's address ends with `[bot]@users.noreply.github.com` | Nothing |

### The judgement

A module of `src/` holds the rule. It reads neither git nor the disk, so that its three callers share it:

```ts
type Given = {
  message: string;
  // The content directory, relative to the repository root, as are the files below.
  content: string;
  // The files the commit changes, or null when the caller cannot tell.
  changed: string[] | null;
  exists: (file: string) => boolean;
};
// Every fault, in the words shown to whoever wrote the message; empty when there is none.
const faultsOf: (given: Given) => string[];
```

It reports every fault at once, then shows the format, so that one correction is enough.

### Claude's hook

A rule `check-commit-message` joins the command rules of `hooks/judge.ts`. For each `git commit` it finds, at
whatever depth the other rules read, it takes the message from:

- `-m` and `--message`, several of them being as many paragraphs, and `--trailer`;
- a heredoc, fed to `-F -` or inside `-m "$(cat <<'EOF' … EOF)"`, which is how Claude usually writes one;
- a PowerShell here-string;
- the file given to `-F`, read from the directory of the commit.

It refuses a message it cannot read, and says how to write it: a live `$` or backquote, a file that does not
exist yet, a pipe into `-F -`, `-C`, `-c`, `--fixup`, `--squash`, or no message at all, which opens an editor.
`--amend --no-edit` passes, since it writes no message.

It does not judge when:

- the repository has no commit yet, or a merge is being concluded;
- the repository has no content directory: the plugin also runs where ccgh was never adopted, and no message
  could name a domain or a record there;
- a `commit-msg` git hook is `active`, as `src/git-hooks.ts` tells, unless `commits.convention` is `"always"`.
  When the answer is `unknown`, it judges;
- `commits.convention` is `false`.

`refuse-hook-bypass` already refuses `--no-verify`, so stepping aside leaves no open door by that road.

### The settings

Both are optional, in `ccgh.json`:

```json
{ "commits": { "convention": true, "ci": false } }
```

| Key | Default | Meaning |
| --- | --- | --- |
| `commits.convention` | `true` | `false` turns the rule off everywhere, for a project whose own convention cannot be detected. `"always"` makes Claude's hook judge beside an active `commit-msg` git hook, for a project whose hook looks at something else |
| `commits.ci` | `false` | `true` makes CI refuse too |

`ccgh init` does not write them. A `null` reads as a missing key, as it does elsewhere. Any other value is
refused, with the values that exist.

`"always"` lifts that one exemption and no other. In CI it means what `true` does, since CI never asks for the
git hooks.

`ccgh doctor` adds a `note` while a `commit-msg` hook is active and `commits.convention` is neither `"always"`
nor `false`: the rule steps aside in silence, and the project has to know it to choose.

### CI

A command, `ccgh commits [<base>]`, judges the commits the pull request adds, merges excluded. It finds the base
as `require-a-home` does. It exits 0 when all pass, 1 when one is refused, 2 when it cannot read them, and names
each refused commit with its faults.

**It judges a commit only when the `ccgh.json` of that commit turns `commits.ci` on** and does not turn
`commits.convention` off. Commits made before, in pull requests already open included, are never judged.

`ccgh init` adds the step to `ccgh-validate.yml` only when `commits.ci` is `true`, as it does for
`ccgh-setup`. Turning CI on is therefore three acts: set the key, run `ccgh init`, commit both. `ccgh doctor`
reports as `fix` a key that is on with a workflow that lacks the step, and the reverse.

### What ccgh writes and says

- `/ccgh:validate-iteration` and `/ccgh:launch-iteration` commit with the two titles above.
- `ccgh init` commits an adoption as `chore(ccgh): adopt ccgh`, with a description and the record of the
  adoption iteration. `ccgh start` prints `chore(ccgh): start with ccgh` for the first commit.
- `/ccgh:open-fix` and `/ccgh:open-iteration` show the format where they say `git commit`, and
  `/ccgh:decompose-into-tasks` asks for it in the tasks it writes.
- The block `ccgh init` writes in `CLAUDE.md` gains a short section on commits. A project that does not run
  `ccgh init` again lacks it, and the refusal then teaches the format.
- The README documents the format, the settings and the command.

### This repository

- `.husky/commit-msg` runs the same judgement on everyone's commits. Claude's rule then steps aside for it, and
  judges again in a worktree without its own `bun install`, where that hook is absent.
- `ccgh.json` turns `commits.ci` on, and the workflow is regenerated.

### Existing tests that change

Four tests pin the texts this iteration replaces. Each keeps what it verifies, with the new text; none is
removed or disabled: one in `src/commands/init.test.ts` (`Adopt ccgh`), one in
`src/commands/start-report.test.ts` and one in `src/commands/start.test.ts` (`Start with ccgh`), and one in
`tests/plugin.test.ts` (`Launch $reference`).

Six more meet the new rule, and keep what they verify too:

- in `hooks/judge.test.ts`, the list of the command rules gains `check-commit-message`, and the four rows that
  commit describe what the rule asks: the staged changes, whether a merge is being concluded, and the state of
  the `commit-msg` hook;
- in `hooks/first-commit.test.ts`, the commit on a detached HEAD that must be allowed has a message that follows
  the format, where it had `first`.

## Failure modes

| What happens | What follows |
| --- | --- |
| Claude writes a message outside the format | Refused, with every fault and the format. Nothing was committed |
| The message cannot be read | Refused, with the way to write it in full |
| ccgh cannot tell whether a `commit-msg` hook is active | The message is judged |
| The project's `commit-msg` hook does not look at the format | The message is not judged, and `ccgh doctor` notes it, until `commits.convention` is `"always"` |
| `"always"` is set and the two rules contradict each other | Claude cannot commit: ccgh or the project's hook refuses. The project goes back to `true` |
| The repository never adopted ccgh, so it has no content directory | The message is not judged |
| The project's convention is only written down | Claude is refused until `commits.convention` is `false`; the refusal names the key |
| CI refuses a commit already pushed | Its author rewrites it and forces the push of their own branch |
| The `ccgh.json` of a commit cannot be read | That commit is not judged, and the command says so; `validate` already fails on a broken head |
| The rule itself breaks | The commit is refused, as with every hook rule |

## Risks

- **A project is surprised.** Commits by Claude that pass today are refused after the update. The refusal shows
  the format and the key that turns it off, and the release notes open with it.
- **A `commit-msg` hook that does not check the format silences the rule**, one that only looks for personal data
  for instance. Accepted by default in the brainstorm: a badly written message costs less than two rules that
  contradict each other. `"always"` is the way out, and only whoever runs `ccgh doctor` or reads the README learns
  of it.
- **An empty description passes if it has words.** "Update the code" is a paragraph. Only a reader sees it.
- **CI judges late.** Repairing a pushed commit means rewriting it. This is why CI is off by default, and why
  this repository also has the git hook, which refuses before the commit exists.
- **People who commit from GitHub's site**, or accept a suggestion there, get a title the format refuses where
  CI is on.
- **An address ending in `[bot]@users.noreply.github.com` can be forged**, and so can `[bot] `. The guard is
  against mistakes, not against someone who means to get round it.
- **Reading a command is not running it.** As for the other rules, a commit hidden in a script or an alias is
  not seen; CI sees it where it is on.

## Open questions

None blocking. Claude settled these, and they are submitted with this specification:

1. The names `commits.convention`, `commits.ci`, `ccgh commits` and `Record:`.
2. `--fixup`, `--squash` and `-C` are refused to Claude rather than resolved: merges keep every commit as it is,
   so a `fixup!` would reach `main`.
3. Dependabot's commits are exempt in CI, like every GitHub bot's.
4. The version is 1.10.0, because ccgh refuses what it accepted.
