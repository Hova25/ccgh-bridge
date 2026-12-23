---
title: Install corepack for Yarn 2 and later when Node brings none
date: 2026-12-23
issue: null
pr: null
---

# Install corepack for Yarn 2 and later when Node brings none

When a repository that uses Yarn 2 or later declares its own checks, `ccgh init` writes
`corepack enable` before `yarn install --immutable` in `ccgh-validate.yml`, and relied on Node to
bring corepack. Node stopped shipping it with version 25: the official archives of 22.24.0 and
24.24.0 hold it, the one of 26.15.1 does not. A repository with neither `.nvmrc` nor
`.node-version` gets `lts/*`, which is now Node 26, so the step works only if the runner's image
happens to carry a corepack of its own, with the Node it installs by default.

The steps now run `command -v corepack || npm install -g corepack@0.37.0` first:

- A corepack that is already there is kept. Installing one every time would break repositories on
  an older Node: corepack 0.37.0 supports Node 22.22.2, 24.15.0, 26 and their later releases only.
- The version is exact, like the pins of the actions, and is updated by hand; the README says so.
- When the install fails, the step fails.

Two other ways were set aside. Asking for Node 24 only postpones the problem, and running the
Yarn committed under `.yarn/releases` serves only the repositories that commit it.

The command was run in bash with corepack present, absent, and with an npm that fails, and
corepack 0.37.0 installed from npm did fetch and run the Yarn a `package.json` names. The steps
have not run on a GitHub runner: this repository installs with Bun. A repository receives them with
the next release of ccgh, once `ccgh init` runs again.
