---
title: The order of the overhaul
date: 2026-12-19
status: accepted
supersedes: null
---

# The order of the overhaul

An audit of the plugin in December 2026 found one security hole, one proven reason the plugin
fails to graft onto an existing repository, several probable ones, and a workflow heavier than
current guidance on agent harnesses recommends. This record fixes the order the repairs are made
in, so that whoever picks up the work next starts from the same list.

## What was decided

Most urgent first: what is unsafe, then what blocks a consumer today, then what makes a new
project possible, then the rework. Each item goes through the lifecycle like any other change —
a fix when it is one or two files and takes no decision, an iteration otherwise — and each is
tried on an existing repository and on an empty one.

**Now: safety and compatibility with the host project.**

1. Fix in `bridge`: the action hands its command to bash as words, never as code.
2. Fix in `bridge`: `ccgh require-a-home <base>` reads the changed files itself, so no file name
   travels through a command line; `ccgh-validate` asks for `contents: read` only.
3. Fix in `plugin`: a `SessionStart` hook checks that Bun is installed and, when it is not, says
   how to install it on Windows, macOS and Linux. Every hook runs under Bun, and a hook that
   cannot start fails open without a word: the user believes they are guarded while nothing runs.
4. Iteration in `plugin`: every file ccgh writes is formatted with the host project's own tool —
   its package script when that script accepts file paths, its formatter's configuration
   otherwise — and only those files. Re-running `ccgh init` must not rewrite them in a loop.
   This is the proven cause: an adoption pull request failed the host's formatting check.
5. Iteration in `plugin`: the default branch is detected, recorded in `ccgh.json`, and used
   everywhere `main` is written today — code, hooks, generated workflows, skills and issue links.
   It carries a `ccgh doctor` that checks the GitHub settings the bridge depends on, such as
   whether Actions may open pull requests.
6. Fix in `plugin`: `validate-iteration` waits for the pull request's checks and merges only when
   they pass.
7. Fix in `plugin`: stale wording in `launch-iteration`, and documentation of what a
   `GITHUB_TOKEN` commit does not trigger.
8. Iteration in `bridge`: workflow permissions narrowed job by job, and actions pinned by commit,
   with the trade-off written down.
9. Study iteration: removing Bun from what a user must install, for instance by shipping the
   hooks and the command compiled. Feasibility on Windows, macOS and Linux is checked against the
   documentation and the cost measured — plugin size, publishing binaries, updates — and the
   options are presented before one is chosen.

**Next: a real mode for a new project.** Accept an empty repository, skip or shrink the adoption
iteration there, a brainstorm the plugin owns or declares, and a step that turns a product idea
into an ordered list of iterations.

**Then: the rework.** A light plugin of hooks separated from the optional iteration lifecycle; a
check that code is written in English after every edit as well as at commit; skills trimmed to
the locks that guard what cannot be undone and the rules that carry their reason; and a
multi-agent mode built on a contract task done first and alone, waves planned from each task's
Files and Interfaces, contract tests after every merge, and an orchestrator that does not code.

## What was rejected

**Starting with the rework.** It is the largest change and fixes nothing a consumer hits today,
while a security hole and a failing adoption are both open.

**One iteration for the whole of the first part.** The items touch different files, carry
different risks, and the security fix has to reach consumers without waiting for the rest.

## What this leaves open

The order of the second and third parts is settled only in outline; each will be brainstormed
when it is reached, and may reorder what follows it.

## Item 4 is not done

Added on 2026-12-19, while item 5 was being shipped. Item 5 went first, and item 4 was narrowed
to a fix that ends every generated workflow with one newline. That fix was right and is not
enough: the files ccgh writes still fail formatters at their most common settings.

- Prettier 3 with `singleQuote: true` refuses the specification and the workflows ccgh writes,
  because both use double quotes. It is one of the most common Prettier settings.
- Biome 2.6 with an empty `biome.json` refuses `ccgh.json`, because Biome indents with tabs by
  default and ccgh writes spaces. This is Biome's default, not an edge case.

