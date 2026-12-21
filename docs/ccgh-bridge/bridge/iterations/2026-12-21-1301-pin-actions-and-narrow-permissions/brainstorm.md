---
title: Pin actions and narrow permissions
date: 2026-12-21
participants:
  - tropi83
  - claude
---

# Pin actions and narrow permissions

## What prompted this

Item 8 of decision 002: the bridge writes with `GITHUB_TOKEN`, and two problems found on the
way were left to this item. The bridge cannot open its `bot/ship/<reference>` pull request
(#161, #174, #199 and #224 were opened by hand), and the runs its commits start on an open pull
request wait for someone to approve them. The same item asks for workflow permissions narrowed
job by job and for actions pinned by commit.

## What was measured

On 2026-12-21, in this repository and in the workflows `ccgh init` writes:

- Every generated workflow has one job, and each declares its permissions at the top of the
  file. `ccgh-push`, `ccgh-fixes`, `ccgh-sync` and `ccgh-reconcile` ask for `contents`, `issues`
  and `pull-requests` in write; `ccgh-validate` for `contents: read`; `ccgh-pages` for
  `contents: read`, `pages: write` and `id-token: write`. This repository's own
  `ccgh-action.yml` declares none, so its token gets the repository's default permissions.
- Every third-party action is pinned by a moving tag: `actions/checkout@v5` in every template;
  `actions/setup-node@v4`, `oven-sh/setup-bun@v2` and `pnpm/action-setup@v4` in the install steps
  `ccgh init` writes; `oven-sh/setup-bun@v2` in `action.yml`; `actions/configure-pages@v5`,
  `actions/upload-pages-artifact@v4` and `actions/deploy-pages@v4` in `ccgh-pages`. There is no
  `.github/dependabot.yml`.
- The bridge writes issues, milestones, labels and comments (`issues`), pushes commits
  (`contents`), and lists, edits and creates pull requests (`pull-requests`).
  `commitToIterationBranch`, which `bridge push`, `bridge fixes`, `bridge complete` and
  `bridge sync` all reach, opens a `bot/ship/<reference>` pull request when the iteration branch
  no longer exists. So every job that runs the bridge may need all three in write.
- `GET repos/{owner}/{repo}/actions/permissions/workflow`, which says whether Actions may open
  pull requests, answers 403 to a collaborator with push rights who is not an admin: tropi83 on
  this repository, and on `cli/cli`. `GET orgs/{org}/actions/permissions/workflow` needs an
  organization admin and the `admin:org` scope. `Hova25` is a user account: no organization
  stands above this repository.

What GitHub documents, read on 2026-12-21:

- The `GITHUB_TOKEN` page (docs.github.com/en/actions/concepts/security/github_token, undated):
  an event the token causes starts no workflow run, except `workflow_dispatch` and
  `repository_dispatch`; when a workflow using it creates or updates a pull request, its
  `pull_request` runs are created "in an approval-required state", and someone with write
  access approves them with "Approve workflows to run". The changelog entry of 2026-06-11,
  "Bot-created pull requests can run workflows if approved", introduced the approval. The same
  page names a GitHub App installation token or a personal access token as the way to avoid it.
- "Allow GitHub Actions to create and approve pull requests" is under Settings > Actions >
  General > Workflow permissions, for a repository and for an organization. A repository in a
  personal account does not allow it by default; one in an organization inherits the
  organization's choice. Whether an organization that disallows it stops a repository admin
  from allowing it is not written down.
- The security hardening guide: "Pin references to actions to a commit SHA in your workflow
  files." Dependabot updates the version written in a comment on the same line as the SHA. A
  policy, "Require actions to be pinned to a full-length commit SHA", exists for repositories
  and organizations.

## The bridge keeps `GITHUB_TOKEN`

Considered: a GitHub App per project, an official ccgh App, a personal access token, and
`GITHUB_TOKEN` with the setting allowed.

Chosen: `GITHUB_TOKEN`, with "Allow GitHub Actions to create and approve pull requests" turned
on by whoever administers the repository. The bridge opens its own pull requests again, and no
secret exists to be kept, rotated or leaked.

Rejected:

- **A GitHub App per project.** It would also end the approvals, but every repository would
  create an App and keep its private key as a secret. The workload federation GitHub announced on
  2026-12-18 may remove the key; it is in public preview, and nothing should rest on it yet.
- **An official ccgh App.** Its private key would live in a service Hova25 runs, able to write
  to every repository that installed it. ccgh would become a service to host and secure.
- **A personal access token.** Tied to one person, expiring, broader than needed, and every
  commit of the bridge would carry that person's name.

Accepted: the setting also lets any workflow of the repository approve pull requests, which
matters where reviews are required; and the runs of the bridge's commits keep waiting for an
approval. The README says how to give it, with a click, and why it is asked.

## `ccgh doctor` says exactly what to do

The finding exists since item 5, but only an admin gets an answer: everyone else reads `?` and
a page name. It now gives the whole path and says who can do it: a repository admin, and in an
organization, an organization owner first when the box cannot be ticked. When the
organization's answer is readable and says no, that is the fix it reports. It does not claim
that the organization always wins, since GitHub does not write it down.

Rejected: inferring the setting from a `bot/ship/` branch left without a pull request. That
reads the past, not the setting, and a branch can be left for other reasons.

## Permissions job by job

Each workflow denies everything at the top, `permissions: {}`, and each job asks for what its
command does. This repository's `ccgh-action.yml` and `release.yml` follow the same rule.

The gain is real but small, and said as such: every workflow has one job, and every job that
runs the bridge keeps write on `contents`, `issues` and `pull-requests`, because each may commit,
write issues and open the ship pull request. What changes is that no job inherits anything by
default, a job added later starts from nothing, and `ccgh-action.yml` drops from the
repository's default to `contents: read`.

Rejected: splitting the bridge's jobs so that only the one that opens the pull request has
`pull-requests: write`. The fallback that opens it sits inside the commit every verb makes;
separating it is a change to the bridge, not to its permissions.

## Third-party actions pinned by commit

Every third-party action is written `owner/repo@<40-hex sha> # vX.Y.Z`, at the major version
used today, in the templates, the install steps `ccgh init` writes, `action.yml` and this
repository's workflows. A test refuses a tag or a short SHA, and refuses one action pinned to
two different commits or versions anywhere in the repository.

`.github/dependabot.yml` asks Dependabot to update this repository's GitHub Actions each week.
It updates `.github/workflows/` and `action.yml` and keeps the comment in step. It does not read
the templates in `src/workflows/` or the install steps in `src/commands/init.ts`, and code that
belongs to no iteration or fix is refused, so its pull request is a notice: a fix writes the same
pin everywhere and regenerates, and the test refuses anything less; the README says so. That is
the price of one test instead of a generator.

Rejected:

- **One table of pins that generates every file.** Dependabot cannot update a table, so the
  update would still be copied by hand, through one more mechanism.
- **Moving to the latest major versions here.** `actions/checkout` is at v7; upgrading is a
  change of its own, and Dependabot will propose it.

## The ccgh action keeps its tag

The generated workflows still use the `action` of `ccgh.json`, `Hova25/ccgh-bridge@v1` by
default. That tag is how a consumer receives ccgh's fixes, and its version follows the plugin's.
A repository that must pin by commit, or whose organization enforces the policy above, writes a
SHA in `"action"`; `ccgh doctor` already checks that the reference exists.

Rejected: pinning it by default. Every consumer would freeze on the commit `ccgh init` wrote and
stop receiving fixes while the plugin moved on.

## Not settled here

- The approvals themselves: they end only with another token, and every other token was
  rejected above.
- Dependabot in a consumer's repository: `ccgh init` owns the `ccgh-*.yml` files and rewrites
  them, so an update made there would be undone. A consumer gets new pins with a new ccgh.
- Updating the templates from a Dependabot pull request automatically.
