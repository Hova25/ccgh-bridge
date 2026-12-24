---
title: Try Intel Macs each week
date: 2026-12-24
issue: null
pr: null
---

# Try Intel Macs each week

Nothing had ever run ccgh on an Intel Mac. The `verify` workflow runs on `macos-latest`, which is an
Apple silicon machine, while several of the tools ccgh installs ship a different native program for
each kind of Mac. One of them missing or broken on Intel would have been found by whoever installed
the plugin there.

A `verify-intel` workflow now runs the same steps on an Intel Mac: every Monday, by hand when asked,
and on the pull request that bumps the version, so that the answer is there before a release. It does
not run on the other pull requests: GitHub is often short of Macs, and what differs between the two
kinds changes with the lockfile, not with each line of code. A test keeps its steps the same as those
of `verify`.

It is no more required than `verify` is, and a release does not wait for it: whoever merges the pull
request that bumps the version reads it first. A failure on a Monday shows in the Actions tab and
opens no issue. GitHub only accepts to start a workflow by hand once it is on the default branch, so
its first run comes after the merge.
