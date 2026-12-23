---
title: Move the install steps to the current setup-node and pnpm actions
date: 2026-12-23
issue: null
pr: null
---

# Move the install steps to the current setup-node and pnpm actions

When a repository declares its own checks, `ccgh init` writes the steps that install its
dependencies into `ccgh-validate.yml`. For npm, pnpm and yarn those steps called
`actions/setup-node` v4.4.0 and `pnpm/action-setup` v4.3.0, several major versions behind and
both still on the Node 20 runtime. Dependabot never proposes them: only `src/commands/init.ts`
holds them, and this repository installs with Bun.

`actions/setup-node` moves to v7.2.0 and `pnpm/action-setup` to v6.1.1, at the commits their tags
name. What their release notes and their source change for the steps `init` writes:

- `setup-node` caches on its own since v5, and since v6 only when `package.json` names npm as its
  package manager. It then fails when the repository has no lockfile, a case where `init` writes
  `npm install` and which worked with v4. The step now says `package-manager-cache: false`
  wherever `init` asks for no cache: npm without a lockfile, and Yarn 2 and later. The steps that
  ask for a cache keep it, unchanged.
- `pnpm/action-setup` installs a pnpm of its own with the runner's npm, then updates it to the
  version asked for. That version is still the `version` input, or else what `package.json` names,
  where `devEngines.packageManager` now comes before `packageManager`.
- Both run on Node 24, which needs a runner at v2.327.1 or later. The generated workflows run on
  `ubuntu-latest`, which has it, and npm too.

The tests read the steps `init` writes. No workflow of this repository runs them, so they are first
exercised by a repository that installs with npm, pnpm or yarn. Such a repository receives them with
the next release of ccgh, once `ccgh init` runs again.
