# ccgh-bridge

A Claude Code plugin that gives a repository a development lifecycle: specifications and
tasks written as content, promoted through human gates, mirrored to GitHub issues, and
rendered as a documentation site.

It ships as one plugin carrying four things:

- **Eight skills** — `/ccgh:open-iteration`, `/ccgh:write-brainstorm`, `/ccgh:write-spec`,
  `/ccgh:decompose-into-tasks`, `/ccgh:validate-iteration`, `/ccgh:launch-iteration`,
  `/ccgh:ship-iteration`, `/ccgh:open-fix`.
- **Eleven hook rules** that refuse what the workflow forbids: committing on `main`, writing a
  generated field by hand, landing code that belongs to no iteration, skipping the git hooks. Two
  of them put the decision to you instead: one for a change to the harness, a dependency or a
  test, one for the first commit of a repository.
- **A formatting hook** that runs the repository's own Prettier or Biome on each file the model
  writes into the content directory, so that what ccgh's lifecycle produces passes the
  repository's format check without being excluded from it.
- **The `ccgh` command**, on the Bash tool's PATH, holding the content model, the scaffold,
  the promotion script and the GitHub bridge.
- **A documentation site**, started with `ccgh docs`, that renders the repository's content
  tree.

A consuming repository keeps only three things of its own: its content under
`docs/ccgh-bridge/`, the five GitHub Actions workflows `ccgh init` writes for it — each
around twenty lines, because everything heavy belongs to the action this repository ships —
and the block of lifecycle rules `ccgh init` writes into its `CLAUDE.md`. The
directory is a convention, not a rule — `ccgh.json` at the repository root can name another
one — and it sits inside `docs/` rather than owning it, so a repository's own documentation
is left alone.

## Installing it

```
/plugin marketplace add Hova25/ccgh-bridge
/plugin install ccgh@ccgh-bridge
```

That enables it in every project on the machine. For one project only, run this in its directory,
from your own terminal:

```
claude plugin marketplace add Hova25/ccgh-bridge --scope project
claude plugin install ccgh@ccgh-bridge --scope project
```

Both write `.claude/settings.json`, which has to be committed: a session opened in a worktree has
none of ccgh's guards unless the worktree carries that file, and ccgh works in worktrees.
`ccgh doctor` warns while git does not track it. Two limits come with that scope. Each teammate
installs the plugin once per clone, since the committed file does not install it for them. And the
`ccgh` command exists only in the sessions where the plugin is active, on the PATH of Claude's Bash
tool. Checked on 2026-12-26.

Then, once, in the repository that will use it:

```
ccgh init
```

It writes the workflows and records which reference they use. It also writes the lifecycle
rules into `CLAUDE.md`, between a `<!-- ccgh:begin -->` and a `<!-- ccgh:end -->` line: the
file is created if there is none, the block is appended to one that exists, and a re-run
replaces only the block, so the repository's own instructions around it are never touched.
Without it the hooks refuse mistakes, but nothing tells the session how the work moves.

On a repository that has no content directory yet, `init` adopts it rather than writing into
the clone. It first finds the repository's default branch — `base` in `ccgh.json`, else the
branch `origin/HEAD` names, else the one GitHub reports — and refuses when none answers. It
refuses unless the clone is on that branch with nothing in progress, then creates the branch
`ccgh/<yyyy-mm-dd-HHMM>-adopt-ccgh` from it and its worktree in `../worktrees/`, writes there
the workflows, `ccgh.json` with that branch as `base`, the `CLAUDE.md` block and a first
iteration, `adopt-ccgh`, whose one task is choosing the repository's checks, commits it, and
names the next command, `/ccgh:validate-iteration`. It pushes nothing. When it fails, it removes
that branch and that worktree and says why. On a repository that has adopted ccgh, a re-run only
rewrites what it owns. A repository without a commit is started rather than adopted: see *Starting
from an empty repository* below.

The workflows reach the engine through `uses:`, so the repository clones nothing and installs
nothing; this repository must be public for that, or the workflow needs a token of its own.

Install Bun first: the plugin's installer runs `bun install`, and every command and hook it
carries is run by Bun. Without it ccgh cannot run: Claude goes on working with none of its guards,
and a check at the start of every session says so and gives the command that installs Bun.

