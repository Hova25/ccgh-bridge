---
title: Adoption follows the base
order: 2
issue: 151
github:
  state: closed
  pr: 156
  merged_at: "2026-12-19T18:12:42Z"
  synced_at: "2026-12-19T19:17:05.389Z"
---

# Adoption follows the base

`ccgh init` refuses to adopt a repository whose clone is not on `main`, cuts the adoption branch
from `main`, and writes `main` into the four workflow triggers, the `CLAUDE.md` block and the
adoption iteration. After this task, adopting detects the default branch, refuses in one line
when it cannot, works from that branch and records it as `base` in `ccgh.json`; every file
`init` writes names the base instead of `main`. A repository with no `base` gets byte for byte
what it gets today, which this repository proves by regenerating its own copies with no diff.

**Files**

- Modify: `src/commands/init.ts` — the base is resolved, checked, recorded and written
- Modify: `src/commands/init.test.ts`
- Modify: `src/commands/adoption.ts` — `adoptionContent` takes the base
- Modify: `src/commands/adoption.test.ts` — calls pass `base: "main"`
- Modify: `src/workflows/ccgh-push.yml`, `src/workflows/ccgh-sync.yml`,
  `src/workflows/ccgh-validate.yml`, `src/workflows/optional/ccgh-pages.yml` — `__BASE__`
- Modify: `src/templates/claude-md.md` — `__BASE__`
- Modify: `src/templates/adoption/brainstorm.md`, `src/templates/adoption/spec.md` — `__BASE__`
- Modify: `README.md` — the `base` key, in the paragraph on `ccgh.json`

**Interfaces**

- Consumes: `baseBranch`, `detectBase`, `shellRun` and `Run` from task 1.
- Produces: `adoptionContent({ now, proposal, base })`; `ccgh.json` written by an adoption always
  carries `base`. Task 5 calls `run` with an extra optional `diagnose`; this task leaves `run`'s
  signature unchanged.

- [ ] **Write the failing test**

In `src/commands/init.test.ts`, inside `describe("ccgh init on a repository that has not adopted
ccgh", …)`, give every clone an `origin/HEAD` the way a real clone has one, at the end of the
`beforeEach`:

```ts
    git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
    git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
```

and add, in the same `describe`:

```ts
  it("records the branch it adopted from as base", async () => {
    expect(await run({ argv: [], cwd: clone })).toBe(0);

    const inside = join(base, "worktrees", worktrees()[0] ?? "");

    expect(JSON.parse(await readFile(join(inside, "ccgh.json"), "utf8")).base).toBe("main");
  });

  it("adopts a repository whose default branch is not main, and writes that branch everywhere", async () => {
    git(["branch", "-m", "main", "trunk"]);
    git(["update-ref", "refs/remotes/origin/trunk", "HEAD"]);
    git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk"]);

    expect(await run({ argv: [], cwd: clone })).toBe(0);

    const inside = join(base, "worktrees", worktrees()[0] ?? "");
    const read = (file: string) => readFile(join(inside, file), "utf8");

    expect(JSON.parse(await read("ccgh.json")).base).toBe("trunk");
    expect(await read(".github/workflows/ccgh-validate.yml")).toContain("branches: [trunk]");
    expect(await read(".github/workflows/ccgh-sync.yml")).toContain("branches: [trunk]");
    expect(await read(".github/workflows/ccgh-push.yml")).toContain('[trunk, "fix/**"]');
    expect(await read("CLAUDE.md")).toContain("Never commit directly to `trunk`");
    expect(git(["rev-parse", "--abbrev-ref", "HEAD"])).toBe("trunk");
    expect(git(["merge-base", "--is-ancestor", "trunk", "HEAD"], inside)).toBe("");
  });

  it("refuses, writing nothing, when it cannot tell the default branch", async () => {
    git(["symbolic-ref", "--delete", "refs/remotes/origin/HEAD"]);

    // No origin/HEAD, and gh cannot answer for a clone with no remote.
    expect(await run({ argv: [], cwd: clone })).toBe(1);
    expect(worktrees()).toEqual([]);
  });

  it("takes the base ccgh.json already names over what it would detect", async () => {
    git(["branch", "-m", "main", "develop"]);
    await writeFile(join(clone, "ccgh.json"), '{ "base": "develop" }\n', "utf8");
    git(["add", "ccgh.json"]);
    git(["commit", "-q", "-m", "name the base"]);

    expect(await run({ argv: [], cwd: clone })).toBe(0);
  });
```

Rename the case `refuses a clone that is not on main` to `refuses a clone that is not on its
base`; its body is unchanged.

In `describe("ccgh init", …)`, add:

```ts
  it("writes the base ccgh.json names into every workflow and into CLAUDE.md, adding nothing", async () => {
    const named = '{ "base": "trunk", "site": "https://x.github.io/r" }\n';
    await writeFile(join(root, "ccgh.json"), named, "utf8");

    await run({ argv: [], cwd: root });

    for (const name of await readdir(join(root, workflows))) {
      const written = await readFile(join(root, workflows, name), "utf8");

      expect(written, name).not.toMatch(/\bmain\b/);
    }

    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).not.toContain("`main`");
  });

  it("adds no base on a re-run, so a repository adopted before the key is left as it was", async () => {
    await run({ argv: [], cwd: root });

    expect(JSON.parse(await readFile(join(root, "ccgh.json"), "utf8")).base).toBeUndefined();
    expect(await readFile(join(root, workflows, "ccgh-validate.yml"), "utf8")).toContain(
      "branches: [main]",
    );
  });
```

