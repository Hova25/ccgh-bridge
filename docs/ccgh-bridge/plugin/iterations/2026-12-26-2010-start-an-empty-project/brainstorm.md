---
title: Start an empty project
date: 2026-12-26
participants:
  - tropi83
  - claude
---

# Start an empty project

## What prompted this

`ccgh init` refuses a repository without a commit: it asks for a `base`, then for a first commit it
does not help to make. A new project therefore starts outside the lifecycle, with a commit nobody was
asked about, and adopts ccgh afterwards. Since 1.6.2 the hooks ask the user before the first commit;
this iteration decides what `init` puts in it. It is the second of the three steps in the note
*A mode for a new project*.

## What was measured

On 2026-12-26, on Windows, with git 2.56.0 and gh 2.102.0. The repositories were throwaway ones, or
public empty ones that were only read.

- Without a commit, `git symbolic-ref HEAD` still names the branch about to be born. `origin/HEAD`
  existed in none of the cases tried, a clone of an empty remote included.
- A clone of an empty remote whose branch is `develop` is on `develop`. `git init` followed by
  `git remote add` stays on the local name, which is `master` in the configuration Git for Windows
  installed on that machine. The documentation of `git init` announces `main` for Git 3.0.
- GitHub knows the default branch of an empty repository, but not through every question. For four
  public empty repositories, the REST answer `repos/<owner>/<name>` named `main`, while
  `gh repo view --json defaultBranchRef`, which `detectBase` uses, answered an empty name.
- `gh repo view` says why it cannot answer: no remote, or a remote on no GitHub host it knows, exit 1;
  signed out, exit 4.
- With `check` missing from `ccgh.json`, or empty, `ccgh validate` says the content is valid,
  `ccgh doctor` does not mention it, both exit 0, and the generated `ccgh-validate.yml` runs no
  command of the project.

## Who makes the first commit

`ccgh init` prepares it and a human agrees to it. It writes its files, stages only those, shows the
list, then gives the `git commit` to run in a command of its own. The agreement the hook of 1.6.2 asks
for replaces the adoption iteration of a repository that has code.

Files that were already there are listed apart and not staged. Whether they belong to the first commit
is the human's decision.

Rejected: `init` running `git commit` itself. The hooks read the text of the command Claude runs, so
they would see `ccgh init` and nobody would be asked. A second confirmation inside `init` would have
to work when Claude runs it with no one at the keyboard.

Rejected: `git add -A`, which would take in whatever the directory holds.

## Which branch is the base

In this order:

1. `base` in `ccgh.json`, because somebody wrote it on purpose.
2. The default branch GitHub gives for the repository.
3. The branch git is on, when there is no GitHub repository yet. A remote on another host, such as
   GitLab, counts as no GitHub repository.

Whatever the source:

- `init` writes `base` in `ccgh.json`. Without the key the hooks protect `main` only, and a project on
  `master` or `develop` would have no protection once it has a commit. A test has to prove it.
- When the base is not the branch git is on, `init` refuses, writes nothing and gives
  `git branch -m <base>`, as the hook does.
- When the remote already has commits, the project is not empty: `init` refuses and says to fetch the
  remote, then to adopt normally.
- When a remote exists and GitHub does not answer, or `gh` is signed out, `init` refuses and says why.
- Without any remote there is nothing to ask GitHub: `init` goes on with the branch git is on, without
  `gh`, and says that `gh auth login` is needed to create the repository.

Rejected: always `main`, which refuses every repository that chose another name on purpose. Rejected:
the branch git is on before asking GitHub, which on a machine where git still says `master` starts a
project on a branch its GitHub repository does not use.

## What the first commit holds

- `ccgh.json`, with `base`.
- The workflows `init` writes for any repository.
- `CLAUDE.md`, with the ccgh block.
- The `ccgh` domain's `index.md`. Git keeps no empty directory, and without a content directory the
  next `ccgh init` would take the repository for one that has not adopted ccgh.
- `.gitignore`: `.ccgh/`, `.env` and `.env.*`, except `.env.example`, and
  `.claude/settings.local.json`. Nothing of a language: the project's skeleton adds `node_modules/` or
  `target/`.
- `README.md`: the name of the directory and one sentence saying that the project is developed with
  ccgh. It claims nothing about a product nobody has described yet.