With Bun, one hook judges each command and each write before it happens. If that hook crashes,
cannot start or exceeds thirty minutes, the call is refused and the reason shown, rather than let
through unjudged. This needs Claude Code 2.1.295 or later. When the hook itself is broken it refuses
everything, and says how to repair it or turn the plugin off.

`ccgh doctor` reports, without changing anything, what an adopted repository depends on:
whether `gh` is installed and signed in, whether `base` matches the default branch on GitHub
and the generated workflows, whether the action can be reached, whether Actions may open pull
requests, which only an admin can read, whether git hooks run before a commit and before a
push, whether the base branch requires the `validate` check, whether pull requests can merge only
with a merge commit, which only someone with write access can read, whether the `claude` on the
PATH is recent enough, which says nothing of the one the desktop app brings, and, on Windows,
whether Smart App Control or another policy refuses the configured formatter. Each line starts
with `ok`, `fix`, `warn`, `?` or `note`, and it exits non-zero when something needs fixing. A base
branch that requires no `validate` is a `warn`: until a ruleset requires it, a pull request can merge
before `validate` passes, but the repository works as it did, so `ccgh doctor` still exits 0. So are
a `ccgh.json` without a `check` key, a `.claude/settings.json` that enables ccgh and that git does
not track, and a repository that lets a pull request merge by squash or by rebase, or that refuses
merge commits, whose line gives the command that changes it. It is a `note` when the repository's
plan has no rulesets, or when GitHub keeps the branches of merged pull requests.
`ccgh doctor --strict` exits 1 on a `warn` too, for a check that must fail on it.
`ccgh init` prints the same report when it finishes, without changing its own exit code;
`--no-doctor` skips it.

