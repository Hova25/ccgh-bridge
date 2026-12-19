---
title: Skills ask for the base
order: 4
issue: 153
github:
  state: closed
  pr: 158
  merged_at: "2026-12-19T19:00:45Z"
  synced_at: "2026-12-19T19:17:05.389Z"
---

# Skills ask for the base

Four skills hand the model commands that name `main`: `open-fix` and `open-iteration` switch to
it and branch from it, `validate-iteration` cuts the work branch from it, `ship-iteration` and
`open-fix` open pull requests against it. Run in a repository on `trunk`, each of them fails or,
worse, opens a pull request against a branch nobody merges. Skills belong to the plugin, not to a
repository, so `ccgh init` cannot write the name into them: they ask for it with `$(ccgh base)`,
and their prose says "the base branch". A test keeps any command block of any skill from naming
`main` again.

**Files**

- Modify: `skills/open-fix/SKILL.md`
- Modify: `skills/open-iteration/SKILL.md`
- Modify: `skills/validate-iteration/SKILL.md`
- Modify: `skills/ship-iteration/SKILL.md`
- Modify: `skills/launch-iteration/SKILL.md` — prose only
- Modify: `tests/plugin.test.ts`

**Interfaces**

- Consumes: the `ccgh base` command from task 1.
- Produces: nothing other tasks rely on.

- [ ] **Write the failing test**

In `tests/plugin.test.ts`, inside `describe("every skill", …)`:

```ts
  // A skill is shared by every repository that installs the plugin, so a branch name written in
  // one is right for some of them only. The command asks the repository instead.
  it("names no branch in the commands it hands the model, and asks ccgh for the base", async () => {
    for (const name of await readdir(join(root, "skills"))) {
      const body = await readFile(join(root, "skills", name, "SKILL.md"), "utf8");
      const blocks = [...body.matchAll(/```bash\n([\s\S]*?)```/g)].map(([, code = ""]) => code);

      for (const code of blocks) expect(code, name).not.toMatch(/\bmain\b/);
    }

    for (const name of ["open-fix", "open-iteration", "validate-iteration", "ship-iteration"]) {
      const body = await readFile(join(root, "skills", name, "SKILL.md"), "utf8");

      expect(body, name).toContain("$(ccgh base)");
    }
  });
```

`readdir` and `readFile` are already imported from `node:fs/promises`, and `root` is the
repository root the file defines.

- [ ] **Run it to verify it fails**

```bash
bun test tests/plugin.test.ts
```

Expected: FAIL on `open-fix`, whose first command block runs `git switch main`.

- [ ] **Write the implementation**

`skills/open-fix/SKILL.md`, step 1:

````markdown
1. Cut the branch from the updated base branch, which `ccgh base` prints:

   ```bash
   git switch "$(ccgh base)" && git pull --ff-only
   git worktree add ../worktrees/fix-<domain>-<slug> -b fix/$target "$(ccgh base)"
   cd ../worktrees/fix-<domain>-<slug>
   ```
````

and in the same step, "and the clone stays on `main`" becomes "and the clone stays on the base
branch". Step 5 reads "Open the pull request against the base branch, labelled with the domain:"
and its command is `gh pr create --base "$(ccgh base)" --label <domain>`.

`skills/open-iteration/SKILL.md`, step 2:

````markdown
2. Cut the branch and its worktree from the updated base branch, which `ccgh base` prints, and
   move into it:

   ```bash
   git switch "$(ccgh base)" && git pull --ff-only
   git worktree add ../worktrees/<domain>-<prefix>-<slug> -b <domain>/<prefix>-<slug> "$(ccgh base)"
   cd ../worktrees/<domain>-<prefix>-<slug>
   ```
````

`skills/validate-iteration/SKILL.md`, step 8:

````markdown
8. Hand back a branch cut from the updated base branch, so the work can start:

   ```bash
   git switch "$(ccgh base)" && git pull --ff-only
   git worktree add ../worktrees/<domain>-<iteration> -b $reference "$(ccgh base)"
   ```

   The worktree the iteration was written in was cut from the old base branch and its branch is
   now merged.
````

followed by the rest of that paragraph unchanged; and lines 101–102, "the specification and its
tasks reach `main` now" and "`blob/main/...` links", say "reach the base branch now" and
"`blob/<base>/...` links".

`skills/ship-iteration/SKILL.md`: the description and the opening paragraph say "the base branch"
where they say `main`; step 4's inline check is ``gh pr list --head <reference> --base "$(ccgh
base)" --state open`` and its command is:

```bash
gh pr create --base "$(ccgh base)" --head <reference> --label <domain> --title "Ship <reference>" --body "<the body described below>"
```

Step 5 says "fire at the merge into the base branch" and "pull request to the base branch".

`skills/launch-iteration/SKILL.md`, line 39: "The merge into `main`" becomes "The merge into the
base branch".

- [ ] **Run the tests to verify they pass**

```bash
bun test tests/plugin.test.ts
grep -rn "\bmain\b" skills
bun run verify
```

Expected: PASS, and `grep` finds no `main` left that names the branch.

- [ ] **Commit**

```bash
git add skills tests/plugin.test.ts
git commit -m "Have the skills ask ccgh for the base branch"
```
