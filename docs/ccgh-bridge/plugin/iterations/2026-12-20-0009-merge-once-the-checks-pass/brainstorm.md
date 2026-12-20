---
title: Merge once the checks pass
date: 2026-12-20
participants:
  - tropi83
  - claude
---

# Merge once the checks pass

## What prompted this

Item 6 of decision 002. `/ccgh:validate-iteration` opens the pull request that promotes an
iteration to `ready` and merges it at once, on the ground that the human approved the promotion
at its prompt. The checks that guard the base branch, `ccgh-validate` first, have not run yet at
that moment: a validation pull request that breaks the content reaches the base branch before
anything reads it. The decision listed this as a fix; it became an iteration because it takes
code, tests and a choice of approach that nothing had settled.

## What was measured

On 2026-12-20, on this repository:

- **Runs started by the bridge's commits are invisible to `gh pr checks`.** On the bridge's mirror
  commit at the head of #187, the check suites of `ccgh-validate`, `ccgh-action` and `ccgh-fixes`
  ended `failure` with no check run, started by `github-actions[bot]`. GitHub's page shows the
  commit red because of those suites; `gh pr checks` and `statusCheckRollup` list check runs, so
  they showed `sync` alone, passing. The danger is a false green, not a false red: the checks that
  matter never ran on that commit.
- **A validation pull request carries no commit of the bridge.** `ready` creates no issue, so
  nothing writes back onto the branch. #149 and #162 hold the human's commits only, and their
  checks were `validate`, `push`, `by-reference` and `sync` passing, `fixes` skipped.
- **The base branch has no protection and no ruleset.** No check is required, so GitHub's own
  auto-merge is not available without changing a setting of the repository.
- **The pull request is opened right after the push.** Its checks may not be registered yet when
  the skill looks, and an empty list must not read as a pass.

## Decision: a tested `ccgh` command decides, the skill obeys

Three approaches were weighed.

- **The skill alone**, calling `gh pr checks --watch --fail-fast` before the merge. Nothing to
  build, but the rule lives in prose the model follows, with no test; it inherits the false green
  of the first measurement and has nothing to say about checks not registered yet. Rejected.
- **GitHub's auto-merge**, `gh pr merge --auto`. It needs required checks in the host's branch
  protection, a setting ccgh does not change. Rejected; `ccgh doctor` may later report it.
- **A command, `ccgh checks <pull request>`**, that reads the head commit's check suites and check
  runs through `gh api`, waits, and answers with its exit code; the skill merges only when it
  succeeds. Chosen: the rule becomes code that tests pin, the same answer holds for every host,
  and the trade-off, one more command to maintain, is small next to merging on red.

## Decision: what counts as passing

- It waits while no check suite is registered for the head commit, or while one is queued or in
  progress, up to a time limit. Reaching the limit is its own answer, distinct from a failure.
- A check run concluding `success`, `skipped` or `neutral` passes. Any other conclusion —
  `failure`, `cancelled`, `timed_out`, `action_required`, `startup_failure`, `stale` — fails, and
  the command names the check and its link.
- A check suite with no check run, started by `github-actions[bot]`, is not a failure: it is a run
  that never started. It is reported, not counted.
- When the head commit was pushed by the bridge, the command refuses to call it green and hands
  back to the human, since the checks that matter did not run on it. A validation pull request
  never meets this case today; the rule is there so that the command can be trusted elsewhere.

The last rule is deliberately cautious. Item 8, which chooses the token the bridge writes with,
may make the bridge's commits trigger real checks, and could then relax it.

## Decision: how the command reaches GitHub

Through `gh`, already a requirement of the plugin, started without a shell, with the pull request
number checked to be digits before it goes anywhere. Reads only: the command never merges, never
approves a run and never changes a setting. The skill keeps the merge, so the command can be
used on its own to ask whether a pull request is green.

## Not settled here

- Approving the runs that wait for approval. That is the human's gate and stays so.
- Using the command in `/ccgh:ship-iteration` or for task pull requests. It is built so that they
  can, and the decision is theirs to take when they are reworked.
- The token the bridge writes with, and the red it leaves on its commits: item 8.
- Documenting what a `GITHUB_TOKEN` commit does not trigger: item 7.
