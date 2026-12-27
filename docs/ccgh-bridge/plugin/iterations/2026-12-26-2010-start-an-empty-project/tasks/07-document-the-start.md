---
title: Document the start
order: 7
issue: 333
github:
  state: closed
  pr: 341
  merged_at: 2026-12-27T17:35:21Z
  synced_at: 2026-12-27T21:37:24.275Z
---

# Document the start

Say how a project starts with ccgh, in the places people read: the README, the lifecycle block every
repository receives, the note on the new-project mode and the record of the overhaul. The README also gains
the installation for one project, which it has never mentioned. The exception to "code belongs to an
iteration or a fix" is written word for word in both the README and the block, and a test holds them
together. The text of the release notes is prepared here, and published only with the release.

**Files**

- Modify: `README.md`, `src/templates/claude-md.md`,
  `docs/ccgh-bridge/plugin/guide/a-mode-for-a-new-project.md`,
  `docs/ccgh-bridge/plugin/decisions/002-the-order-of-the-overhaul.md`
- Regenerate: `CLAUDE.md`
- Test: `tests/first-commit-exception.test.ts`

**Interfaces**

- Consumes: the behaviour of tasks 1 to 6: `ccgh init` in an empty repository, the warning on `check`,
  `ccgh scaffold task … --checks`, and the findings of `ccgh doctor`.
- Produces: nothing a later task calls.

- [ ] **Write the failing test**

`tests/first-commit-exception.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const exception =
  "the first commit of a repository that has none, alone in its command, confirmed by a human";

describe("the exception to a change needing an iteration or a fix", () => {
  for (const file of ["README.md", "src/templates/claude-md.md", "CLAUDE.md"]) {
    it(`is written word for word in ${file}, with what escapes CI`, () => {
      const text = readFileSync(join(import.meta.dir, "..", file), "utf8").replace(/\s+/g, " ");

      expect(text).toContain(exception);
      expect(text).toContain("only a ruleset prevents");
    });
  }
});
```

- [ ] **Run it to verify it fails**

```bash
bun test tests/first-commit-exception.test.ts
```

Expected: the three files lack the sentence.

- [ ] **Write the implementation**

````diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -36,6 +36,21 @@ is left alone.
 /plugin install ccgh@ccgh-bridge
 ```
 
+That enables it in every project on the machine. For one project only, run this in its directory,
+from your own terminal:
+
+```
+claude plugin marketplace add Hova25/ccgh-bridge --scope project
+claude plugin install ccgh@ccgh-bridge --scope project
+```
+
+Both write `.claude/settings.json`, which has to be committed: a session opened in a worktree has
+none of ccgh's guards unless the worktree carries that file, and ccgh works in worktrees.
+`ccgh doctor` warns while git does not track it. Two limits come with that scope. Each teammate
+installs the plugin once per clone, since the committed file does not install it for them. And the
+`ccgh` command exists only in the sessions where the plugin is active, on the PATH of Claude's Bash
+tool. Checked on 2026-12-26.
+
 Then, once, in the repository that will use it:
 
 ```
@@ -59,6 +74,35 @@ names the next command, `/ccgh:validate-iteration`. It pushes nothing. When it f
 that branch and that worktree and says why. On a repository that has adopted ccgh, a re-run only
 rewrites what it owns.
 
