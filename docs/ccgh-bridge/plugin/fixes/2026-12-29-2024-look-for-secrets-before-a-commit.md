---
title: Look for secrets before a commit
date: 2026-12-29
issue: 396
pr: 395
---

# Look for secrets before a commit

This repository is public, and nothing in it looked for a secret: a token or a private key added by mistake was
committed, pushed and published. The commit hook now refuses a staged file that holds one, and `bun run verify` refuses a
tracked file that does, so CI looks as well, on Linux, Windows and macOS. The value is never printed.

The tool is secretlint 15.1.0, under the MIT licence: JavaScript, with no native program for Smart App Control to refuse.
It adds 23 packages, 5 MB, to what `bun install` brings, the action's own install included. None has an install script.

- **Its recommended rules, and one more.** They let an EC or Ed25519 private key through, so `.secretlintrc.json` also
  refuses the header every private key in PEM starts with.
- **What git tracks is what is read**, whatever `.gitignore` says of it: a `.env` added by force is refused, one that
  stays out of git is left alone. The commit hook reads the staged copy, not the working tree's.
- **Nothing was found** in this repository, its whole history included.

It does not see everything. A password without a known shape, or an AWS key ID alone, goes through. CI reads the files as
they are at the end of a pull request: a secret added then removed in the same one is seen by the commit hook only. A
secret that was pushed is to be revoked, since removing it from the files leaves it in the history.

`bunfig.toml` now also asks Bun for versions that are at least seven days old. Until now only the lockfile kept a newer one
out. With it, `secretlint@^15.1.0` gave 15.1.0 while 15.5.0 was one day old. Bun applies it when it chooses a version, and
does not look again at one the lockfile already holds. Dependabot writes that lockfile on its own, so `dependabot.yml` asks
it for the same seven days, instead of its three, for the packages and the actions. Its security updates do not wait: the
age of what they bring is still to be read.
