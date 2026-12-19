---
title: Bridge and hook follow the base
order: 3
issue: 152
github:
  state: closed
  pr: 157
  merged_at: "2026-12-19T18:34:21Z"
  synced_at: "2026-12-19T19:17:05.390Z"
---

# Bridge and hook follow the base

The bridge links every issue to `blob/main/…`, lists a fix branch's records against
`origin/main...HEAD`, and, when an iteration branch is gone, starts its own pull request from
`main` and opens it against `main`. The hook that refuses commits on the default branch only
knows `main`. This task makes all of them read the base, so that a repository on `trunk` gets
working links, fix issues, ship pull requests and a guarded branch. Each function keeps `main`
as its default, so every existing caller and test reads as the repository without a `base`.

**Files**

- Modify: `src/commands/bridge.ts` — `issueUrl` and `filesArriving` take `base`; `World` carries it
- Modify: `src/commands/bridge.test.ts`
- Modify: `src/bridge/iteration-branch.ts` — `commitToIterationBranch` takes `base`
- Modify: `src/bridge/iteration-branch.test.ts`
- Modify: `hooks/rules/protect-main-branch.ts` — compares with the configured base
- Modify: `hooks/rules/protect-main-branch.test.ts`

**Interfaces**

- Consumes: `baseBranch` from task 1.
- Produces:
  - `issueUrl({ repository, content, file, base = "main" })`
  - `filesArriving({ declared, base = "main", run })`
  - `commitToIterationBranch({ reference, apply, message, shipping, base = "main", run })`

- [ ] **Write the failing test**

In `src/commands/bridge.test.ts`, beside the existing `issueUrl` case:

```ts
  it("links to the repository's base branch", () => {
    expect(
      issueUrl({ repository: "o/r", content: "docs", file: "engine/a.md", base: "trunk" }),
    ).toBe("https://github.com/o/r/blob/trunk/docs/engine/a.md");
  });
```

and in `describe("the files a fix pull request brings", …)`:

```ts
  it("are what the branch added since the base, when the base is not main", () => {
    const asked: string[][] = [];

    filesArriving({
      declared: undefined,
      base: "trunk",
      run: ({ command, args }) => {
        asked.push([command, ...args]);
        return "";
      },
    });

    expect(asked).toEqual([
      ["git", "diff", "--name-only", "--diff-filter=A", "origin/trunk...HEAD"],
    ]);
  });
```

In `src/bridge/iteration-branch.test.ts`, `call` takes `base?: string` and passes it on:

```ts
const call = ({
  recorded,
  message = "Mirror issue numbers",
  shipping = false,
  base,
}: {
  recorded: Pick<ReturnType<typeof recorder>, "run" | "apply">;
  message?: string;
  shipping?: boolean;
  base?: string;
}) =>
  commitToIterationBranch({
    reference: "harness/2026-09-13-1529-bootstrap",
    apply: recorded.apply,
    message,
    shipping,
    base,
    run: recorded.run,
  });
```

and add in `describe("commitToIterationBranch", …)`:

```ts
  it("starts from and targets the base when the iteration branch is gone", async () => {
    const recorded = recorder({ branchAlive: false });

    await call({ recorded, base: "trunk" });

    const log = recorded.joined();

    expect(log).toContain("git fetch origin trunk");
    expect(log).toMatch(/gh pr create --base trunk --head bot\/ship\//);
    expect(log).not.toMatch(/\bmain\b/);
  });
```

In `hooks/rules/protect-main-branch.test.ts`:

```ts
const onTrunk = fake({
  currentBranch: () => "trunk",
  configuration: () => ({ base: "trunk" }),
});

  it("refuses a commit on the base ccgh.json names, and names it", () => {
    const refusal = decide({
      input: { tool_input: { command: "git commit -m 'x'" } },
      context: onTrunk,
    });

    expect(refusal).toMatch(/while trunk is checked out/);
  });

  it("allows a commit on main when the base is another branch", () => {
    expect(
      decide({
        input: { tool_input: { command: "git commit -m 'x'" } },
        context: fake({ currentBranch: () => "main", configuration: () => ({ base: "trunk" }) }),
      }),
    ).toBeNull();
  });
```

`onTrunk` goes beside `onMain`; the two cases go inside the existing `describe`.

- [ ] **Run it to verify it fails**

```bash
bun test src/commands/bridge.test.ts src/bridge/iteration-branch.test.ts hooks/rules/protect-main-branch.test.ts
```

Expected: FAIL; the URL, the diff, the fetch and the pull request still say `main`, and the hook
lets a commit on `trunk` through.

- [ ] **Write the implementation**

In `src/commands/bridge.ts`:

```ts
export const issueUrl = ({
  repository,
  content,
  file,
  base = "main",
}: {
  repository: string;
  content: string;
  file: string;
  base?: string;
}): string => `https://github.com/${repository}/blob/${base}/${content}/${file}`;
```

`filesArriving` takes `base = "main"` beside `declared` and diffs `` `origin/${base}...HEAD` ``;
its comment says "which is what makes origin/<base> resolvable here". `World` gains
`base: string`, filled where `world` is built with `base: baseBranch({ from: settings.root })`
(import `baseBranch` from `../configuration`). `runPush` passes `base: world.base` to `issueUrl`;
the `fixes` verb passes `base: world.base` to `filesArriving`; each of the four
`commitToIterationBranch` calls passes `base: world.base` (destructure it with the others where a
function destructures `world`).

In `src/bridge/iteration-branch.ts`, `commitToIterationBranch` and `commitThere` take
`base = "main"` / `base: string`; `commitThere` calls `standOn({ ref: base, run })` instead of
`ref: "main"` and `openShipPullRequest({ …, base })`; `openShipPullRequest` takes `base: string`
and writes `"--base", base` and the body ``Merging this lands the change on ${base}.``.

In `hooks/rules/protect-main-branch.ts`:

```ts
export const decide: Decide = ({ input, context }) => {
  const command = input?.tool_input?.command ?? "";

  if (!commitCommand.test(command)) return null;

  const base = context.configuration().base ?? "main";

  if (context.currentBranch() !== base) return null;

  return [
    `Refusing to commit while ${base} is checked out.`,
    "Work in a worktree named after the iteration, or at least on its branch:",
    `  git worktree add ../worktrees/<domain>-<iteration> -b <domain>/<iteration> ${base}`,
    "  git switch -c <domain>/<iteration>",
  ].join("\n");
};
```

The rule reads the configuration the context already loaded rather than calling `baseBranch`,
because a rule never reads files; the `?? "main"` here is the same default, kept beside the one
in `baseBranch` by the test that refuses a commit on `main` with no `base`.

- [ ] **Run the tests to verify they pass**

```bash
bun test src/commands/bridge.test.ts src/bridge/iteration-branch.test.ts hooks/rules/protect-main-branch.test.ts
bun run verify
```

Expected: PASS, the existing cases included: with no `base`, every path still says `main`.

- [ ] **Commit**

```bash
git add src/commands/bridge.ts src/commands/bridge.test.ts src/bridge/iteration-branch.ts src/bridge/iteration-branch.test.ts hooks/rules/protect-main-branch.ts hooks/rules/protect-main-branch.test.ts
git commit -m "Let the bridge and the hook follow the base branch"
```
