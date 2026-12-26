---
title: "Deferred: a light plugin apart from the lifecycle"
order: 2
---

# Deferred: a light plugin apart from the lifecycle

Not started. This is the first half of the rework decision 002 puts last; the other half is
`plugin/guide/several-agents.md`. It is not a specification: the brainstorm still has to be held.

## The need

Some of what ccgh does is useful to any repository: protecting the base branch, running the checks
before a commit, refusing the ways round them. Today it comes only with the whole lifecycle of
specifications, promotions and issues, which a small project may not want.

## What was worked out

**Two parts.** A light plugin of hooks, and the iteration lifecycle as an option on top. Both stay
versioned and distributed through the marketplace.

**A check that code is written in English**, names and comments included, in three places: a hook
after each edit, so that Claude corrects the file it has just written; the pre-commit hook; and CI.
The last two are for code written by hand. A short rule in `.claude/rules/` states the requirement
and its reason, since a rule asks and only a hook refuses.

The tool considered is cspell, and its limits have to be accepted with it. It reports words it does
not know; it does not recognise a language. French words that are also English, such as "table",
"date" or "question", pass, and legitimate technical terms are reported until a project dictionary
lists them.

**Shorter skills.** Current guidance on agent harnesses is that step-by-step procedures written for
older models now cost more than they bring. What stays: the locks on what cannot be undone, and the
rules that carry their reason. What goes: the steps that describe what Claude would do unprompted.
`/doctor prompt-audit` is where to start.

**Kept as it is:** the pair of an instruction and a hook that sorts work into a fix or an iteration.
The instruction makes the choice, and `require-a-home` refuses the commit that made none. No hook
can make the choice itself, because none understands a request.

## Where the repository stands

- Every hook rule is in one plugin. Since 1.6.0 one process asks them all, and the table in
  `hooks/judge.ts` says which ones each tool goes through. Several mean nothing
  without a content tree: `require-a-home`, `enforce-iteration-isolation`,
  `protect-generated-frontmatter`, `refuse-bash-writes-to-content`.
- `enforce-language` refuses the words a repository lists under `language.refuse` in `ccgh.json`,
  and only when two of them appear. It is not a check that code is in English.
- A hook already runs after each edit, to format the content ccgh owns.

## Left open

- Two plugins, or one whose lifecycle is switched on in `ccgh.json`. Two means an upgrade path for
  repositories that have adopted ccgh.
- Which rules belong to the light part.
- Where cspell is installed, in the plugin or in the host project. Either way it adds a dependency.
- Whether the lifecycle block of a host's `CLAUDE.md` is split the same way.
- Whether Bun stays a requirement of the light part. Item 9 of decision 002 kept it for the plugin as
  it is, because the `ccgh` command needs it too; it weighs more on a light plugin than on the full
  one.
