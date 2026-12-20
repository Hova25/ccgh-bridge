---
title: Merge once the checks pass
status: shipped
depends_on: []
impacts: []
validated_by: unknown
validated_at: 2026-12-20T01:20:30.613Z
launched_by: unknown
launched_at: 2026-12-20T04:32:30.454Z
launched_tasks:
  - tasks/01-judge-the-checks.md
  - tasks/02-read-the-checks-through-gh.md
  - tasks/03-wait-for-the-checks.md
  - tasks/04-wait-in-validate-iteration.md
---

# Merge once the checks pass

## Problem

`/ccgh:validate-iteration` opens the pull request that promotes an iteration to `ready`, then
merges it in the next step (`gh pr merge --merge --delete-branch`). The checks that guard the
base branch, `ccgh-validate` first, have not run at that moment, so a validation that breaks the
content lands before anything reads it. Item 6 of decision 002 asks that the merge wait for the
checks and happen only when they pass.

The brainstorm records what makes "they pass" harder than `gh pr checks` (2026-12-20):

- On a commit pushed by the bridge, the workflows end as check suites with no check run, started
  by `github-actions[bot]`. GitHub's page shows the commit red; `gh pr checks` does not list them
  at all and showed the commit green, although the checks that matter never ran on it.
- Right after the push, no check is registered yet, and an empty list must not read as a pass.
- The base branch has no protection, so no check is required and GitHub's auto-merge is
  unavailable without changing a setting of the host.

## Goals

1. `ccgh checks <number>` waits for the checks of the pull request's head commit and answers with
   its exit code and a report, under the rules of the contract below. It calls nothing green
   before a workflow run of the pull request itself is registered: the branch is pushed before
   the pull request is opened, so the runs of that push can all be green before
   `ccgh-validate` has even been queued. And since GitHub lists the runs of one event one at a
   time, a pass counts only once a second look, an interval later, agrees.
2. It tells a real failure from a run that never started: a workflow run with no check run,
   started by `github-actions[bot]`, is reported and never counted as a failure.
3. It refuses to call green a head commit pushed by the bridge, since the checks that matter did
   not run on it, and says so.
4. It reaches GitHub only through `gh`, without a shell, reads only, and accepts a pull request
   number made of digits and nothing else.
5. `/ccgh:validate-iteration` runs it between opening and merging the pull request, merges only
   on success and only the commit it judged, and otherwise stops, shows the report and leaves
   the pull request open for the human.
6. The rules are pinned by unit tests on recorded GitHub answers, including the three measured
   cases: the bridge's head commit of #187, a validation pull request (#162), and no check yet;
   and the cases the reviews found: the push's runs green, the pull request's not yet
   registered; a workflow still running between two jobs while all its check runs are finished.

## Non-goals

- **Merging.** The command reads; the skill keeps the merge, so the command can be used on its
  own to ask whether a pull request is green.
- **Approving runs that wait for approval.** That is the human's gate.
- **Using it in `/ccgh:ship-iteration` or for task pull requests.** Possible later; not decided
  here.
- **Changing the host's settings**, required checks or auto-merge included.
- **The bridge's token and the red it leaves on its commits** (item 8), and the documentation of
  what a `GITHUB_TOKEN` commit does not trigger (item 7).

## Contract

### Command

```text
ccgh checks <number> [--timeout <minutes>]
```

- `<number>` must match `^[1-9][0-9]*$`; anything else is a usage error before any request.
- `--timeout` defaults to 20 minutes and accepts whole minutes from 1 to 120.
- The repository is the one `gh` resolves from the working directory: every request uses the
  `{owner}/{repo}` placeholders of `gh api`, so ccgh builds no repository name.
- It polls every 15 seconds and prints the report when it changes, never once per poll. The
  last poll happens at the time limit itself.
- It answers `passed` only when two polls in a row see the rules give `passed` on the same head
  commit; a `passed` first seen at the time limit is confirmed by one more poll.
- On exit 0 its last line is `head <sha>`, the full sha of the commit it judged, so that the
  merge can name it.
- The report goes to standard output; the usage, `gh`'s advice, a request that failed three
  times and the time limit go to standard error.

### Exit codes

| Code | Meaning |
| ---- | ------- |
| 0 | Every check that ran on the head commit passed. |
| 1 | At least one check failed; the report names each one with its link. |
| 2 | The time limit was reached with checks still running, none registered, or no workflow run of the pull request yet. |
| 3 | No answer can be given: usage error, `gh` missing or signed out, pull request not found or not open, or a head commit pushed by the bridge. |

### What is read

For the pull request's head commit `sha` (40 hexadecimal characters, checked):

- `gh api repos/{owner}/{repo}/pulls/<number>`: `state`, `head.sha`.
- `gh api repos/{owner}/{repo}/commits/<sha>`: `author.login`, to recognise the bridge.
- `gh api repos/{owner}/{repo}/commits/<sha>/check-runs?per_page=100`: `total_count`, and for each
  run `name`, `status`, `conclusion`, `html_url`, `check_suite.id`.
- `gh api repos/{owner}/{repo}/actions/runs?head_sha=<sha>&per_page=100`: `total_count`, and
  for each run `name`, `status`, `conclusion`, `html_url`, `triggering_actor.login`,
  `check_suite_id`, `event`.