`ccgh.json` written above keeps `"action"` and `"language"` absent, so `init` rewrites it; that
is expected and not what the case checks.

- [ ] **Run it to verify it fails**

```bash
bun test src/commands/init.test.ts src/commands/adoption.test.ts
```

Expected: FAIL; the trunk clone is refused as "not on main", no `base` is recorded, and the
workflows still say `main`.

- [ ] **Write the implementation**

Templates: in `src/workflows/ccgh-push.yml` write `branches-ignore: [__BASE__, "fix/**"]`; in
`ccgh-sync.yml`, `ccgh-validate.yml` and `optional/ccgh-pages.yml` write `branches: [__BASE__]`;
in `ccgh-sync.yml` the comment on line 8 says `can read a base branch`. In
`src/templates/claude-md.md` and in `src/templates/adoption/brainstorm.md` and `spec.md`, every
`` `main` `` that names the branch becomes `` `__BASE__` ``.

In `src/commands/adoption.ts`, `adoptionContent` takes `base: string` beside `now` and `proposal`,
and `fill` gains `.replaceAll("__BASE__", base)`. In `src/commands/adoption.test.ts`, every call
passes `base: "main"`.

In `src/commands/init.ts`:

```ts
import { baseBranch, configuration } from "../configuration";
import { detectBase, shellRun } from "../default-branch";
```

`writeInstructions` takes `base: string` and replaces `__BASE__` as it replaces `__CONTENT__`:

```ts
  const block = `${begin}\n\n${template
    .replaceAll("__CONTENT__", content)
    .replaceAll("__BASE__", base)
    .trimEnd()}\n\n${end}`;
```

`install` takes an optional `adopted?: string`, the base an adoption resolved:

```ts
const install = async ({
  argv,
  cwd,
  adopted,
}: {
  argv: string[];
  cwd: string;
  adopted?: string;
}): Promise<number> => {
  const repository = repositoryRoot({ from: cwd });
  const settings = configuration({ from: cwd });
  const base = adopted ?? baseBranch({ from: cwd });
```

The workflow body becomes
`(await readFile(join(source, name), "utf8")).replaceAll("__ACTION__", action).replaceAll("__BASE__", base)`.
`ccgh.json` records the base only when an adoption resolved it:

```ts
  const next = {
    ...current,
    action,
    ...(adopted ? { base: adopted } : {}),
    language: current.language ?? { refuse: [] },
  };

  if (
    current.action !== action ||
    current.language === undefined ||
    (adopted !== undefined && current.base !== adopted)
  ) {
    await writeFile(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  }
```

and `writeInstructions({ repository, cwd, base })` is called with it.

`adoptionRefusal` takes `base: string`; its branch check reads:

```ts
  if (current !== base) return `the clone is on ${current}; run ccgh init from ${base}`;
```

and its first message ends `commit something to ${base} first`. `adopt` resolves the base before
anything else is checked or written:

```ts
const adopt = async ({ argv, cwd }: { argv: string[]; cwd: string }): Promise<number> => {
  const repository = repositoryRoot({ from: cwd });
  const base = configuration({ from: repository }).base ?? detectBase({ repository, run: shellRun });

  // Refused rather than defaulted: main is exactly the guess that breaks the repositories whose
  // branch is something else.
  if (!base) {
    process.stderr.write(
      'refusing to adopt: cannot tell the default branch; add "base": "<branch>" to ccgh.json\n',
    );

    return 1;
  }

  const content = contentDirectory({ from: repository });
  const plan = adoptionContent({
    now: new Date(),
    proposal: checkProposal({ repository }),
    base,
  });
```

then `adoptionRefusal({ repository, branch, worktree, base })`, the worktree is cut with
`["worktree", "add", "-q", worktree, "-b", branch, base]`, and `install({ argv, cwd: worktree,
adopted: base })`.

In `README.md`, where `ccgh.json`'s keys are described, add: `base` names the branch ccgh guards,
opens pull requests against and triggers its workflows on. `ccgh init` writes it when it adopts a
repository; without it, ccgh uses `main`. After changing it, run `ccgh init` again.

- [ ] **Run the tests to verify they pass**

```bash
bun test src/commands/init.test.ts src/commands/adoption.test.ts
bun bin/ccgh init --from ./
git status --short .github CLAUDE.md ccgh.json
bun run verify
```

Expected: PASS, and `git status` lists nothing under `.github`, `CLAUDE.md` or `ccgh.json`: with
no `base`, regenerating this repository changes no byte.

- [ ] **Commit**

```bash
git add src/commands/init.ts src/commands/init.test.ts src/commands/adoption.ts src/commands/adoption.test.ts src/workflows src/templates README.md
git commit -m "Adopt from the repository's default branch and write it everywhere"
```