An existing `README.md` or `.gitignore` is never changed; when the latter lacks `.ccgh/`, `init` gives
the line to add. An existing `CLAUDE.md` or `ccgh.json` has to be completed, so it is staged, and
`init` shows what it adds, the block and the keys, rather than the name of the file alone.

A `.env` that is already there and not ignored is reported first, in plain words, and never staged.

Rejected: only the `.gitignore`, which leaves the project's page on GitHub without a word.

## While the checks are not chosen

An empty project has no command to check anything with yet, and today nothing says so. The key already
tells the two cases apart, so no new one is needed:

- `check` missing: nobody has chosen. `ccgh doctor` gives a `warn`, and `ccgh validate` says it on
  every run, CI included, without failing. The message says what to do: write the commands, or
  `"check": []` for none, on purpose.
- `"check": []`, or a list: chosen, and nothing is said.

`init` leaves the key out of an empty project. Tests cover the three cases, in both commands.

A warning can be ignored, so the choice is also a task, validated and launched by a human: the first
iteration takes the task *Configure the checks* that an adoption already has, from the same template
and the same `checkProposal`, not from a copy. What an adoption writes stays the same to the byte.

`init` cannot create that task. When it runs there is no iteration to put it in, and no `package.json`
to propose commands from. The code belongs to this iteration, as an option of a command that exists:

    ccgh scaffold task <domain>/<iteration> configure-the-checks --checks

It adds the task after those already there, since the skeleton has to exist before its checks can run.
`init` names that command in what it prints. Until the third step exists, whoever writes the first
iteration's tasks runs it; `/ccgh:start-project` will then run it itself.

This reaches repositories already adopted: one without the key sees a new warning, and
`ccgh doctor --strict`, which fails on any `warn`, fails there until it writes `"check": []` or its
commands. The release notes have to say it.

Rejected: failing until the checks are chosen. Repositories adopted without the key would turn red,
and sparing them would take a mark in `ccgh.json`, one more public key. Rejected too: a kind of scaffold
of its own, `ccgh scaffold checks`, where an option of `scaffold task` is enough.

## What CI does with the first push

The first commit reaches the base branch without a pull request. With the content decided above:

| Workflow | On the first push to the base |
| --- | --- |
| `ccgh-validate` | passes, with the warning on `check` |
| `ccgh-sync` | runs, and has nothing to mirror |
| `ccgh-push`, `ccgh-fixes` | do not run |
| `ccgh-reconcile` | runs on its schedule or by hand only |

The end-to-end trial of 2026-12-27 confirmed each line on GitHub, with git 2.56.0, gh 2.102.0 and Claude
Code 2.1.318 on Windows, in a public throwaway repository, public because a free account has rulesets
there only. The maintainer created it empty, ran the settings and made every merge into the base:

| Tried | Seen |
| --- | --- |
| `ccgh init` without a remote, then with the empty repository as its remote | the same files both times; the base comes from GitHub the second time, and step 2 becomes `git push -u origin main` |
| the first commit, asked of Claude | the hook asks, naming the branch and the files. Claude Code showed the first six of ten and counted the other lines |
| a second commit on the base, asked of Claude | refused |
| the first push | `ccgh-validate` passes with an annotation on `check`; `ccgh-sync` mirrors nothing; `ccgh-push` and `ccgh-fixes` do not run |
| the three settings `init` gives | read back: `read` for the workflows' own rights, branches deleted at the merge, the ruleset active, `validate` required from integration 15368, nobody able to go round it |
| a push and a forced push to the base, by the owner | refused by the ruleset |
| the deletion of the base, by the owner | refused by GitHub's protection of the default branch, before the ruleset had to |
| a pull request that belongs to nothing | `validate` fails; the merge is refused, with `--admin` too |
| the first iteration, from its validation to its shipping | each pull request into the base is blocked until `validate` passes; the issues are opened, mirrored on the iteration's branch and closed; the checks task puts its command in CI and ends the warning |
| the bot's pull request | opened from `bot/ship/…`; its runs wait for approval; the specification reads `shipped` on the base after the merge |
| a fix, from its branch to its merge | its issue is opened and its number written on the fix's branch |
| `ccgh-reconcile`, by hand | succeeds, and writes nothing |
| `ccgh doctor` | `ok` on the required check; warns about `check` until the task is done, then no more |

