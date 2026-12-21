---
title: Pin actions and narrow permissions
status: shipped
depends_on: []
impacts:
  - plugin
validated_by: unknown
validated_at: 2026-12-21T13:23:27.518Z
launched_by: unknown
launched_at: 2026-12-21T13:26:25.492Z
launched_tasks:
  - tasks/01-pin-every-third-party-action-by-commit.md
  - tasks/02-grant-permissions-job-by-job.md
  - tasks/03-say-exactly-how-to-let-actions-open-pull-requests.md
---

# Pin actions and narrow permissions

## Problem

The bridge writes with `GITHUB_TOKEN`, and the brainstorm records what that costs, measured on
2026-12-21 and checked against GitHub's documentation:

- It cannot open the `bot/ship/<reference>` pull request that marks an iteration shipped while
  the repository does not allow "Allow GitHub Actions to create and approve pull requests". Here
  #161, #174, #199 and #224 were opened by hand. `ccgh doctor` reports the setting, but answers
  `?` and a page name to anyone who is not an admin, which is nearly everyone.
- The runs its commits start on an open pull request are created in an approval-required state
  (GitHub's `GITHUB_TOKEN` page; changelog of 2026-06-11). The README describes them, but not
  the click that approves them.

Item 8 of decision 002 also asks for two things nobody has done yet:

- Permissions are declared once per workflow, for its only job, and this repository's
  `ccgh-action.yml` declares none, so its token gets the repository's default.
- Every third-party action is pinned by a moving tag, which its owner can move to any commit:
  seven actions across the templates, the install steps `ccgh init` writes, `action.yml` and this
  repository's workflows. Nothing updates them.

## Goals

1. `ccgh doctor` tells anyone, admin or not, exactly how to allow Actions to open pull
   requests: where to click, who can, and what an organization owner does first when the box
   cannot be ticked. When the organization's own answer is readable and says no, it reports that.
2. The README says, in one place, what a person does by hand and why: allow the setting, approve
   the runs of the bridge's commits, require `validate` on the base branch. Each statement about
   GitHub names its source and the date it was read.
3. Every workflow, generated or this repository's own, denies everything at the top and
   declares each job's permissions, no wider than what that job's command does.
4. Every third-party action is pinned to a full commit SHA, with its version in a comment on the
   same line, at exactly the commit its tag points to today. A test refuses anything else.
5. Dependabot proposes updates to this repository's GitHub Actions each week. Its pull request
   is a notice: a fix carries the same pin everywhere, and the test refuses anything less.

## Non-goals

- Another token. A GitHub App, an official ccgh App and a personal access token were rejected in
  the brainstorm; the approvals stay.
- Splitting the bridge's jobs. Every job that runs the bridge may open the ship pull request
  through `commitToIterationBranch`, so it keeps write on `contents`, `issues` and
  `pull-requests`.
- Pinning the ccgh action itself. It stays the `action` of `ccgh.json`, `Hova25/ccgh-bridge@v1`
  by default; a repository that must pin it writes a SHA there.
- Upgrading any action to a newer major version, and Dependabot in a consumer's repository.
- Changing the bridge, `ccgh checks` or the skills.

## Contract

### Pins

Measured on 2026-12-21 with `gh api repos/<owner>/<repo>/commits/<tag>` and the matching
release tags. Each line is written exactly so wherever the action is used.

| Action | Line | Used in |
| ------ | ---- | ------- |
| `actions/checkout` | `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0` | every template, `ccgh-action.yml`, `release.yml` |
| `actions/setup-node` | `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0` | install steps of `init.ts` |
| `oven-sh/setup-bun` | `oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0` | `init.ts`, so this repository's generated `ccgh-validate.yml`; `action.yml` |
| `pnpm/action-setup` | `pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0` | `init.ts` |
| `actions/configure-pages` | `actions/configure-pages@983d7736d9b0ae728b81ab479565c72886d7745b # v5.0.0` | `ccgh-pages` |
| `actions/upload-pages-artifact` | `actions/upload-pages-artifact@7b1f4a764d45c48632c6b24a0339c27f5614fb0b # v4.0.0` | `ccgh-pages` |
| `actions/deploy-pages` | `actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e # v4.0.5` | `ccgh-pages` |

`pnpm/action-setup`'s `v4` tag points to `v4.3.0`, one commit behind `v4.4.0`, which runs the
action on Node.js 24 and was reverted on `v4`; the pin keeps what `v4` runs today.

The rule, checked over `src/workflows/**/*.yml`, `src/commands/init.ts`, `action.yml` and
`.github/workflows/*.yml`: every `uses:` is either a local path (`./`), the placeholder
`__ACTION__`, `Hova25/ccgh-bridge@main` in `ccgh-action.yml` (which tests the published address
on purpose), or `<owner>/<repo>[/<path>]@<40 lowercase hex> # <version>`. One action is pinned
to one SHA and one version everywhere.

`.github/dependabot.yml`:

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    groups:
      actions:
        patterns:
          - "*"
```

### Permissions

Every workflow starts with `permissions: {}` at the top; each job declares its own:

| Workflow | Job | Permissions |
| -------- | --- | ----------- |
| `ccgh-validate` | `validate` | `contents: read` |
| `ccgh-push` | `push` | `contents: write`, `issues: write`, `pull-requests: write` |
| `ccgh-fixes` | `fixes` | `contents: write`, `issues: write`, `pull-requests: write` |
| `ccgh-sync` | `sync` | `contents: write`, `issues: write`, `pull-requests: write` |
| `ccgh-reconcile` | `reconcile` | `contents: write`, `issues: write`, `pull-requests: write` |
| `ccgh-pages` | `pages` | `contents: read`, `pages: write`, `id-token: write` |
| `ccgh-action` (this repository) | `by-reference` | `contents: read` |
| `release` (this repository) | `release` | `contents: write` |

A test reads every template and every workflow of `.github/workflows/` with `js-yaml` and
compares them with this table.

### `ccgh doctor`

The pull request finding reads, each with `gh api` and `--jq`, never a write:
`repos/<repository>/actions/permissions/workflow` (`.can_approve_pull_request_reviews`); when
that answer is not `true`, `repos/<repository>` (`.owner.type`); and when the owner is an
`Organization`, `orgs/<owner>/actions/permissions/workflow`
(`.can_approve_pull_request_reviews`). `<owner>` is the part of an already validated
`<repository>` before the slash. A repository that allows it costs one read, as today.

| Answers | Verdict | Text |
| ------- | ------- | ---- |
| repository `true` | `ok` | `Actions may open pull requests` |
| organization `false` | `fix` | `the organization <owner> does not let Actions open pull requests, which the bridge does to ship an iteration; an owner of <owner> ticks "Allow GitHub Actions to create and approve pull requests" in its Settings > Actions > General > Workflow permissions, then a repository admin ticks it in the repository's` |
| repository `false` | `fix` | `Actions may not open pull requests, which the bridge does to ship an iteration; a repository admin ticks "Allow GitHub Actions to create and approve pull requests" in Settings > Actions > General > Workflow permissions` |
| repository unreadable | `?` | `Actions may open pull requests: only an admin can read it; a repository admin checks that "Allow GitHub Actions to create and approve pull requests" is ticked in Settings > Actions > General > Workflow permissions` |

In an organization whose own answer is not `true`, the repository `false` and unreadable texts
end with `; if it cannot be ticked, an owner of <owner> ticks it first in the organization's
Settings > Actions > General > Workflow permissions`. Exit codes follow the verdicts as before;
the one change is an organization's repository that a non-admin cannot read, whose organization
answers `false`: it was `?`, exit 0, and is now `fix`, exit 1.

### README

A section, *What someone does by hand*, after *What checks what*, holds three paragraphs, two
settings an admin changes once and an approval anyone with write access gives each time: the
setting (who, where, why, and what else it allows), the approval of the bridge's runs (on the
pull request, "Awaiting approval", then "Approve workflows to run"; or from the run in the
Actions tab), and the ruleset requiring `validate`, which `ccgh doctor` already describes. The
sources are the `GITHUB_TOKEN` page and the approvals page of docs.github.com, read on
2026-12-21, and the changelog entry of 2026-06-11. *Releasing it* gains what a Dependabot pull
request is: a notice, since it edits only `.github/workflows/` and `action.yml` and belongs to no
iteration or fix, so `validate` refuses it. A fix, `/ccgh:open-fix bridge/<slug>`, writes the
same pin in `src/workflows/`, `src/commands/init.ts` and `action.yml`, then regenerates with
`bun bin/ccgh init --from ./`; Dependabot closes its own pull request once the fix is merged.