When `check` has a command, it also looks at what the checks may need in CI. A Python, Gradle or Cargo
file that git tracks, in any directory, without the action of
[Setting up what the checks need](#setting-up-what-the-checks-need), is a `note`, one for each language;
a `rust-toolchain.toml` at the root is enough for Rust. An action that `ccgh-validate.yml` does not call
is a `fix`, and so is a call to an action that git does not track: run `ccgh init` again.

The ruleset it asks for requires `validate` from GitHub Actions on the default branch, without
requiring the branch to be up to date. It has a cost: while the bridge commits with
`GITHUB_TOKEN`, `validate` stays pending on a pull request whose last commit is the bridge's
until someone approves its runs in the Actions tab. Missing git hooks are a `note`, never a
`fix`: commits made without them are still checked by CI.

The report ends with a note on the runs of the bridge's own commits, because the bridge writes
with `GITHUB_TOKEN` and that is how GitHub treats what that token causes: on a branch whose pull
request is open, they wait for someone to approve them, which anyone with write access does
from the Actions tab. *What someone does by hand* says how.

What a commit the bridge pushes does not trigger, as measured on this repository: a push made
with `GITHUB_TOKEN` starts no workflow run of its own. On a branch with no open pull request,
such as an iteration's after its launch, nothing runs at all. On a branch whose pull request is
open, such as a fix's, GitHub records that pull request's runs for the commit but holds them for
approval, and unless someone approves them they end as failures with no job when the pull
request closes: its last commit shows red while nothing failed. When a person opens the pull
request after the bridge's commit, its runs are theirs and run as usual. The same token cannot
open a pull request unless the repository lets Actions do so; without that, the
`bot/ship/<reference>` pull request that marks an iteration shipped is opened by hand.

`ccgh checks <number>` only reads: it waits for the checks of a pull request's head commit, at
least one workflow run of the pull request itself among them, and exits 0 when every check that
ran passed, printing the commit it judged, 1 when one failed, 2 when its time limit
(`--timeout`, 20 minutes by default) is reached first, and 3 when it cannot answer. That includes a
head commit the bridge pushed, as long as its checks have not run or wait for someone to approve
them, which it says; once they have run, it judges them like any other.
`/ccgh:validate-iteration` merges only on 0, and only that commit.

### Starting from an empty repository

In a repository that has no commit yet, `init` prepares the first one and leaves it to you. It
writes and stages the workflows, `ccgh.json`, the `CLAUDE.md` block, the `ccgh` domain, a
`README.md` holding the directory's name, and a `.gitignore` for `.ccgh/`, the `.env` files and
`.claude/settings.local.json`. An existing README or `.gitignore` is left as it is, and what it
adds to an existing `CLAUDE.md` or `ccgh.json` is shown. It never stages another file: it lists the
others, any secret that git does not ignore first, and you decide. Running it again before the
commit does the same thing again. When it fails, every file is put back as it was.

The base branch is the `base` of `ccgh.json`, else the default branch GitHub gives, else, without a
GitHub repository, the branch git is on; `init` always writes it in `ccgh.json`. It refuses, writing
nothing, when git is on another branch, when a remote already has commits, when a remote exists and
GitHub does not answer, and when there are several remotes: naming `base` in `ccgh.json` settles
those last two cases.

It ends with the steps left, each with its command, and runs none of them: the commit, the GitHub
repository, private, then letting Actions open pull requests, deleting merged branches, and the
ruleset, read from `.ccgh/github/ruleset.json`. `ccgh doctor` comes last, and `init` does not print
its report here: GitHub knows nothing of the project yet. That ruleset requires `validate` from GitHub Actions
on the default branch, refuses force pushes and deletion, and lets nobody go round it. On a free
account GitHub offers it to public repositories only.

Your agreement to that commit stands in for the adoption iteration. The checks are not chosen yet,
and `ccgh validate` and `ccgh doctor` say so until `ccgh.json` has a `check` key, be it `[]` for none
on purpose. The first iteration chooses them in a task of its own, the one an adoption has:

```
ccgh scaffold task <domain>/<iteration> configure-the-checks --checks
```

## Configuring it

`ccgh.json`, at the repository root, and every key is optional:

```json
{
  "content": "docs/ccgh-bridge",
  "check": ["bun run lint"],
  "language": { "refuse": [] },
  "title": "The harness",
  "repository": "owner/name",
  "site": "https://owner.github.io/name",
  "action": "Hova25/ccgh-bridge@v1",
  "base": "main",
  "format": true,
  "commits": { "convention": true, "ci": false }
}
```

Every value is checked when the file is read: a value of the wrong type stops the command or
the hook that read it, with a message naming each key at fault, rather than being ignored. A
`null` reads as a missing key. A key ccgh does not know is kept and left alone, so that a file
written for a newer version does not break an older one.

`content` names the content directory. `check` names the commands the commit hook runs before
Claude's commits, each as written, in the repository's root: no file name is appended, so a
command that checks the whole repository, such as `bun run verify`, checks exactly that. They are
started without a shell, on every system: quotes keep words together, and a command that needs one,
such as `bun run lint && bun test`, is refused with the reason rather than run in part. List two
commands instead, or a script that runs both. They
run before every commit but one of text only, which is Markdown and what the content directory
holds, whatever the language of the project, and whenever the hook cannot tell
what the commit will record: a command that stages files itself (`git add a.ts && git commit`,
`git commit -a`, paths after `git commit`), a commit run inside another command, behind a
prefix, or by a git it cannot read. With none, it runs nothing rather than somebody else's
checks. `language.refuse`
is the word list the prose hook refuses in comments, prose and commit messages. Nothing is
refused unless it is listed; `ccgh init` writes the empty list when the key is missing, so that
the file shows the setting the repository runs with. Each entry is a regular expression that matches a
whole word, accents included: a plain word is written as it is, and `c++` as `"c\\+\\+"`. One that is not
valid, or that matches an empty word, such as `""` or `"a|"`, is refused like any other value, and the
message names it.

`title` names the site, which is otherwise the repository's directory. `repository` is where
its issues live, so that an issue number becomes a link; without it the number is printed
plain. `site` is where the built site is published, and `ccgh docs --build` refuses without
it — a site built with the wrong base works locally and breaks the moment it is published.
`action` is what the generated workflows put behind `uses:`; `ccgh init --from` sets it. A commit
is given with its 40 characters: GitHub Actions refuses a shortened one, and so does `ccgh init`.

`base` is the branch ccgh guards, opens pull requests against and triggers its workflows on;
`ccgh base` prints it. `ccgh init` writes it when it adopts a repository; without it, ccgh uses
`main`. After changing it, run `ccgh init` again, so that the workflows and `CLAUDE.md` follow.

`format` decides whether ccgh runs the repository's formatter on what it writes: `ccgh init`,
`ccgh promote` and `ccgh scaffold` on their files, and the formatting hook on each file the
model writes into the content directory. It is on unless set to `false`; any other value is
refused, as every key's is, and nothing is formatted. It does something only when the
repository uses Prettier or Biome and has it installed in its `node_modules` (or the clone's,
from a worktree), and it runs that installed copy, as the repository's own scripts would.
From a worktree without its own `node_modules`, Prettier runs from the clone, so that it finds
the plugins its configuration names, while the worktree's own configuration and ignore files
still apply. A repository uses a formatter when its root holds the formatter's configuration,
or when a package script, a lint-staged command or a Husky hook runs it; a dependency alone
does not count. A formatter used but not installed is reported, never skipped in silence.
When a formatter would change what a front matter says, ccgh keeps the file as it was written and
says so. Biome does with its default settings, from 2.6.2 on: it formats Markdown, and reads the
front matter as prose unless `biome.json` holds
`"markdown": { "parser": { "frontmatter": true } }`.
Nothing ccgh writes in CI is formatted: there, it writes YAML that needs no quotes and changes
only the front matter lines it owns.

### Commit messages

A commit says what changed, why, and where the reasoning is recorded:

```
fix(plugin): judge where a command writes

The guard looked for a few spellings, so it refused harmless copies and let some
in-place edits through.

Record: 2027-01-01-1040-judge-where-a-command-writes
```

- **The title** is `<type>(<domain>): <subject>`, in 72 characters at most, without a capital after the
  colon or a final period. The types are those of Conventional Commits: `build`, `chore`, `ci`, `docs`,
  `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and `test`; a `!` before the colon marks a breaking
  change. The domain is a directory of the content directory.
- **The description** says why. ccgh sees that there is one, not that it explains anything.
- **The record** names, under that domain, a fix, an iteration, or a task as `<iteration>/<task>`. It is a git
  trailer, so it stands in the last paragraph with the others, such as `Co-Authored-By:`, and
  `git log --format='%(trailers:key=Record)'` reads it.

Some commits owe less. One that changes only content outside `fixes/` and `iterations/`, such as a
decision, needs no record. The two commits that validate and launch an iteration need their title alone.
Merges, reverts as git writes them and the first commit of a repository need nothing.

The commit hook refuses any other message before the commit exists, with what to change. It reads it from
the command, so it also refuses one it cannot read there: a variable, a pipe, or a commit that would open
an editor. It says nothing in a repository without a content directory.

A project that checks its messages with a `commit-msg` git hook keeps its own convention: ccgh steps
aside when that hook is active, whatever it looks at. `commits.convention` in `ccgh.json` says otherwise:

- `"always"` judges beside that hook. Set it when the hook looks at something else, personal data for
  instance: without it, nothing asks for the format. `ccgh doctor` shows a `note` while ccgh steps aside.
- `false` turns ccgh's convention off, for a project whose own is only written down.

Claude's hook sees Claude's commits only. For CI to refuse everyone's, set `"commits": { "ci": true }`, run
`ccgh init`, and commit both files: `validate` then runs `ccgh commits`, which judges the commits a pull
request adds. It judges a commit only when the `ccgh.json` of that commit sets `commits.ci`, so those made
before never are, and it leaves merges and the commits of GitHub's bots alone. It exits 0 when none is
refused, 1 when one is, and 2 when it cannot read them. `ccgh doctor` reports as `fix` a setting the
workflow does not follow. Repairing a commit already pushed means rewriting it, which is why this is off
by default.

### Setting up what the checks need

In CI, `ccgh init` installs what a `package.json` asks for, with bun, pnpm, Yarn or npm. Anything
else the commands of `check` need is yours to set up, in a composite action of your repository:
`.github/actions/ccgh-setup/action.yml`, or `action.yaml`. Create the action, `git add` it, then run
`ccgh init` again: `validate` now calls it right before those commands. Run it again too when you
remove the action, or `validate` fails on a step that finds nothing. `ccgh init` never writes the
action itself, and does not see one made of a `Dockerfile` alone.

```yaml
name: ccgh-setup
description: What this project's checks need
runs:
  using: composite
  steps:
    - run: pipx install uv==<version>
      shell: bash
```

The image behind `ubuntu-latest` already holds Python, Rust, Gradle and several JDKs. Relying on one
of them is accepting that its version changes with the image; this is where a project fixes its own:

- **Python:** the action above, whose `uv` then installs the Python the project asks for.
- **A JDK:** the step below. The Gradle wrapper, `./gradlew`, already fixes Gradle. Not tried yet in a
  real run.
- **Rust:** no action. Commit a `rust-toolchain.toml` at the root, where `check` runs: rustup installs
  the version it names. Not tried yet in a real run.

```yaml
    - uses: actions/setup-java@<commit> # vX.Y.Z
      with:
        distribution: temurin
        java-version: "21"
```

Pin a third-party action to a full commit. This prints the one behind a tag:

```
gh api repos/actions/setup-java/commits/<tag> --jq .sha
```

Set on `/`, Dependabot does not read this action. Once the file exists, add its directory to
`.github/dependabot.yml`, or its pins age unseen:

```yaml
  - package-ecosystem: github-actions
    directories:
      - /
      - /.github/actions/ccgh-setup
    schedule:
      interval: weekly
```

GitHub's documentation names only `/` for actions; that Dependabot reads another directory was seen in
its code on 2026-12-28, and not tried.

The action runs on the code of the pull request, with the `contents: read` of the `validate` job, as
`check` does. Never give it a secret. It serves CI only: on your machine, each worktree needs its own
environment, such as a `.venv`, before `check` passes there.

## What checks what

Three layers check a change, each reaching whom it can:

- **The Claude hooks** run inside Claude Code, before each tool call. They refuse what the
  workflow forbids, and before each of Claude's commits they run the commands of `check` in
  `ccgh.json`, whatever git hooks the clone has. They refuse a
  [commit message](#commit-messages) outside the format. They also refuse the obvious ways of skipping
  the git hooks, so that Claude does not skip them by mistake: `--no-verify`, `git commit -n`,
  setting `HUSKY`, and `git -c core.hooksPath=`. They ask you before a dependency is added or
  changed, a test disabled or a test file deleted, in JavaScript and TypeScript, in Kotlin with
  Gradle and in Rust with Cargo; `hooks/ecosystems.ts` holds what they recognise, one entry for
  each.
- **The git hooks** run for anyone who commits from a clone of this repository, through Husky,
  which `bun install` sets up: before a commit, `bun hooks/git/check-staged.ts` runs Biome on the
  staged content itself and looks for secrets in it, so a partially staged file is judged by what
  the commit records; on the message, `bun hooks/git/check-message.ts` applies the
  [format](#commit-messages) to everyone's commits; before a push, `bun run verify`. They belong
  to this repository, not to the plugin: `ccgh init` installs none in a repository that uses ccgh.
- **CI**, the `validate` workflow, runs on every pull request and binds everyone, whatever ran
  or was skipped before. `validate` runs on Linux; in this repository, the `verify` workflow
  runs `bun run verify` on Windows and macOS too, since the hooks and the command run on the
  machine of whoever uses the plugin. `verify-intel` runs it on an Intel Mac each week and on the
  pull request that bumps the version.

The rule that code reaches the base only through an iteration or a fix has one exception: the first
commit of a repository that has none, alone in its command, confirmed by a human. Nothing in CI
judges it. Nor does CI judge anything else a human pushes straight to the base, since the rule is
checked on pull requests: only a ruleset prevents such a push.

A repository with no commit on any branch has nothing to cut a branch from, so its first commit
is the one commit Claude may make on the base branch, and only once you confirm it: the question
names the branch and the files it records. The branch must be the `base` of `ccgh.json` when it
names one; otherwise the one checked out counts as the base. Claude stages the files first and
commits in a command of its own, or the hook refuses, since it could not show what is recorded. It
refuses too in `bypassPermissions` mode, where Claude Code does not promise to ask: make that
commit in your own terminal, or leave the mode. From the second commit on, the base is closed.

The Claude hooks guard against Claude's mistakes, not against a Claude that means to get round
them: they read the text of a command, not what the shell makes of it, and the git hooks are
skipped by anyone who means to. The gate is CI, once a ruleset on the base branch requires
`validate` before a merge.

The pre-commit hook copies the staged files into a temporary directory beside the root
`biome.json` and runs `biome check` there. A nested Biome configuration, or an `extends` that
names another file, is not copied and so not applied; symbolic links and submodules are left
out. Each staged file is read by a git process of its own, so a commit staging hundreds of files
waits a moment longer.

Secrets are looked for by secretlint, with the rules of `.secretlintrc.json`: in the staged files
before a commit, then in every file git tracks by `bun run secrets`, which `verify` runs and so CI
too. The value found is masked. When one is refused, take it out of the file; if it was ever pushed,
revoke it as well, since the history keeps it. A password without a known shape is not recognised,
and CI does not see a secret added then removed in the same pull request. These rules belong to
this repository: `ccgh init` writes none in a repository that uses ccgh.

Husky writes `core.hooksPath` into the git configuration every worktree of a clone shares, as a
relative path: a worktree runs the hooks only once its own `bun install` has created `.husky/_`
in it. A client that commits without the shell's PATH, as some IDEs do, fails with
`husky - command not found in PATH`; Husky reads `~/.config/husky/init.sh` before each hook, so
`export PATH="$HOME/.bun/bin:$PATH"` there gives it Bun.

No install but a developer's sets the hooks up. The install steps of the workflows `ccgh init`
writes set `HUSKY=0`, inert unless the repository uses Husky. The action installs with
`--ignore-scripts`, and with `--production`: it brings none of the tools only this repository's
development needs.

## What someone does by hand

Three things are done by hand on GitHub: two settings an admin changes once, and an approval
anyone with write access gives each time; `ccgh doctor` reports the settings and notes the
approval. What GitHub says about them was read on 2026-12-21: the
[`GITHUB_TOKEN` page](https://docs.github.com/en/actions/concepts/security/github_token), the
page on [approving workflow runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks),
and the changelog entry of 2026-06-11,
[Bot-created pull requests can run workflows if approved](https://blog.github.com/changelog/2026-06-11-bot-created-pull-requests-can-run-workflows-if-approved/).

**Let Actions open pull requests.** The bridge writes with `GITHUB_TOKEN`, the token every
workflow already has, and keeps no secret of its own. To open the `bot/ship/<reference>` pull
request that marks an iteration shipped, a repository admin ticks "Allow GitHub Actions to create
and approve pull requests" in Settings > Actions > General > Workflow permissions. A repository
in a personal account starts with it off; one in an organization inherits the organization's
choice, and when the box cannot be ticked, an owner of the organization ticks it first in the
organization's Settings > Actions > General > Workflow permissions. The same box lets any
workflow of the repository approve a pull request, which counts where reviews are required.
Without it, the ship pull request is opened by hand.

**Approve the runs of the bridge's commits.** A push made with `GITHUB_TOKEN` starts no workflow
run of its own. When the bridge commits to a branch whose pull request is open, such as a fix's,
GitHub creates that pull request's runs in an approval-required state: the pull request shows
"Awaiting approval", and anyone with write access clicks "Approve workflows to run" in it, or
opens the waiting run from the Actions tab and approves it there. Until then `validate` stays
pending on that commit; left unapproved, the runs end as failures with no job when the pull
request closes. Only another token, a GitHub App's or a person's, would end the approvals, and
ccgh asks for neither.

**Require `validate`.** A ruleset on the base branch that requires `validate` from GitHub
Actions is what stops a pull request from merging before its checks pass; `ccgh doctor` warns
while there is none. While the bridge commits with `GITHUB_TOKEN`, it is also why the approval
above comes before a merge.

## Requirements

[Bun](https://bun.sh). The `ccgh` executable is a TypeScript file with a shebang, run
directly by Bun — there is no build step and no compiled binary to download.

[superpowers](https://github.com/obra/superpowers), another Claude Code plugin,
is recommended, not required, and nothing installs it for you:

```
/plugin install superpowers@claude-plugins-official
```

`/ccgh:open-iteration` uses its `superpowers:brainstorming` skill to question whoever asks for the
work before a specification is written. Without it, the skill has Claude ask the questions itself,
one at a time.

## Working on it

This repository is guarded by the last published ccgh, like any project that uses it, and not by the
code being written in it. In a new clone, before the first working session, run this in its directory,
from your own terminal:

```
claude plugin marketplace add Hova25/ccgh-bridge --scope project
claude plugin install ccgh@ccgh-bridge --scope project
```

Until then its sessions have none of ccgh's guards. To try the skills and the hooks of a branch, start
Claude Code from the directory of its worktree:

```
claude --plugin-dir .
```

That lasts for one session and changes nothing for the others. The marketplace is never added from a
directory: Claude Code knows one source for each marketplace name, for the whole machine, so every
other project would then run the code of the clone. The first command above also repairs a machine where
that happened, and `claude plugin list` shows it: a ccgh read from a directory has a `Read from` line.
Checked on 2026-12-29.

## Releasing it

`plugin.json` carries the version and leads; the tags follow it. Bump it in a pull request and
merge it: the `release` workflow then tags the merge commit `v1.2.3`, moves `v1` onto it, and
publishes the GitHub release with notes listing the pull requests since the previous version.
A merge that leaves the version alone releases nothing.

`v1` is the moving major tag a consumer pins to, `v1.2.3` the one that never moves. A test
refuses a release tag on a commit whose manifest disagrees with it.

Should the workflow fail, the same release by hand, from the merge commit, is:

```
git tag -a v1.2.3 -m "Release 1.2.3" && git tag -f v1
git push origin v1.2.3 && git push -f origin v1
gh release create v1.2.3 --verify-tag --generate-notes
```

### Updating the actions and the packages

Every third-party action is pinned to a full commit, with its version in a comment on the same
line, and `tests/pins.test.ts` refuses a tag, a short SHA, or one action pinned two ways.

Each week Dependabot proposes the new versions of the actions and of the packages of `bun.lock`. Its
pull request is where the change comes from, never what is merged: it belongs to no iteration or
fix, so `validate` refuses it. A fix is merged in its place:

1. Open it with `/ccgh:open-fix bridge/<slug>` and, in its worktree, take Dependabot's commit without
   committing it, `<number>` being its pull request:

   ```
   git fetch origin pull/<number>/head
   git cherry-pick --no-commit FETCH_HEAD
   ```

2. For the actions, run `bun run pins`. Dependabot reads only `.github/workflows/` and `action.yml`;
   this copies each commit and its version to `src/workflows/` and `src/commands/init.ts`, says what
   changed, and refuses without writing anything when an action has two pins. For the packages, run
   `bun install`. `bunfig.toml` keeps Bun from choosing a version younger than seven days, but Bun
   does not look again at the versions a lockfile already holds. Dependabot waits seven days as well,
   except for a security update: check the age of what that one brings.
3. Read the release notes in Dependabot's pull request. A major version is agreed on with a maintainer
   before it is applied; `bun run pins` names each one, and the packages have a pull request for each.
4. Commit it with its record, and merge the fix.
5. Put a link to the fix on Dependabot's pull request and close it, unless Dependabot already has: it
   closes its own once `main` has the new versions.

`actions/setup-node` and `pnpm/action-setup` are used by no workflow of this repository, only by the
install steps `ccgh init` writes. `.github/workflows/pins-for-dependabot.yml`, which never runs, names
them so that Dependabot sees them. One version is still updated by hand: the corepack those steps
install for Yarn 2 and later when Node brings none.

A repository that uses ccgh receives new pins with a new ccgh, once `ccgh init` runs again. That run
writes ccgh's own pins back into the `ccgh-*.yml` workflows, over any change made to them there, by
Dependabot or by hand.

## Status

The engine, the plugin shell, the site and the bridge are done, released as `v1`, and proved
from a repository that had never seen this code: it installed the plugin from the marketplace,
ran `ccgh init`, and carried an iteration to `shipped` with its issues created and closed by
the bridge. That trial is written up in
[ccgh-sandbox](https://github.com/Hova25/ccgh-sandbox), including what it broke.

This repository's own content tree is published at
[hova25.github.io/ccgh-bridge](https://hova25.github.io/ccgh-bridge/), and it reaches its own
action by path rather than by tag, so a change to the action is tested by the pull request
that makes it.

This repository develops itself with its own workflow: its specifications, decisions and
tasks live under `docs/ccgh-bridge/`, and every change to it goes through the lifecycle it
ships.
