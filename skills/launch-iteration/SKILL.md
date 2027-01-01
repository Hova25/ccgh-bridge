---
name: launch-iteration
description: Launch a ready iteration, creating one GitHub issue per task
arguments: [reference]
disable-model-invocation: true
---

Promote `$reference` from `ready` to `active`.

1. Run the dry run and show its complete output to the user:

   ```bash
   ccgh promote $reference --to active --dry-run
   ```

2. If it reports blockers, stop and name what blocks the launch. A dependency that is not
   `shipped` is the most common cause; say which one and what state it is in.

3. If it succeeds, list every task title that is about to become a GitHub issue, numbered,
   exactly as the dry run printed them. The user must see the full list before approving:
   this is the promise that no issue ever appears unseen.

4. Then run the real promotion:

   ```bash
   ccgh promote $reference --to active
   ```

   This raises an approval prompt. If the user declines, report it plainly and change
   nothing. The promotion only writes the specification: nothing is committed or pushed yet.

5. Commit the promoted specification on the iteration's branch, in its worktree,
   `../worktrees/<domain>-<iteration>`, and push it. The content directory is
   `docs/ccgh-bridge/` unless `ccgh.json` names another one:

   ```bash
   git add docs/ccgh-bridge
   ```

   ```bash
   git commit -m "docs(<domain>): launch <iteration>"
   ```

   ```bash
   git push -u origin HEAD
   ```

   Never commit files belonging to another iteration alongside it. On a relaunch the branch
   already carries the bridge's earlier commits: pull before committing, or the push is
   rejected.

6. Explain what happens next. The `ccgh-push` workflow reacts to that **push**, not to a
   merge: it opens one issue per task and commits their numbers back onto the same branch, as
   `github-actions[bot]`, usually within a minute. Pull before pushing again.

   Say this plainly, because it is the opposite of what it looks like: the issues exist as soon
   as the push lands, before any task is merged, and abandoning the branch would leave them
   open. They close when the pull request that ships the iteration is merged into the base
   branch, through the `Closes` lines `/ccgh:ship-iteration` writes.

   The bridge's commit starts no workflow run of its own, because GitHub starts none for a
   push made with `GITHUB_TOKEN`: no check appears on it, and that is expected.

   `ccgh init` writes that workflow. In a repository that has not run it, no issue is created
   and the numbers stay `null`; say so rather than waiting for them.

7. Close with the next action as a command on its own line, never as a sentence describing
   it: after a launch, the branch of the first task, created in the iteration's worktree once
   the bridge's commit is pulled:

   ```bash
   git pull --ff-only
   git switch -c task/<nn>-<slug>
   ```

   `<nn>-<slug>` is the name of the task's file without `.md`, and every later task names its
   branch the same way. Never name one `$reference/<nn>-<slug>`: git refuses it while the
   iteration's branch exists, and the commit hook knows a task by `task/`. If nothing is required
   from the user, say so in as many words.

## The pull request of a task

It goes into the iteration's branch, never the base:

```bash
gh pr create --base $reference --title "<title>" --body-file <file>
```

Its body carries the `issue` number of the task's file, on a line of its own:

```
Closes #<issue>
```

The bridge reads that line at the merge and records the pull request in the task. Without it the
task stays open, and `/ccgh:ship-iteration` stops there; add it with `gh pr edit` before the merge.
The issue closes later, when the iteration reaches the base branch. When `issue` is `null`, no
workflow created one: leave the line out.

Before merging with `--delete-branch`, switch the worktree back to the iteration's branch: `gh` also
removes the worktree that has the merged branch checked out.

Never edit `status` in a specification yourself, and never create issues by hand. Both have
exactly one writer.
