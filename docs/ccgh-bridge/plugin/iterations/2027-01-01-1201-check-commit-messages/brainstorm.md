---
title: Check commit messages
date: 2027-01-01
participants:
  - tropi83
  - claude
---

# Check commit messages

## What prompted this

tropi83 asked why commits follow no naming convention, for the title or for the description. None
was ever chosen: no rule, decision or check mentions one, and no record shows it was discussed.

Measured on `main` on 2027-01-01, over the 288 commits that are neither merges nor the bridge's:

- 99 % of the titles start with a capital and none ends with a period; 34 % pass the 50 characters
  git's manual advises.
- None carries a type such as `fix:`.
- 63 % have a description: 94 % in September, 53 % in December. Some of those without one are
  mechanical, such as `Validate …` and `Launch …`.
- 12 % of the descriptions name a record, an iteration or a number.

The titles follow a habit; the descriptions are what is being lost. The likely causes are that the
explanation goes to the record, the specification and the pull request, that no tool reads a message
except for the `[bot]` prefix, and that `/ccgh:open-fix` and `/ccgh:open-iteration` only say
`git commit`. A project that uses ccgh inherits the same silence.

The aim, as Claude understands it: `git log` and `git blame` say why a line changed, and where to
read more, without opening a pull request.

## The format

**Decided by tropi83:** Conventional Commits mixed with a short convention that is checked. A typed
title, a mandatory description that says why, and a line that names the record or the task.

```
fix(plugin): judge where a command writes

The guard looked for a few spellings, so it refused harmless copies and let some
in-place edits through.

Record: 2027-01-01-1040-judge-where-a-command-writes
```

Rejected:

- **Writing down the present habit, unchecked.** Nothing would keep it from drifting again.
- **Conventional Commits alone.** It makes the description optional, which is the part being lost.
  Its two main gains, a changelog and a version number computed from the commits, are of no use
  here: `plugin.json` carries the version and the notes come from the pull requests.

**Proposed by Claude, shown to tropi83, not yet ruled on one by one:**

- The types are the eleven of commitlint's conventional configuration: `build`, `chore`, `ci`,
  `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`, `test`.
- The scope is mandatory and is the domain.
- The title holds 72 characters at most, starts in lower case after the colon and has no final
  period. With `fix(plugin): ` in front, 43 of 289 existing titles would pass 72 and none would pass
  100, commitlint's default. commitlint also refuses a capital after the colon.
- The imperative is asked for and not checked: a program would be wrong too often.
- The commits ccgh writes itself, `Validate …`, `Launch …`, `Adopt ccgh` and `Start with ccgh`, take
  the format too, so a project that checks its own messages accepts them. Their description stays
  optional.
- The bridge's commits and merges are exempt. `src/bridge/iteration-branch.ts` reads the `[bot]`
  prefix to recognise the bridge's commits, so it stays.

## Whom it binds

**Decided by tropi83:** Claude's commits are refused everywhere. CI refuses a commit only in a
project that turns this on, which this repository does from the start. A project gets the convention
when it takes the version that ships it, and existing commits are not rewritten.

Rejected:

- **Claude alone.** A person could still write `wip`, here included.
- **CI for everyone, by default.** CI judges too late: a refused message means rewriting the commit
  and forcing the push. Projects also follow `v1`, which moves at each release, so their pull
  requests could turn red on the day of a release without their having updated anything.

**Proposed by Claude, shown to tropi83:** CI judges a commit only when the `ccgh.json` of that same
commit already turns the setting on. Existing commits, and those of a pull request opened before,
are then never judged.

## How Claude's message is read

**Decided by tropi83:** the hook reads the command before it runs, from `-m`, a heredoc or the file
given to `-F`, and refuses before the commit exists. A message it cannot read, such as
`-m "$msg"`, is refused too.

Rejected:

- **Reading the commit just after it is made.** The message is always exact, but the commit exists:
  it has to be rewritten, and the same command may already have pushed it.
- **Installing a `commit-msg` git hook in every project.** It is the most reliable and sees people's
  commits too, but ccgh does not install git hooks in the repositories that use it, a non-goal of
  `2026-12-20-1312-guard-commits-made-outside-claude`, and it could break the project's own.

**Proposed by Claude, shown to tropi83:** the rule is written once and used by Claude's hook, by CI
and by a `commit-msg` hook of this repository alone. It adds no dependency. The skills and the
block `ccgh init` writes in `CLAUDE.md` explain the format, so that the first attempt is right.

## A project that already has its own convention

**Decided by tropi83, and confirmed once the mistake below was known:** ccgh steps aside when a `commit-msg` git hook is active, and
Claude follows the project's rule. A setting turns ccgh's rule off when the convention cannot be
detected, because it is only written in a README for instance.

Claude first argued for it with a mistake: that ccgh already steps aside this way for `check`. It does not. tropi83 had decided so on 2026-12-20, then withdrew it after a review:
Claude can make git skip its hooks in more ways than a hook can read, so `check` always runs.

The reason still weighs less here, in Claude's view. `check` guards the code, and losing it in
silence costs a control; a message badly written costs a message. Running both rules, on the other
hand, can refuse every commit when they contradict each other. What is accepted in exchange: a
`commit-msg` hook that does something else, such as adding an identifier, also silences ccgh's rule.

Rejected:

- **Always applying ccgh's rule.** Two contradictory rules would block all of Claude's commits.
- **Having the project declare its convention.** Claude stays blocked until someone does.

`src/git-hooks.ts` tells whether a git hook is active, for `ccgh doctor`; it knows `pre-commit` and
`pre-push` today, and answers `unknown` when it cannot tell.

**Decided by tropi83 on 2027-01-01, after the validation and before the launch:** `commits.convention`
also takes `"always"`, which judges beside an active `commit-msg` hook. A project that uses ccgh has a hook
that looks at personal data only, so the convention would never have applied there. The default stays: ccgh
steps aside, since it cannot tell what a hook looks at. `ccgh doctor` notes that it does, because a project
that does not know cannot choose.

Rejected:

- **A fix once the iteration is merged.** The specification would be wrong until then, and a new value of a
  public setting is not a fix.
- **Reading the hook to guess what it checks.** A hook is any program.

## Not settled here

- The name and the shape of the settings in `ccgh.json`.
- What happens when ccgh cannot tell whether a `commit-msg` hook is active. In doubt, judging is the
  safer side.
- The name of the last line, `Record:` in the example, what it holds for a task, and what a commit
  that belongs to neither carries: the first commit of a repository, or the adoption.
- `--amend`, `--fixup`, `-C` and a commit that opens an editor, which give no message in the command.
- The commits of Dependabot, those GitHub writes from its site, and its reverts, in a project that
  turns CI on.
- Whether pull request titles follow the same format. Nobody has asked for it.
- The version. ccgh would refuse commits it accepts today, so Claude proposes 1.10.0 rather than
  1.9.4, and making it before Biome 2.6.12.
