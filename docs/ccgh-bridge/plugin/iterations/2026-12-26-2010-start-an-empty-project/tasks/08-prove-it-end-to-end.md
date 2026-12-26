---
title: Prove it end to end
order: 8
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Prove it end to end

Follow the steps `ccgh init` gives, on throwaway repositories, and replace what the brainstorm only reasoned
about with what was seen. Three things were never observed on GitHub: which workflows run on the first
push, whether the ruleset is accepted after it, and whether the first iteration then opens normally. A step
that fails becomes a repair of the task it belongs to, with a test, before this one ends.

Creating, changing and deleting anything on GitHub is done by the maintainer, or by Claude after an explicit
agreement for that one action. No real project is used, and nothing private is written down.

**Files**

- Modify: `docs/ccgh-bridge/plugin/iterations/2026-12-26-2010-start-an-empty-project/brainstorm.md`, the
  section *What CI does with the first push*

**Interfaces**

- Consumes: `ccgh init` in an empty repository, `ccgh scaffold task … --checks` and `ccgh doctor`, from
  tasks 1 to 6; this branch pushed, so that the workflows of the trial can reach its action.
- Produces: the proof, in the brainstorm, that the table on CI and the order of the steps are right.

- [ ] **Write the failing test**

The test is the table of the brainstorm, read as expectations. Each line is false until it has been seen:

| Step | Expected |
| --- | --- |
| `ccgh init` in an empty local repository | exit 0, the files staged, nothing committed |
| `git commit -m "Start with ccgh"` asked of Claude | the hook asks, and names the branch and the files |
| a second commit on the base, asked of Claude | refused |
| first push | `ccgh-validate` passes with an annotation on `check`; `ccgh-sync` runs and mirrors nothing; `ccgh-push` and `ccgh-fixes` do not run |
| Actions' setting | accepted; `default_workflow_permissions` still reads `read` |
| `--delete-branch-on-merge` | the repository answers `true` |
| ruleset, private repository on a free account | refused with 403, and `ccgh doctor` gives the `note` |
| ruleset, where the plan allows it | created; a push straight to the base is refused; a pull request merges only once `validate` passes |
| first iteration | opens in its own worktree, takes the checks task, passes `ccgh validate` |

- [ ] **Run it to verify it fails**

Before the trial, the brainstorm says that nothing ran on GitHub:

```bash
grep -n "Nothing ran on GitHub" docs/ccgh-bridge/plugin/iterations/2026-12-26-2010-start-an-empty-project/brainstorm.md
```

Expected: one line.

- [ ] **Write the implementation**

1. Locally, in a new directory, with this branch's own copy and its action pinned to the pushed commit:

   ```bash
   git init -b main
   bun <worktree>/bin/ccgh init --from Hova25/ccgh-bridge@<full sha of this branch>
   ```

   Compare the output with the specification. Run it a second time: the same files, nothing doubled. Then
   once more in a directory holding a fake `.env`, a `README.md`, a `CLAUDE.md` and a
   `.claude/settings.json`: the secret first, the README untouched, the additions shown.

2. In a Claude Code session opened there, ask for the first commit, then for a second one on `main`.

3. With the maintainer's agreement, follow steps 2 to 6 of the output, one at a time, on a private throwaway
   repository. After the push, read the runs:

   ```bash
   gh run list --json workflowName,event,conclusion
   gh api 'repos/{owner}/{repo}/actions/permissions/workflow'
   ccgh doctor
   ```

4. The line on the plan that allows rulesets needs GitHub Pro or a public repository. The maintainer decides
   whether to provide one; ccgh never gives the command. Without it, that line is written as not proven,
   with the reason.

5. Open the first iteration with `/ccgh:open-iteration`, then add the checks task:

   ```bash
   ccgh scaffold task <domain>/<iteration> configure-the-checks --checks
   ccgh validate
   ```

6. In the brainstorm, with the Edit tool, replace the paragraph that starts with "This table comes from a
   local trial" by what was seen: the date, the versions of git, gh and Claude Code, and each line of the
   table above with its result. Correct the CI table wherever GitHub disagreed. Leave out the repository's
   name and every personal detail.

7. The maintainer deletes the throwaway repository, or agrees to its deletion.

- [ ] **Run the tests to verify they pass**

The command of the second step now prints nothing, and:

```bash
bun bin/ccgh validate
```

Then, before pushing, `bun run verify`. The pull request's checks pass on Linux, Windows and macOS.

- [ ] **Commit**

```bash
git add docs/ccgh-bridge
```

```bash
git commit -m "Record what the end-to-end trial showed"
```