- `gh api repos/{owner}/{repo}/commits/<sha>/status?per_page=100`: `total_count` and its
  `statuses`, for checks reported through the older status API.

Check suites are not waited on: GitHub creates suites for installed apps that never report, and
those stay queued forever.

### Rules

A pure function takes those answers and returns one of `closed`, `bridge-head`, `failed`,
`pending` or `passed`, with the lines of the report, applying the first rule that matches:

1. The pull request is not open: `closed`.
2. The head commit's `author.login` is `github-actions[bot]`: `bridge-head`.
3. A check run concluding anything but `success`, `skipped` or `neutral`, a status `failure` or
   `error`, or a finished workflow run with no check run in its suite, triggered by anyone but
   `github-actions[bot]` and concluding anything but those three or `action_required` — a
   workflow file GitHub could not start, for instance: `failed`. A failure ends the wait even
   while other checks still run.
4. A page was cut at 100, a check run or status not finished, a workflow run not finished —
   even when every check run in its suite is, since a job that needs another gets its check run
   only once it is queued — or a finished one with no check run that waits for approval
   (`action_required`) and was triggered by anyone but `github-actions[bot]`: `pending`.
5. Nothing counted at all — no check run, no status, and no workflow run other than the ones
   that never started, below: `pending`, nothing being registered yet.
6. No workflow run triggered by the `pull_request` event, other than the ones that never
   started: `pending`, the pull request's own runs not being registered yet.
7. Otherwise: `passed`.

A finished workflow run with no check run in its suite, triggered by `github-actions[bot]`, is a
run that never started: it is listed under "not started" and counts for nothing.

The command maps `pending` at the time limit to exit 2, and `closed` and `bridge-head` to exit 3.

### Skill

Step 7 of `skills/validate-iteration/SKILL.md` becomes: run `ccgh checks <number>` in the
background, or in the foreground with the tool's longest timeout and `--timeout` below it, since
the wait can outlast a foreground command; on exit 0, merge with
`gh pr merge <number> --merge --match-head-commit <sha> --delete-branch`, `<sha>` being the one
its last line prints; on any other code, on a run cut off before it ended, or when the merge
refuses because the head moved, stop without running it again, show the report, leave the pull
request open, and close with the commands the human types to finish. On a head the bridge
pushed, the command will answer the same every time: the skill says so, and that merging is then
the human's call. The sentence "the pull request is a record, not a second gate" goes: the
checks are now a gate, while the human's approval is still not asked twice.

### Documentation

The README says, after `ccgh doctor`, what `ccgh checks` waits for, what each exit code means,
and that it refuses to call green a head commit the bridge pushed.

## Failure modes

- **`gh` missing or signed out**: exit 3 with the same advice `ccgh doctor` gives.
- **The pull request is closed or merged**: exit 3, nothing to wait for.
- **A request fails mid-wait** (network, rate limit): retried at the next poll; three failures in
  a row end with exit 3 and the last error.
- **A workflow waits for approval on a human commit**, as on a fork: it stays `pending` until the
  human approves it or the time limit gives exit 2; the report names the workflow that waits.
- **A workflow GitHub cannot start**, such as an invalid workflow file on a human commit: it ends
  with no job and no check run, which `gh pr checks` would not show; the command reports it as a
  failure with the run's conclusion.
- **A host with no workflow at all**: nothing is ever registered, and the command waits the full
  time limit before exit 2; the report says that no check was found.
- **A host whose checks are not workflows triggered by `pull_request`**, such as an external CI,
  workflows on `push` only, or on `pull_request_target`: rule 6 never lets go, and the command
  waits the full time limit before exit 2; the report says that no workflow has run for the
  pull request. A repository that adopted ccgh always has one, `ccgh-validate`.
- **A pull request with conflicts, or a head commit whose message asks to skip CI**: GitHub
  starts no `pull_request` workflow, so rule 6 holds until the time limit and exit 2; the report
  says that no workflow has run for the pull request.
- **The head moves between the verdict and the merge**: `--match-head-commit` makes GitHub
  refuse the merge, and the skill stops with the pull request open.
- **More than 100 check runs, workflow runs or statuses**: only the first page is read; the
  report says so and the answer is `pending` rather than a judgement on part of them.

## Risks

- **The bridge's identity is a login.** A bridge that writes with another token, as item 8 may
  decide, is not `github-actions[bot]`; its commits would then be judged like a human's, which is
  right only if they trigger real checks. Item 8 must revisit rule 2.
- **Waiting costs time at validation.** A validation now takes as long as its checks, about a
  minute here, and 15 seconds more for the second look. Accepted: merging on red costs more.
- **Polling the API** costs five requests every 15 seconds, about 400 over the default 20
  minutes: well under the hourly allowance of a signed-in `gh`, but not nothing on a busy account.
- **A check that never finishes** holds the validation until the time limit; the human can then
  look and merge by hand.
- **A pull request the bridge opens**, such as the ship pull request: its `pull_request` runs
  are started by `github-actions[bot]` and never run a job, so they count for nothing and the
  command would wait until the time limit. Irrelevant while it serves only validation; whoever
  uses it in `/ccgh:ship-iteration` must deal with it, or with item 8's token first.

## Open questions

None blocking.
