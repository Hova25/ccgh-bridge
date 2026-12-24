---
title: Publish pages in a job of its own
date: 2026-12-24
issue: null
pr: null
---

# Publish pages in a job of its own

When the publication of the documentation site failed for a temporary reason, running it again failed
every time. The `ccgh-pages` workflow built and published in one job, so a new attempt uploaded the
site a second time under the same name, and GitHub refuses to publish when a run holds two artifacts
of one name: "Multiple artifacts named "github-pages" were unexpectedly found". The only way out was
to start a new run by hand. The same single job also held the right to publish while it ran the
repository's build.

The workflow now has two jobs. `build` reads the repository, builds the site and uploads it; it has
no right but reading. `deploy` publishes what `build` uploaded, and runs nothing but GitHub's own two
actions. "Re-run failed jobs" publishes the site again without building it.

Two jobs alone would not have repaired "Re-run all jobs", which builds, and uploads, once more. The
artifact is therefore named after the attempt that built it, and `build` hands that name to `deploy`:
when only the publication runs again, its own attempt number is not the one the site was built under.

`actions/configure-pages` moved to `deploy`. Nothing reads what it answers; it is there to say
clearly that Pages is not enabled, and it needs a right that `build` no longer has. A repository where
Pages is off now learns it after the build rather than before.

A repository that publishes its site gets this by running `ccgh init` again. What a test cannot show
is a real second attempt: it is to be tried on this repository once this is merged, since the
`github-pages` environment accepts the default branch only.
