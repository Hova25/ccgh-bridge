---
title: Move the checkout and Pages actions to their current major versions
date: 2026-12-23
issue: null
pr: null
---

# Move the checkout and Pages actions to their current major versions

Four of the actions the workflows call were one or two major versions behind:
`actions/checkout`, `actions/configure-pages`, `actions/upload-pages-artifact` and
`actions/deploy-pages`. Two of them, `configure-pages` and `deploy-pages`, still declared the
Node 20 runtime. Dependabot proposed the update in #239, but it edits only `.github/workflows/`,
so its pull request can never pass: the templates `ccgh init` writes from would keep the old
versions.

The new lines are in the templates of `src/workflows/`, in the workflows regenerated from them,
and in `release.yml` and `ccgh-action.yml`, which no template writes:

| Action | From | To |
| --- | --- | --- |
| `actions/checkout` | v5.1.0 | v7.0.1 |
| `actions/configure-pages` | v5.0.0 | v6.0.0 |
| `actions/upload-pages-artifact` | v4.0.0 | v5.0.1 |
| `actions/deploy-pages` | v4.0.5 | v5.0.1 |

Each commit was read from its tag in the action's own repository, and `.github/` is the same as
on the branch of #239.

What their release notes and `action.yml` change, against what the workflows do:

- `checkout` v6 keeps the token in a file under `$RUNNER_TEMP`, which the git configuration of
  the checkout includes, instead of in that configuration itself. `git fetch` and `git push`
  work as before, and nothing here reads the token from the configuration.
- `checkout` v7 refuses the code of a fork under `pull_request_target` and `workflow_run`. No
  workflow here uses either, and v5.1.0 already carried that refusal.
- `upload-pages-artifact` v5 gains `include-hidden-files`, off by default: files whose name
  starts with a dot are left out, as they were with v4.
- `configure-pages` v6 and `deploy-pages` v5 move to Node 24, which needs a runner at v2.327.1 or
  later. `checkout` v5 already did, so a self-hosted runner that works today still does.

The pull request runs the new `checkout`, and the bridge's push with it. `ccgh-pages` and
`release` run only on `main`: the Pages actions are first exercised by the merge, and the release
workflow by the next release.

A consumer receives these versions with the next release of ccgh, once `ccgh init` runs again.
`actions/setup-node` and `pnpm/action-setup`, which only the install steps of `init.ts` write,
are left as they were; both still declare Node 20.