**No workflow of ccgh writes on the base.** GitHub's own list for it holds the first push, then four merges
of pull requests, all by the maintainer. `github-actions[bot]` wrote six times, on the iteration's branch,
the fix's and `bot/ship/…`. The ruleset refused three updates, all of them the maintainer's attempts above.
Of the 44 runs, one failed, on purpose. Three `ccgh-sync` were cancelled: a merge starts several at once,
GitHub keeps one waiting per group, and the last one did the work.

One consequence to know: the bridge's commit is the last one of a fix's pull request, so once the ruleset
requires `validate`, no fix merges before someone approves its runs.

The trial led to two repairs in this iteration. The `CLAUDE.md` block sent a started project to an adoption
it does not have, and its skeleton to the `ccgh` domain. A review of the same task then found that the push
shown could carry a trapped remote name, and that `init` chose between several remotes. That last repair
came after the first push of the trial: tests and local runs hold it, not GitHub.

It also showed three defects older than this iteration, left to fixes of their own: on Windows, `ccgh` run
from PowerShell opens a dialog instead of running, for want of a file with an extension; there too,
`/ccgh:validate-iteration` cannot remove the worktree its own session was opened in, and the hooks then
refuse every command; and `/ccgh:launch-iteration` does not say how to name a task's branch, so that Claude
proposed one git refuses.

Not covered: `gh repo create … --private`, since the maintainer created the repository by hand; the
ruleset's own refusal of a deletion; `ccgh-pages`, which `init` writes only when `ccgh.json` has `site`;
and the refusal of rulesets on a private repository of a free account, seen on 2026-12-26 as a 403 and held
by a test of `ccgh doctor`.

The check that every change belongs to an iteration or a fix runs on pull requests only. It would
refuse this commit, and never sees it. Nothing is added to CI; the exception is written instead, in the
same words in the README and in the `CLAUDE.md` block:

> the first commit of a repository that has none, alone in its command, confirmed by a human

Both also say plainly that whatever a human pushes straight to the base escapes CI, and that only the
ruleset prevents it. `init` ends by giving the command that creates that ruleset. Tests prove that the
first commit is asked for, that the second is refused on the base, and that the content passes
`ccgh validate`.

Rejected: a check of direct pushes in `ccgh-validate`. It would speak once the commit is on the base,
change the workflow of every repository already adopted, and have to tell a merge from a push.

## What is set on GitHub, and by whom

ccgh runs nothing that touches a GitHub account. `init` ends with the steps, in this order, each with
its command:

1. The first commit.
2. `gh repo create --source=. --private --remote=origin --push`, or a plain `git push` when the
   repository exists.
3. Let Actions open pull requests: `PUT repos/{owner}/{repo}/actions/permissions/workflow`. The command
   always says `default_workflow_permissions=read` beside `can_approve_pull_request_reviews=true`, so it
   can never widen what workflows may do.
4. `gh repo edit --delete-branch-on-merge`.
5. Require `validate`: `POST repos/{owner}/{repo}/rulesets`, with a file `init` writes at
   `.ccgh/github/ruleset.json`. Git ignores `.ccgh/`, and `ccgh docs` removes only `site` in it.
6. `ccgh doctor`, which checks the result.

The ruleset targets the default branch, requires `validate` from GitHub Actions and no other app,
refuses force pushes and the deletion of the branch, and names nobody who may bypass it. Tests compare
the exact content of the file. It comes after the push, so that it cannot stop the first commit; the
end-to-end trial has to show that, and that it then refuses a direct push.

Only the private form of step 2 is given, and no command that makes a repository public. `init` says
that on a free account step 5 needs GitHub Pro or a public repository. `ccgh doctor` says so too, where
today it only cannot read the rulesets, and gives a `note` when merged branches are not deleted.

Checked on 2026-12-26:

- The REST documentation gives both endpoints and their fields. About the second field of step 3 it
  warns that "Enabling this can be a security risk." The bridge needs it to open the pull request that
  marks an iteration shipped.
