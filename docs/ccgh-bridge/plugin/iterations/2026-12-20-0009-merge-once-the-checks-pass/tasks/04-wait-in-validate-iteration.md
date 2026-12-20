---
title: Wait in validate iteration
order: 4
issue: 193
github:
  state: closed
  pr: 197
  merged_at: 2026-12-20T12:02:01Z
  synced_at: 2026-12-20T12:09:46.702Z
---

# Wait in validate iteration

`/ccgh:validate-iteration` stops merging the pull request it has just opened before any check
has run on it. Step 7 reads the pull request's number and runs `ccgh checks <number>` in the
background, or in the foreground with the tool's longest timeout and `--timeout` below it,
since the wait can outlast a foreground command. On exit 0 only, it merges the commit the command judged, with
`gh pr merge <number> --merge --match-head-commit <sha> --delete-branch`, so that a commit
pushed after the verdict is refused rather than merged unchecked. On any other code, a run cut
off before it ended, or a merge refused because the head moved, it stops without running the
command again, shows the report, leaves the pull request open, says what the code means, and
closes with the commands the human types to finish; on a head the bridge pushed it says that
merging is the human's call. The sentence "the pull request is a record, not a second gate" goes: the
human's approval is still not asked twice, but the checks are now a gate. A task of its own
because it changes what every repository that installs the plugin does at validation, and it
can only land once the command exists. The number and the sha are written into the commands
rather than kept in shell variables, because the model may run them in separate shells.

**Files**

- Modify: `skills/validate-iteration/SKILL.md`
- Test: `tests/plugin.test.ts`

**Interfaces**

- Consumes: from task 3, the command `ccgh checks <number>`, its exit codes (0 passed, 1
  failed, 2 time limit reached, 3 no answer) and its last line on 0, `head <sha>`.
- Produces: nothing a later task relies on.

- [ ] **Write the failing test**

In `tests/plugin.test.ts`, after the `describe("every skill", …)` block:

```ts
describe("validating an iteration", () => {
  // The merge used to follow the pull request at once, before any check had run on it, so a
  // validation that broke the content reached the base branch unread.
  it("waits for the pull request's checks and merges only the head they judged", async () => {
    const body = await readFile(join(root, "skills", "validate-iteration", "SKILL.md"), "utf8");
    const wait = body.indexOf("ccgh checks <number>");
    const merge = body.indexOf(
      "gh pr merge <number> --merge --match-head-commit <sha> --delete-branch",
    );

    expect(wait).toBeGreaterThan(-1);
    expect(merge).toBeGreaterThan(wait);
    expect(body).not.toContain("gh pr merge --merge");
    expect(body).not.toContain("not a second gate");
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test tests/plugin.test.ts
```

Expected: FAIL, `validating an iteration > waits for the pull request's checks and merges only
the head they judged`, with `Expected: > -1` and `Received: -1`.

- [ ] **Write the implementation**

In `skills/validate-iteration/SKILL.md`, step 7 becomes:

````markdown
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
   commit and nothing newer:

   ```bash
   gh pr merge <number> --merge --match-head-commit <sha> --delete-branch
   ```

   On any other exit, if the run was cut off before it ended, or if the merge refuses because
   the head moved, do not merge, do not run it again on your own, and do not continue to step 8.
   Show the report, leave the pull request open, and tell the user what happened: 1, a check
   failed, and the report links it; 2, the time limit was reached with checks still running,
   waiting for approval, or with no workflow run of the pull request at all, as when it has
   conflicts; 3, no answer could be given, `gh` missing or signed out, the pull request not
   open, or a head commit pushed by the bridge. On that last one the checks that matter did not
   run and `ccgh checks` will answer the same every time: say so, and that merging is then the
   human's call, once they have looked at the checks of the commit before it. Then close with
   what the human types to finish, each on its own line: `ccgh checks <number>` unless the head
   was pushed by the bridge, the merge above with the sha of the head they decided to merge, the
   commands of step 8, and `/ccgh:launch-iteration $reference`. The human approved the iteration
   at the promotion prompt and is not asked to approve it again; the checks are a gate of their
   own, and only the human may merge past them.
````

- [ ] **Run the tests to verify they pass**

```bash
bun test tests/plugin.test.ts
bun run verify
```

Expected: PASS, 24 tests in `tests/plugin.test.ts`, then `verify` exits 0.

- [ ] **Commit**

```bash
git add skills/validate-iteration/SKILL.md tests/plugin.test.ts
git commit -m "Merge a validation only once its checks pass"
```
