---
name: validate-iteration
description: Validate an iteration, move it from draft to ready, and open its pull request
arguments: [reference]
disable-model-invocation: true
---

Promote `$reference` from `draft` to `ready`, then open the pull request that records the decision.

1. Run the dry run and show its complete output to the user:

   ```bash
   ccgh promote $reference --to ready --dry-run
   ```

2. If it reports blockers, stop. Explain each one and what would resolve it. Do not attempt
   the real promotion.

3. If it succeeds, summarise for the user in one short paragraph: how many tasks, which
   domains the iteration impacts, and the status of each dependency.

4. Then run the real promotion:

   ```bash
   ccgh promote $reference --to ready
   ```

   This raises an approval prompt. That prompt is the validation gate: if the user declines,
   report it plainly, change nothing, and do not continue to the next steps.

5. Commit the promoted specification and push the branch:

   ```bash
   git add docs/ccgh-bridge
   ```

   ```bash
   git commit -m "docs(<domain>): validate <iteration>"
   ```

   ```bash
   git push -u origin HEAD
   ```

   Never commit files belonging to another iteration alongside it.

6. Open the pull request:

   ```bash
   gh pr create --title "Validate $reference" --body-file <file>
   ```

   Write the body described below to a new file and read it back before passing it: between double
   quotes the shell runs what stands between backquotes, and a file left from another pull request
   describes the wrong one.

   If `gh` reports that it is not authenticated, stop and tell the user to run
   `gh auth login`. Do not look for another way to reach the API.

   If a pull request already exists for this branch, `gh` says so. Do not create a second
   one: report the existing URL instead.

7. Wait for the checks of the pull request, then merge it only if they pass. Read its number;
   it is digits only, and it goes into `ccgh checks` and `gh pr merge` below:

   ```bash
   gh pr view --json number --jq .number
   ccgh checks <number>
   ```

   `ccgh checks` prints a line each time the checks change and can wait up to 20 minutes, longer
   than a shell tool usually lets a command run. Run it in the background and wait for it to
   end; if it must run in the foreground, give the tool its longest timeout and pass
   `--timeout <minutes>` below that limit, so that the command ends on its own. Only its exit
   code decides. On exit 0, its last line is `head <sha>`, the commit it judged; merge that
   commit and nothing newer, from the iteration's worktree, `../worktrees/<domain>-<iteration>`:

   ```bash
   gh pr merge <number> --merge --match-head-commit <sha> --delete-branch
   ```

   Run there, `gh` deletes the branch on GitHub and leaves the worktree and its branch, which step 8
   goes on with. It suggests removing both: do not. Run from anywhere else, it removes the worktree
   itself.

   On any other exit, if the run was cut off before it ended, or if the merge refuses because
   the head moved, do not merge, do not run it again on your own, and do not continue to step 8.
   Show the report, leave the pull request open, and tell the user what happened: 1, a check
   failed, and the report links it; 2, the time limit was reached with checks still running,
   waiting for approval, or with no workflow run of the pull request at all, as when it has
   conflicts; 3, no answer could be given, `gh` missing or signed out, the pull request not
   open, or a head commit pushed by the bridge whose checks did not run. On that last one, when the
   report says they wait for approval, someone with write access approves them on the pull request,
   and `ccgh checks` then judges them. When they did not run at all, it answers the same every time:
   say so, and that merging is then the human's call, once they have looked at the checks of the
   commit before it. Then close with what the human types to finish, each on its own line:
   `ccgh checks <number>` unless no check ran on a head the bridge pushed, the merge above with the
   sha of the head they decided to merge, the commands of step 8, both from the iteration's
   worktree, and `/ccgh:launch-iteration $reference`.
   The human approved the iteration at the promotion prompt and is not asked to approve it again;
   the checks are a gate of their own, and only the human may merge past them.

8. Bring the iteration's branch up to the updated base branch, in the same worktree, so the work can
   start:

   ```bash
   git fetch origin
   git merge --ff-only origin/"$(ccgh base)"
   ```

   The branch is merged, so this only moves it forward. When git refuses, the branch holds a commit
   the pull request did not carry: stop and show it, never reset the branch.

   Do not remove the worktree. The session may stand in it, and Windows does not delete a directory
   in use: git empties it, then fails, and the hooks refuse every command run outside a repository.
   Tell the user the directory to `cd` into.

9. Report the merged pull request URL, and remind the user that `ready` creates no issue. The
   iteration waits in the backlog until `/ccgh:launch-iteration`.

10. Close with the next action as a command on its own line, never as a sentence describing
    it:

    ```
    /ccgh:launch-iteration $reference
    ```

## Writing the body

Concise and factual. No preamble, no restating the workflow, no summary of what the reader
can see in the diff. Four parts, nothing else:

- One sentence saying what the iteration delivers, taken from the specification's problem
  and goals, not copied verbatim from its title.
- The counts that matter: number of tasks, dependencies (with their status), impacted
  domains. Omit a line that would say "none".
- Anything a reviewer would otherwise have to discover: a risk the specification records, a
  decision that was contested, a deliberate non-goal likely to be mistaken for an omission.
- The single line `No issue created; /ccgh:launch-iteration does that.`

Aim for something a reviewer reads in fifteen seconds. If a sentence does not change what
they would do, cut it.

The specification and its tasks reach the base branch now rather than when the iteration ships,
because the bridge writes `blob/<base>/...` links into every issue it creates. A specification that
stayed on its branch would leave every one of those links broken until the merge.

Never edit `status` in a specification yourself. The promotion command is the only writer,
and a hook will refuse the attempt.
