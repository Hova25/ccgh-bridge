---
title: Let Dependabot see every pin
date: 2026-12-26
issue: null
pr: null
---

# Let Dependabot see every pin

Dependabot proposed new versions for five of the seven actions ccgh uses. The two others,
`actions/setup-node` and `pnpm/action-setup`, are only in the steps `ccgh init` writes, in
`src/commands/init.ts`, which Dependabot does not read: they had fallen several major versions behind
before anyone looked. What it did propose had to be copied by hand to the templates. Nothing watched
the packages of `bun.lock`.

- **Dependabot sees the seven actions.** `pins-for-dependabot.yml`, a workflow that never runs, names
  the two it could not see. A test refuses an action of `src/` that is missing from
  `.github/workflows/`.
- **`bun run pins` copies the pins** from `.github/workflows/` to the templates and to `init.ts`,
  without the network. It names each major version, and each version that kept its name on another
  commit. It writes nothing when an action has two pins, when a pin is not a full commit with its
  version, or when an action of `src/` is in no workflow.
- **Dependabot proposes the packages too**, each week: minor and patch versions in one pull request,
  each major one on its own.
- **The README gives the path**, from Dependabot's pull request to the fix merged in its place. It also
  says that `ccgh init` writes ccgh's own pins back into the workflows it owns.

Dependabot's pull requests are still refused by `validate`, packages included, because they belong to
no fix. That is intended: each update is read by someone, and leaves a record.

Replayed on #239, the only pull request Dependabot has opened here, `bun run pins` gives exactly what
#247 had written by hand.

Read on 2026-12-26 in GitHub's documentation and in the code of `dependabot-core`: Dependabot collects
every `uses:` of `.github/workflows/`, whatever starts the workflow and whatever its `if:` says, and it
updates `bun.lock`, though not for security alerts. That it does so with this file will be seen on its
first run after the merge.

A script asking GitHub for the latest versions was set aside: it would do Dependabot's work again, and
would have to turn tags into commits itself. The test on the scripts of `package.json` now also accepts
a path in `scripts/`; it still requires that the file exists.