## Failure modes

- **A pin names a commit that does not exist.** The workflow fails with "Unable to resolve
  action". Each SHA is resolved with `gh api` when written, and the review resolves it again.
  `checkout` and `setup-bun` run in this repository's own CI; the other five do not, and are
  checked only by resolution.
- **A job needs a permission the table denies.** The step fails with a 403 and names the
  resource. Every bridge job keeps what it had, so the only narrowing, `ccgh-action.yml`, is
  proved by its run on the iteration's pull requests.
- **A Dependabot pull request updates only `.github/workflows/` and `action.yml`.** The pins test
  fails and says which file and action differ, and `validate` refuses code that belongs to no
  iteration or fix. Someone opens a fix that writes the same line in the templates and `init.ts`
  and regenerates; Dependabot's pull request then closes.
- **An organization disallows the setting and a non-admin runs `ccgh doctor`.** The organization
  read fails, the finding stays `?` with both paths, and nothing is claimed about which wins.

## Risks

- A pinned action receives no fix until someone takes Dependabot's pull request, and a consumer
  receives none until a ccgh release carries it and `ccgh init` runs again.
- The setting this asks for lets any workflow in the repository approve pull requests. Where
  reviews are required, that is a real widening, and the README says so.
- Two copies of every pin, the templates and the generated files, held together by a test, not
  by construction.
- `actions/setup-node` and `pnpm/action-setup` appear only in the npm, pnpm and yarn install
  steps of `init.ts`, which this repository's own workflows do not use: Dependabot never sees
  them, and they are updated by hand.
- The approvals remain: the bridge's commits still leave runs waiting until someone clicks.

## Open questions

None blocking. Whether an organization's refusal binds its repositories is not documented;
`ccgh doctor` gives both paths instead of asserting it.