- `integration_id` is documented as the integration a check must come from. The number of GitHub
  Actions, 15368, was in none of the pages read; it comes from GitHub's API, `apps/github-actions`, and
  the `validate` run on this repository's `main` carries it.
- On a private repository of a free account, the rulesets API answers 403, "Upgrade to GitHub Pro or make
  this repository public to enable this feature". The pages read do not say it.
- `gh api` cannot build this ruleset from `-f` and `-F` options: sent to a local stand-in, the parameters
  of the rule were split over three rules. The same content from a file arrived whole, from Bash and
  from Windows PowerShell.

Rejected: showing the private and the public command side by side, which leaves a command that
publishes the code one paste away.

## Installing ccgh for one project

The README gives the installation for every project only. It gains the one for a single project:

    claude plugin marketplace add Hova25/ccgh-bridge --scope project
    claude plugin install ccgh@ccgh-bridge --scope project

with its limits: each teammate installs it once per clone, and the `ccgh` command exists only in the
sessions where the plugin is active.

Both commands write `.claude/settings.json`, so that file is there before `init` runs. `init` lists it
apart, shows what it holds, says why it matters and gives `git add .claude/settings.json`. It does not
stage it: the file is not its own, and may hold other settings. It matters because a session opened in a
worktree has none of ccgh's guards unless that worktree carries the file, and ccgh works in worktrees.

`ccgh doctor` warns when that file enables ccgh and git does not track it, with the reason and the
command. Tests cover the file tracked and not tracked.

`.claude/settings.local.json` never enters a commit. The `.gitignore` of the first commit names it, and
`init` treats one that is there and not ignored as it treats a `.env`: reported first, never staged.

Checked on 2026-12-26, with Claude Code 2.1.318, a throwaway plugin and a throwaway configuration:

- Both commands exist with `--scope project`. They wrote `extraKnownMarketplaces` and `enabledPlugins` in
  the project's `.claude/settings.json` and nothing in the user's settings, and the plugin was disabled
  in another repository. The help of `marketplace add` names the option; the documentation pages read
  do not.
- The documentation says that a plugin's `bin/` is on the Bash tool's PATH while the plugin is enabled,
  that a committed entry does not install the plugin for a teammate, and that a worktree loads the
  plugin when its own `.claude/settings.json` enables it.
- Claude Code makes git ignore `.claude/settings.local.json` when it writes the file itself, through the
  user's global ignore file. A file written by hand was not ignored, and the documentation says to add
  it to `.gitignore` in that case. The rule in the project covers both.

Rejected: `init` staging `.claude/settings.json` when it enables ccgh, which would commit everything
else the file holds.

## How `init` behaves around that commit

- *Empty* means that git answers and knows no commit, on any branch, tag or remote branch. When git
  fails, `init` supposes nothing and does what it did before.
- Run again before the commit, it prepares the same thing and doubles nothing.
- What the user had already staged is listed apart, because it enters the commit.
- When it fails on the way, it removes what it created and puts back what it completed, the index
  included.
- It does not print the doctor's report, where almost everything would be unknown before the push. The
  doctor is the last of the steps it gives.

## What does not change

A repository that has a commit is adopted as before: the same refusals, the same files to the byte, and
its tests pass untouched. One refusal changes its words: a branch without a commit, in a repository that
has some, is told to switch to the base rather than to commit. One test goes, "refuses a repository with
no commit", because it checks the very behaviour this iteration replaces: an empty repository without a
remote is prepared. The refusal that remains, a remote and no answer from GitHub, has a test of its own.

Rejected: refusing without a remote when `gh` is signed out, which would have kept that test and kept
anyone from starting a project offline.

## Seen on the way

The documentation site's test failed once on macOS, on `main` at `bbc88f4`: "is served, then stopped"
had no answer for 90 seconds. The same content had passed on the pull request. In run 52001822611 the
first attempt failed, the second was cancelled because GitHub had no machine, and the third passed. The
likely cause, not proven because the test drops what the server says, is a port taken between the
moment the test chose it and the moment Astro started. If it fails again, a fix makes the test more
robust.

## Not settled here

- The commit hook runs `check` only when it sees staged JavaScript or TypeScript files, or cannot tell
  what is staged. A project in another language is checked by CI alone, as today.
- How the ordered list of iterations is kept, and the skill that leads to it, belong to the third step.