+### Starting from an empty repository
+
+In a repository that has no commit yet, `init` prepares the first one and leaves it to you. It
+writes and stages the workflows, `ccgh.json`, the `CLAUDE.md` block, the `ccgh` domain, a
+`README.md` holding the directory's name, and a `.gitignore` for `.ccgh/`, the `.env` files and
+`.claude/settings.local.json`. An existing README or `.gitignore` is left as it is, and what it
+adds to an existing `CLAUDE.md` or `ccgh.json` is shown. It never stages another file: it lists the
+others, any secret that git does not ignore first, and you decide. Running it again before the
+commit does the same thing again. When it fails, every file is put back as it was.
+
+The base branch is the `base` of `ccgh.json`, else the default branch GitHub gives, else, without a
+GitHub repository, the branch git is on; `init` always writes it in `ccgh.json`. It refuses, writing
+nothing, when git is on another branch, when a remote already has commits, and when a remote exists
+and GitHub does not answer: naming `base` in `ccgh.json` settles that last case.
+
+It ends with the steps left, each with its command, and runs none of them: the commit, the GitHub
+repository, private, then letting Actions open pull requests, deleting merged branches, and the
+ruleset, read from `.ccgh/github/ruleset.json`. That ruleset requires `validate` from GitHub Actions
+on the default branch, refuses force pushes and deletion, and lets nobody go round it. On a free
+account GitHub offers it to public repositories only.
+
+Your agreement to that commit stands in for the adoption iteration. The checks are not chosen yet,
+and `ccgh validate` and `ccgh doctor` say so until `ccgh.json` has a `check` key, be it `[]` for none
+on purpose. The first iteration chooses them in a task of its own, the one an adoption has:
+
+```
+ccgh scaffold task <domain>/<iteration> configure-the-checks --checks
+```
+
 The workflows reach the engine through `uses:`, so the repository clones nothing and installs
 nothing; this repository must be public for that, or the workflow needs a token of its own.
 
@@ -80,7 +124,10 @@ recent enough, which says nothing of the one the desktop app brings, and, on Win
 Smart App Control or another policy refuses the configured formatter. Each line starts with `ok`,
 `fix`, `warn`, `?` or `note`, and it exits non-zero when something needs fixing. A base branch
 that requires no `validate` is a `warn`: until a ruleset requires it, a pull request can merge
-before `validate` passes, but the repository works as it did, so `ccgh doctor` still exits 0.
+before `validate` passes, but the repository works as it did, so `ccgh doctor` still exits 0. So are
+a `ccgh.json` without a `check` key, and a `.claude/settings.json` that enables ccgh and that git does
+not track. It is a `note` when the repository's plan has no rulesets, or when GitHub keeps the
+branches of merged pull requests.
 `ccgh doctor --strict` exits 1 on a `warn` too, for a check that must fail on it.
 `ccgh init` prints the same report when it finishes, without changing its own exit code;
 `--no-doctor` skips it.
@@ -195,6 +242,11 @@ Three layers check a change, each reaching whom it can:
   machine of whoever uses the plugin. `verify-intel` runs it on an Intel Mac each week and on the
   pull request that bumps the version.
 
+The rule that code reaches the base only through an iteration or a fix has one exception: the first
+commit of a repository that has none, alone in its command, confirmed by a human. Nothing in CI
+judges it. Nor does CI judge anything else a human pushes straight to the base, since the rule is
+checked on pull requests: only a ruleset prevents such a push.
+
 A repository with no commit on any branch has nothing to cut a branch from, so its first commit
 is the one commit Claude may make on the base branch, and only once you confirm it: the question
 names the branch and the files it records. The branch must be the `base` of `ccgh.json` when it
````

```diff
diff --git a/src/templates/claude-md.md b/src/templates/claude-md.md
--- a/src/templates/claude-md.md
+++ b/src/templates/claude-md.md
@@ -49,6 +49,8 @@ named after its branch with slashes turned into dashes, removed once its pull re
 merged. The clone itself stays on `__BASE__`. The lifecycle skills create the worktree.
 
 Never commit directly to `__BASE__`, and never commit files belonging to two different iterations.
+One exception: the first commit of a repository that has none, alone in its command, confirmed by a
+human. Whatever a human pushes straight to `__BASE__` escapes CI; only a ruleset prevents it.
 
 Run `git commit` in a command of its own, after `git add`: the hooks read what is staged before
 the command starts, so when one command does both they see nothing, and a missing fix record is
```

Then regenerate this repository's own block; only `CLAUDE.md` changes:

