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
push, whether the ruleset is accepted after it and then holds, and whether the first iteration opens
normally. A step that fails becomes a repair of the task it belongs to, with a test, before this one ends.

The GitHub repository of the trial is **public**, because a free account has rulesets on public repositories
only. The maintainer creates it, empty, and deletes it at the end; ccgh never gives a command for either. Every
other action on GitHub is done by the maintainer, or by Claude after an explicit agreement for that one
action.

Since anyone can read that repository while it exists, nothing private enters it: no code of a real project,
no secret, not even a fake one, and commits signed with GitHub's `noreply` address.

**Files**

- Modify: `docs/ccgh-bridge/plugin/iterations/2026-12-26-2010-start-an-empty-project/brainstorm.md`, the
  section *What CI does with the first push*

**Interfaces**

- Consumes: `ccgh init` in an empty repository, `ccgh scaffold task … --checks` and `ccgh doctor`, from
  tasks 1 to 6; this branch pushed, so that the workflows of the trial can reach its action.
- Produces: the proof, in the brainstorm, that the table on CI and the order of the steps are right.

- [ ] **Write the failing test**

The test is this table, read as expectations. Each line is false until it has been seen:

| Step | Expected |
| --- | --- |
| `ccgh init` in an empty local repository, without a remote | exit 0, the files staged, nothing committed, the private command shown and no public one |
| `ccgh init` again, once the empty public repository is the remote | the same files; the base comes from GitHub; step 2 is now `git push -u origin main` |
| the first commit, asked of Claude | the hook asks, and names the branch and the files |
| a second commit on the base, asked of Claude | refused |
| first push | `ccgh-validate` passes with an annotation on `check`; `ccgh-sync` runs and mirrors nothing; `ccgh-push` and `ccgh-fixes` do not run |
| Actions' setting | accepted; `default_workflow_permissions` still reads `read` |
| `--delete-branch-on-merge` | the repository answers `true` |
| the ruleset, sent after the push | created; it reads back active, with no bypass, and `validate` from the integration 15368 |
| a push straight to the base, by the owner | refused by GitHub |
| a forced push to the base, and its deletion, by the owner | refused by GitHub |
| a pull request whose `validate` fails | cannot be merged, by the owner either |
| the first iteration | opens in its own worktree, takes the checks task, passes `ccgh validate`; its pull request can be merged once `validate` passes |
| `ccgh doctor` | `ok` on the required check; `warn` on `check` until the task is done |

- [ ] **Run it to verify it fails**

Before the trial, the brainstorm says that nothing ran on GitHub:

```bash
grep -n "Nothing ran on GitHub" docs/ccgh-bridge/plugin/iterations/2026-12-26-2010-start-an-empty-project/brainstorm.md
```

Expected: one line.

- [ ] **Write the implementation**

Below, `ccgh` stands for this branch's own copy, `bun <worktree>/bin/ccgh`, and Claude Code is started with
`claude --plugin-dir <worktree>`, the installed ccgh disabled, so that the hooks tried are this branch's too.

1. Locally first, in a new directory that will never have a remote, holding a fake `.env`, a `README.md`, a
   `CLAUDE.md` and a `.claude/settings.json`: run `git init -b main`, then `ccgh init`. The secret comes
   first, the README is untouched, the additions are shown. Run it a second time: nothing is doubled.

2. In another new directory, the one of the trial:

   ```bash
   git init -b main
   git config user.email <the maintainer's noreply address>
   ccgh init --from Hova25/ccgh-bridge@<full sha of this branch>
   ```

   The action is pinned to the pushed commit, so that the workflows run this branch's engine.

3. The maintainer creates the repository on github.com: public, with no README, no `.gitignore` and no
   licence, so that it has no commit. Then:

   ```bash
   git remote add origin <its url>
   ccgh init --from Hova25/ccgh-bridge@<full sha of this branch>
   ```

4. In Claude Code, opened there, ask for the first commit, then for a second one on `main`. Undo nothing: the
   second one is refused before it exists.

5. With the maintainer's agreement for each, follow steps 2 to 6 of the output, in their order. After the
   push, and after each setting, read what GitHub says:

   ```bash
   gh run list --json workflowName,event,conclusion
   gh api 'repos/{owner}/{repo}/actions/permissions/workflow'
   gh api 'repos/{owner}/{repo}' --jq .delete_branch_on_merge
   gh api 'repos/{owner}/{repo}/rulesets' --jq '.[].id'
   gh api 'repos/{owner}/{repo}/rulesets/<id>'
   ccgh doctor
   ```

6. Prove that the ruleset holds against the owner. The maintainer makes, in their own terminal, an empty commit
   on `main` and pushes it; then a forced push; then the deletion of `main` on the remote. GitHub refuses the
   three. Put the local `main` back on `origin/main` afterwards.

7. Open a pull request that adds one source file belonging to no iteration: `validate` fails and
   `gh pr merge --merge` is refused. Close it.

8. Open the first iteration with `/ccgh:open-iteration`, then add the checks task:

   ```bash
   ccgh scaffold task <domain>/<iteration> configure-the-checks --checks
   ccgh validate
   ```

   Open its pull request: it cannot be merged before `validate` has passed, and can be afterwards.

9. In the brainstorm, with the Edit tool, replace the paragraph that starts with "This table comes from a
   local trial" by what was seen: the date, the versions of git, gh and Claude Code, and each line of the
   table above with its result. Correct the CI table wherever GitHub disagreed. Leave out the repository's
   name and every personal detail.

   Say what this trial does not cover: `gh repo create … --private`, since the maintainer creates the
   repository by hand, and the refusal of rulesets on a private repository of a free account, which was seen
   on 2026-12-26 as a 403 and is held by a test of `ccgh doctor`.

10. The maintainer deletes the repository. The directories of the trial are removed.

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
