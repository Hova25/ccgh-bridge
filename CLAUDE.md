# Working in this repository

This is the ccgh plugin: skills in `skills/`, hook rules in `hooks/`, the `ccgh` command in
`bin/ccgh` and `src/`, the documentation site in `site/`, and the composite action in
`action.yml`. The README says what each piece is for; read it before changing one.

It is also its own first consumer. Its content lives under `docs/ccgh-bridge/`, its workflows
are the ones `ccgh init` writes, and it reaches its own action by path (`"action": "./"` in
`ccgh.json`), so a change to the action is tested by the pull request that makes it.

## Which ccgh runs

The `ccgh` on the Bash tool's PATH is the installed plugin, not this working tree. To exercise
a change before it is released, run the tree's own copy: `bun bin/ccgh <command>`.

## Generated files

`.github/workflows/ccgh-*.yml` and the ccgh block at the end of this file are written by
`ccgh init` from `src/workflows/` and `src/templates/claude-md.md`. Change the template, then
regenerate with `bun bin/ccgh init --from ./`, and commit both. An edit made to the generated
copy is overwritten the next time anyone runs it.

## Checks

Run `bun run verify` before pushing: Biome, a search for secrets, `tsc --noEmit`, then `bun test`.
Three layers run checks, each for whom it reaches:

- The git hooks, installed by `bun install` through Husky, for every commit and push from a
  clone: Biome on the staged content before a commit, the commit message's format, `bun run verify`
  before a push. A worktree runs them only after its own `bun install`.
- The Claude commit hook runs `check` from `ccgh.json` before each of Claude's commits, whatever
  git hooks the clone has, and another Claude hook refuses the obvious ways of skipping them.
- CI, the `validate` workflow, on every pull request, binds everyone.

The Claude hooks guard against Claude's mistakes, not against a Claude that means to get round
them; CI, with a ruleset on `main` that requires `validate`, is the gate.

This repository installs with Bun, so the npm, pnpm and Yarn steps `ccgh init` writes run in none
of its workflows. When they change, run them in a throwaway repository before releasing.

A repair starts with a test that fails without it, or nothing shows the repair is what passes.

## TypeScript

Declare object shapes with `type`, never `interface`; Biome refuses the other form. Declare
functions as arrow constants. A function taking more than one parameter takes a single object
instead, except callbacks whose shape the platform imposes. Neither of those two is enforced by
a linter here, so follow the surrounding code.

## Comments

Code documents itself through naming. A comment is justified only to explain a *why* that
cannot be deduced from the code: a workaround, an external constraint, a counter-intuitive
decision. Never write a comment that paraphrases the line below it.

## Releasing

`plugin.json` carries the version and the tags follow it; the README holds the commands. A
consumer pins `v1`, so anything merged into `main` reaches them only once the tag moves.

The notes GitHub generates only list pull requests. After a release, put what changes for a
consumer, and what they have to run, above that list with `gh release edit --notes-file`.

<!-- ccgh:begin — written by ccgh init; edits inside are overwritten -->

## The ccgh lifecycle

This repository develops itself through the ccgh plugin. Its specifications, brainstorms,
decisions, tasks and fixes live in `docs/ccgh-bridge/`, grouped by domain and iteration, and their
shape is enforced by `ccgh validate`. Decision records under `<domain>/decisions/` carry the
reasoning behind anything surprising, and `<domain>/fixes/` records every repair and why it was
needed: read the ones for the domain you are touching before changing it.

An iteration is scaffolded with `/ccgh:open-iteration <domain>/<slug>`, recorded with
`/ccgh:write-brainstorm` and `/ccgh:write-spec`, broken into tasks with
`/ccgh:decompose-into-tasks`, validated with `/ccgh:validate-iteration <domain>/<iteration>`
and launched with `/ccgh:launch-iteration <domain>/<iteration>`. When every task is merged it
is shipped with `/ccgh:ship-iteration <domain>/<iteration>`, which opens the pull request into
`main` carrying a `Closes` line for every task. A change too small to specify is a fix, opened
with `/ccgh:open-fix <domain>/<slug>` and committed together with the code it records.

### Taking a request for work

When asked for a change, decide before touching anything, and say it in one line — "a fix in
`listings`", "an iteration in `billing`, a new domain" — then proceed without waiting:

- A change to one or two files that takes no decision is a fix. Anything else is an
  iteration: several files, a choice between approaches, work someone else would need
  explained.
- The domain is the existing one that owns the code the work touches; list `docs/ccgh-bridge/` to
  see them. When none does, create one with `ccgh scaffold domain <name>` in the worktree of the
  work, and replace the summary it leaves with one sentence saying what the domain owns. It
  travels in the same pull request as the work, where it can be refused.

A repository that `ccgh init` adopted has one domain, `ccgh`, holding the iteration that adopts it;
that iteration is validated and launched before any other work reaches `main`. A project started
from nothing has no such iteration: the first one it opens is its skeleton, in a domain of the
product rather than in `ccgh`, and one of its tasks chooses the checks.

Validation and launch are human gates: those two skills cannot be invoked by the model, only
typed by a human.

Issues are created by the bridge, never by hand, and closed by the merge into `main`, never by
hand either. Never write `status`, `issue`, `pr`, `validated_by`, `launched_by` or anything
under `github:`. `status` is written by the promotion script, which requires human approval;
the rest is written by the GitHub bridge.

Code that reaches `main` belonging to neither an iteration nor a fix is refused, by a hook
locally and by the validation workflow in CI.

### Git

Isolation comes from git worktrees. One worktree per iteration and per fix, task branches
inside their iteration's worktree, every worktree in `../worktrees/` next to the clone and
named after its branch with slashes turned into dashes, removed once its pull request is
merged. The clone itself stays on `main`. The lifecycle skills create the worktree.

Never commit directly to `main`, and never commit files belonging to two different iterations.
One exception: the first commit of a repository that has none, alone in its command, confirmed by a
human. Whatever a human pushes straight to `main` escapes CI; only a ruleset prevents it.

Run `git commit` in a command of its own, after `git add`: the hooks read what is staged before
the command starts, so when one command does both they see nothing, and a missing fix record is
found only by CI.

A commit message says what changed, why, and where the reasoning is recorded:

```
<type>(<domain>): <subject, in the imperative>

<Why the change was made.>

Record: <fix>, <iteration> or <iteration>/<task>
```

The types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and
`test`. The title holds 72 characters at most, without a capital after the colon or a final period. Any
other trailer, such as `Co-Authored-By:`, follows `Record:` with no blank line between them.

Merge every pull request with `gh pr merge --merge`. Never squash and never rebase-merge: both
rewrite commits, which forces every branch stacked on the merged one to be rebased, and both
collapse the step-by-step history a task's commits record.

### Decisions

Notify before acting, never after, when a change: adds a dependency, alters a public contract,
chooses between approaches the specification did not cover, reaches outside the scope of the
task, modifies `.claude/` or `CLAUDE.md`, or deletes or disables a test.

### Handing back

End every step of the workflow by naming the next action as the command to type, on its own
line. `/ccgh:launch-iteration <reference>`, not "the iteration then has to be launched".

The lifecycle has several human gates — validation, launch, merging a pull request — and the
state after each one cannot be read off the output. A report that says what happened without
saying what comes next leaves the reader guessing which gate they are standing at. When nothing
is required, say that too.

<!-- ccgh:end -->