```bash
bun bin/ccgh init --from ./ --no-doctor
```

The two documents below are edited with the Edit tool, never through the shell:

```diff
diff --git a/docs/ccgh-bridge/plugin/decisions/002-the-order-of-the-overhaul.md b/docs/ccgh-bridge/plugin/decisions/002-the-order-of-the-overhaul.md
--- a/docs/ccgh-bridge/plugin/decisions/002-the-order-of-the-overhaul.md
+++ b/docs/ccgh-bridge/plugin/decisions/002-the-order-of-the-overhaul.md
@@ -124,6 +124,7 @@ was missing. The rest of the plan is deferred, as said under *Deferred* below.
 | 8. Narrow permissions, pin actions | done | iteration `bridge/2026-12-21-1301-pin-actions-and-narrow-permissions`: #227, tasks #235 to #237, shipped by #238 and #240; follow-up fix #241, which stops the bridge rewriting an open ship pull request | 1.5.0 (#243) |
 | 9. Study: removing Bun | done: Bun stays | iteration `plugin/2026-12-25-1206-judge-each-call-in-one-process`, which studied how the hooks are run, kept Bun and brought their rules into one process: #294, tasks #297 and #298, shipped by #299 and #300; follow-up fix #303, `ccgh doctor` checks the version of Claude Code the hooks need | 1.6.0 (#305) |
 | *Next*, first step: the hooks understand a repository with no commit | done | fix `plugin/ask-before-the-first-commit`, #322 | 1.6.2 |
+| *Next*, second step: `ccgh init` starts an empty project | done | iteration `plugin/2026-12-26-2010-start-an-empty-project` | not released yet |
 
 ### Found on the way, and where it goes
 
@@ -157,13 +158,12 @@ them, and a GitHub App or a personal access token was rejected in the iteration'
 ## Deferred
 
 Added on 2026-12-21, when the work stopped after item 8, brought up to date on 2026-12-26. Only the
-first has started; a team that resumes picks them up from here, in this order unless a new
-brainstorm reorders them.
+first has started, and two of its three steps are done; a team that resumes picks them up from here,
+in this order unless a new brainstorm reorders them.
 
 - **A real mode for a new project.** Taken up on 2026-12-26 in three steps: the hooks understand a
-  repository with no commit, which is done; `ccgh init` starts an empty project; and a skill leads
-  from there to the ordered list of iterations. Until the second is done, ccgh still adopts only a
-  repository that has a commit, through the `ccgh` domain's adoption iteration.
+  repository with no commit, and `ccgh init` starts an empty project, which are done; and a skill
+  leads from there to the ordered list of iterations, which is not started.
 - **The roadmap in GitHub.** No ordered list of iterations is kept on GitHub beyond the milestone
   the bridge opens for each launched one; it follows the step of the new-project mode that turns
   a product idea into that list.
diff --git a/docs/ccgh-bridge/plugin/guide/a-mode-for-a-new-project.md b/docs/ccgh-bridge/plugin/guide/a-mode-for-a-new-project.md
--- a/docs/ccgh-bridge/plugin/guide/a-mode-for-a-new-project.md
+++ b/docs/ccgh-bridge/plugin/guide/a-mode-for-a-new-project.md
@@ -9,43 +9,39 @@ Started on 2026-12-26, in three steps, each merged before the next begins:
 
 1. The hooks understand a repository with no commit: done by the fix
    `plugin/ask-before-the-first-commit`. The README says how it behaves.
-2. `ccgh init` starts an empty project: not started.
+2. `ccgh init` starts an empty project: done by the iteration
+   `plugin/2026-12-26-2010-start-an-empty-project`. The README says how it behaves.
 3. A skill, `/ccgh:start-project`, leads from the empty repository to the ordered list of
    iterations: not started.
 
-This note holds what was worked out in December 2026 for the two steps left. It is not a
-specification: their brainstorms still have to be held.
+This note holds what was worked out in December 2026 for the step left. It is not a specification:
+its brainstorm still has to be held.
 
 ## The need
 
-ccgh has to serve two situations without improvisation: grafting onto an existing project, which
-works, and starting one from nothing, which does not.
+ccgh has to serve two situations without improvisation: grafting onto an existing project, and
+starting one from nothing. Both work as far as the first iteration; choosing the iterations of a
+whole product does not.
 
 ## What the mode has to do
 
-1. **Accept an empty repository**, and create its first commit when there is none.
-2. **Skip the adoption iteration, or shrink it to one step.** Choosing the checks of a repository
-   that has no code yet is not worth a full cycle of validation, launch and shipping.
-3. **Hold the brainstorm of the product**, one question at a time: its aim, who it is for, its
+1. **Hold the brainstorm of the product**, one question at a time: its aim, who it is for, its
    stack.
-4. **Turn an idea into an ordered list of iterations.** From "a SaaS in React and NestJS" to a
+2. **Turn an idea into an ordered list of iterations.** From "a SaaS in React and NestJS" to a
    skeleton, then authentication, then billing, each opened afterwards with
    `/ccgh:open-iteration`. This is the link whose absence costs most.
 
 ## Where the repository stands
 
-Tried on 2026-12-26 in a repository with no commit:
-
-- `ccgh init` refuses: "cannot tell the default branch". With the branch named in `ccgh.json`, it
-  refuses again and asks for a first commit, because an adoption is a branch cut from one.
-- Claude can make the first commit, once the user confirms it.
+In a repository with no commit, `ccgh init` prepares the first commit, the user agrees to it, and
+the steps on GitHub are given one by one. The checks are chosen by a task of the first iteration,
+which `ccgh scaffold task … --checks` writes; the skill will have to run that command itself.
 
 For the brainstorm, the README lists the superpowers plugin as recommended, and
 `/ccgh:open-iteration` says what to do without it. Nothing covers the brainstorm of a whole product.
 
 ## Left open
 
-- Whether ccgh writes the first commit itself or asks for it, and what goes into it.
 - Whether a product brainstorm is a skill of ccgh's own or stays with superpowers.
 - Where the ordered list lives: a file in the content tree, iterations in `draft`, or both. The
   overview wanted on GitHub depends on the answer; see `bridge/guide/the-plan-in-github.md`.
```

