---
title: Wait in validate iteration
order: 4
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Wait in validate iteration

`/ccgh:validate-iteration` stops merging the pull request it has just opened before any check
has run on it. Step 7 reads the pull request's number, runs `ccgh checks <number>`, merges with
`gh pr merge <number> --merge --delete-branch` on exit 0 only, and on any other code stops,
shows the report, leaves the pull request open and tells the human what the code means. The
sentence "the pull request is a record, not a second gate" goes: the human's approval is still
not asked twice, but the checks are now a gate. A task of its own because it changes what every
repository that installs the plugin does at validation, and it can only land once the command
exists. The number is written in both commands rather than kept in a shell variable, because
the model may run them in separate shells.

**Files**

- Modify: `skills/validate-iteration/SKILL.md`
- Test: `tests/plugin.test.ts`

**Interfaces**

- Consumes: from task 3, the command `ccgh checks <number>` and its exit codes: 0 passed, 1
  failed, 2 time limit reached, 3 no answer.
- Produces: nothing a later task relies on.

- [ ] **Write the failing test**

In `tests/plugin.test.ts`, after the `describe("every skill", …)` block:

```ts
describe("validating an iteration", () => {
  // The merge used to follow the pull request at once, before any check had run on it, so a
  // validation that broke the content reached the base branch unread.
  it("waits for the pull request's checks and merges only after them", async () => {
    const body = await readFile(join(root, "skills", "validate-iteration", "SKILL.md"), "utf8");
    const wait = body.indexOf("ccgh checks <number>");
    const merge = body.indexOf("gh pr merge <number> --merge --delete-branch");

    expect(wait).toBeGreaterThan(-1);
    expect(merge).toBeGreaterThan(wait);
    expect(body).not.toContain("not a second gate");
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test tests/plugin.test.ts
```

Expected: FAIL, `validating an iteration > waits for the pull request's checks and merges only
after them`: expected a position above -1, received -1.

- [ ] **Write the implementation**

In `skills/validate-iteration/SKILL.md`, step 7 becomes:

````markdown
7. Wait for the checks of the pull request, then merge it only if they pass. Read its number,
   and pass that number, digits only, to both commands:

   ```bash
   gh pr view --json number --jq .number
   ccgh checks <number>
   ```

   `ccgh checks` prints a line each time the checks change and waits up to 20 minutes. On exit
   0, merge:

   ```bash
   gh pr merge <number> --merge --delete-branch
   ```

   On any other exit, do not merge and do not continue to step 8. Show its report, leave the
   pull request open, and tell the user what the code means and what they can do: 1, a check
   failed, and the report links it; 2, the time limit was reached with checks still running or
   waiting for approval; 3, no answer could be given, `gh` missing or signed out, the pull
   request not open, or a head commit pushed by the bridge, on which the checks that matter did
   not run. The human approved the iteration at the promotion prompt and is not asked to approve
   it again; the checks are a gate of their own, and only the human may merge past them.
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