Telling the host to list ccgh's files in `.prettierignore` is rejected: it hides the files from
the host's own checks instead of writing them the way the host wants.

Item 4 is therefore handled by the iteration `plugin/2026-12-19-1922-neutral-formatting`, not by
the newline fix, and it comes before items 6 and 7. Its brainstorm records the measurements and
the choices; its goals are these:

1. Neutral YAML: front matter and workflows are written without quotes wherever quotes are not
   needed, so that the host's quoting preference has nothing to disagree with. ISO dates are
   written unquoted and still read back as strings, never as dates. This holds for what the
   bridge writes in CI as well as for what is written locally.
2. `ccgh.json` follows the host's indentation: the Biome configuration, then Prettier's, then
   `.editorconfig`; with none of them explicit, tabs when Biome is present, since that is its
   default, and two spaces otherwise.
3. Locally only: run the host's formatter on the files ccgh wrote and on nothing else, including
   the text the model writes into the content directory, through a hook after each write. It is
   on whenever the host has a formatter both configured and installed, and a key in `ccgh.json`
   turns it off.
4. Tests over a matrix — Prettier's defaults, Prettier with `singleQuote`, Biome's defaults,
   Biome with spaces, EditorConfig — in which every file ccgh writes, through `init`, `promote`
   and the bridge's mirror, passes each case.
5. Backward compatible: a repository that already adopted ccgh does not see its files rewritten
   in a loop when `ccgh init` runs again.
6. ccgh never edits `.prettierignore` or the host's configuration without the user's consent.

## State of the first part

Added on 2026-12-20, brought up to date on 2026-12-26. Items 1 to 9 are done and released, and so
is the guard on commits made outside Claude, which an adoption on an existing repository showed
was missing. The rest of the plan is deferred, as said under *Deferred* below.

| Item | State | Pull requests | Release |
| ---- | ----- | ------------- | ------- |
| 1. The action's command as words | done | #137 | 1.1.6 (#143) |
| 2. `require-a-home` reads the changed files | done | #138 | 1.1.6 (#143) |
| 3. Say when Bun is missing | done | #139 | 1.1.6 (#143) |
| 4. Neutral formatting | done | newline fix #145; iteration `plugin/2026-12-19-1922-neutral-formatting`: #162, tasks #168 to #172, shipped by #173 and #174; follow-up fixes #177, #179, #181 | #145 in 1.1.7 (#147); the iteration in 1.2.0 (#175); the follow-up fixes in 1.2.1 (#183) |
| 5. Default branch and `ccgh doctor` | done | iteration `plugin/2026-12-19-1700-default-branch-and-doctor`: #149, tasks #155 to #159, shipped by #160 and #161 | 1.2.0 (#175) |
| 6. `validate-iteration` waits for checks | done | iteration `plugin/2026-12-20-0009-merge-once-the-checks-pass`, made an iteration rather than a fix since it needed the `ccgh checks` command: #189, tasks #194 to #197, shipped by #198 and #199 | 1.3.0 (#202) |
| 7. Stale wording, what a `GITHUB_TOKEN` commit does not trigger | done | fix `correct-the-launch-wording`, #200 | 1.3.0 (#202) |
| Guard commits made outside Claude, not in the original list | done | iteration `plugin/2026-12-20-1312-guard-commits-made-outside-claude`: #206, tasks #215 to #222, shipped by #223 and #224 | 1.4.0 (#225) |
| 8. Narrow permissions, pin actions | done | iteration `bridge/2026-12-21-1301-pin-actions-and-narrow-permissions`: #227, tasks #235 to #237, shipped by #238 and #240; follow-up fix #241, which stops the bridge rewriting an open ship pull request | 1.5.0 (#243) |
| 9. Study: removing Bun | done: Bun stays | iteration `plugin/2026-12-25-1206-judge-each-call-in-one-process`, which studied how the hooks are run, kept Bun and brought their rules into one process: #294, tasks #297 and #298, shipped by #299 and #300; follow-up fix #303, `ccgh doctor` checks the version of Claude Code the hooks need | 1.6.0 (#305) |
| *Next*, first step: the hooks understand a repository with no commit | done | fix `plugin/ask-before-the-first-commit`, #322 | 1.6.2 |
| *Next*, second step: `ccgh init` starts an empty project | done | iteration `plugin/2026-12-26-2010-start-an-empty-project`: #326, tasks #335 to #342, shipped by #343 and #344 | 1.7.0 |