Put this text in the pull request's description, for the notes of the next release:

````markdown
## What changes for a repository that uses ccgh

**`ccgh init` starts an empty project.** In a repository without a commit, it prepares the first one and
gives every step left. It commits, pushes and creates nothing itself.

**A repository that never chose its checks is told so.** Without a `check` key in `ccgh.json`,
`ccgh validate` and `ccgh doctor` print a warning, on pull requests too. `ccgh validate` still passes.
`ccgh doctor --strict` fails there. Write your commands, or `"check": []` for none on purpose.

**`ccgh doctor` says more.** It warns when `.claude/settings.json` enables ccgh and git does not track it,
and notes when GitHub keeps merged branches or when the repository's plan has no rulesets.

### What you have to do

Update the plugin, then restart Claude Code, every open session included:

```
claude plugin marketplace update ccgh-bridge
claude plugin update ccgh@ccgh-bridge
```

The lifecycle block of `CLAUDE.md` gained one sentence. `ccgh init` brings it in; the workflows do not
change.
````

- [ ] **Run the tests to verify they pass**

The second file refuses any version of Claude Code in the README other than the one `ccgh doctor` requires:

```bash
bun test tests/first-commit-exception.test.ts src/claude-code.test.ts
```

```bash
bun bin/ccgh validate
```

Then, before pushing, `bun run verify`, and read the three pages changed on the site with
`bun bin/ccgh docs`.

- [ ] **Commit**

```bash
git add README.md CLAUDE.md src/templates/claude-md.md tests/first-commit-exception.test.ts docs/ccgh-bridge
```

```bash
git commit -m "Document how a project starts"
```