### Found on the way, and where it goes

Both problems below come from the bridge writing with `GITHUB_TOKEN`, so they belong to item 8,
whose choice of the token the bridge uses is what can cure them. Items 6 and 7 must still take
them into account.

- **Runs started by the bridge's own commits have no job.** The mirror and ship commits are
  pushed with `GITHUB_TOKEN`. The workflows they trigger on a pull request wait for approval
  (`action_required`), then end as `failure` with no job at all, so the last commit of every task,
  fix and ship pull request shows red. Measured on 2026-12-19: the twelve latest such runs
  (`ccgh-validate`, `ccgh-fixes`, `ccgh-action` on the mirror commits of #175, #177, #179 and
  #181) all ended `failure` with zero jobs. Item 6 must tell these apart from a real failure, so
  that `validate-iteration` neither merges on a real red nor refuses on these; item 7 documents
  them.
- **The merge of a ship pull request starts several `ccgh-sync` runs at once.** The merge of #160
  started seven: one on `push`, one on `pull_request` and five on `issues`, one per closed issue.
  The workflow's concurrency group keeps one run going and one waiting, so five were cancelled;
  that part is by design and harmless, since the last run does the work. The two that ran failed
  on "GitHub Actions is not permitted to create or approve pull requests", which is the repository
  setting `ccgh doctor` reports: the bridge pushed `bot/ship/...` and could not open the pull
  request, which was opened by hand (#161). The merge of #173 failed the same way (#174, opened
  by hand). Item 8 decides between asking every host to allow Actions to open pull requests and
  writing with a token that may.

Item 8 settles both on 2026-12-21: the bridge keeps `GITHUB_TOKEN`, every host is asked to allow
Actions to open pull requests, and `ccgh doctor` says exactly how. The runs of the bridge's own
commits keep waiting for an approval, which the README describes; only another token would end
them, and a GitHub App or a personal access token was rejected in the iteration's brainstorm.

## Deferred

Added on 2026-12-21, when the work stopped after item 8, brought up to date on 2026-12-26. Only the
first has started, and two of its three steps are done; a team that resumes picks them up from here,
in this order unless a new brainstorm reorders them.

- **A real mode for a new project.** Taken up on 2026-12-26 in three steps: the hooks understand a
  repository with no commit, and `ccgh init` starts an empty project, which are done; and a skill
  leads from there to the ordered list of iterations, which is not started.
- **The roadmap in GitHub.** No ordered list of iterations is kept on GitHub beyond the milestone
  the bridge opens for each launched one; it follows the step of the new-project mode that turns
  a product idea into that list.
- **The rework: a light plugin and a multi-agent mode.** The hooks are not yet separated from the
  lifecycle, and tasks still run one at a time; the *Then* paragraph above is the plan.

Each has a note since 2026-12-23, with what was worked out, where the repository stands and what is
left open: `plugin/guide/a-mode-for-a-new-project.md`, `bridge/guide/the-plan-in-github.md`,
`plugin/guide/a-light-plugin.md` and `plugin/guide/several-agents.md`. The one on GitHub decides
nothing: it lists the questions the maintainers have to answer first.

Item 9 headed this list until it was taken up on 2026-12-25. Bun stays a requirement, and the
`SessionStart` hook of item 3 still says how to install it. Hooks run by Node would not have freed the
`ccgh` command from Bun, and were slower on the machine measured. The study did not measure a compiled
program, which item 9 gave as an example. Its brainstorm holds the figures and what was rejected.
