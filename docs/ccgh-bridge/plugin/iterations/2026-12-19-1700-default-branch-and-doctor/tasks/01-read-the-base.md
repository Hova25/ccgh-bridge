---
title: Read the base branch from one place
order: 1
issue: 150
github:
  state: closed
  pr: 155
  merged_at: "2026-12-19T17:57:07Z"
  synced_at: "2026-12-19T19:17:05.387Z"
---

# Read the base branch from one place

Every later task needs the repository's default branch, and the rule that a missing `base` in
`ccgh.json` means `main` must live in exactly one function. This task adds that function, the
`ccgh base` command the skills will call, and `detectBase`, which asks git and then GitHub for the
default branch of a clone. Nothing reads them yet, so the behaviour of ccgh does not change.

**Files**

- Modify: `src/configuration.ts` — `base?: string` in `Configuration`, and `baseBranch`
- Modify: `src/configuration.test.ts`
- Create: `src/default-branch.ts` — `Run`, `shellRun` and `detectBase`
- Create: `src/default-branch.test.ts`
- Create: `src/commands/base.ts` — the `ccgh base` command
- Create: `src/commands/base.test.ts`
- Modify: `bin/ccgh` — registers `base` and lists it in the usage

**Interfaces**

- Consumes: nothing.
- Produces:
  - `baseBranch({ from }: { from: string }): string` in `src/configuration.ts`
  - `type Run = (input: { command: string; args: string[]; cwd: string }) => string` and
    `shellRun: Run` in `src/default-branch.ts`
  - `detectBase({ repository, run }: { repository: string; run: Run }): string | null` in
    `src/default-branch.ts`
  - the command `ccgh base`, printing the branch and a newline

- [ ] **Write the failing test**

Append to `src/configuration.test.ts`, and add `baseBranch` to its import:

```ts
describe("the base branch", () => {
  it("is main when ccgh.json names none, so a repository adopted before the key keeps working", () => {
    expect(baseBranch({ from: root })).toBe("main");
  });

  it("is the one ccgh.json names", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "base": "trunk" }', "utf8");

    expect(baseBranch({ from: root })).toBe("trunk");
  });
});
```

Create `src/default-branch.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { detectBase, type Run } from "./default-branch";

const answering =
  (answers: Record<string, string | Error>): Run =>
  ({ command }) => {
    const answer = answers[command] ?? new Error(`${command} is not here`);

    if (answer instanceof Error) throw answer;

    return answer;
  };

describe("detectBase", () => {
  it("reads the branch origin/HEAD points at", () => {
    expect(detectBase({ repository: "/r", run: answering({ git: "origin/trunk" }) })).toBe(
      "trunk",
    );
  });

  it("asks GitHub when the clone has no origin/HEAD", () => {
    const run = answering({ git: new Error("not a symbolic ref"), gh: "master" });

    expect(detectBase({ repository: "/r", run })).toBe("master");
  });

  it("answers null rather than guess when neither can tell", () => {
    const run = answering({ git: new Error("no"), gh: new Error("not signed in") });

    expect(detectBase({ repository: "/r", run })).toBeNull();
  });

  it("answers null when GitHub answers nothing", () => {
    const run = answering({ git: new Error("no"), gh: "" });

    expect(detectBase({ repository: "/r", run })).toBeNull();
  });

  it("asks in the repository it was given", () => {
    const seen: string[] = [];

    detectBase({
      repository: "/somewhere",
      run: ({ cwd }) => {
        seen.push(cwd);
        return "origin/main";
      },
    });

    expect(seen).toEqual(["/somewhere"]);
  });
});
```

Create `src/commands/base.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./base";

let root = "";
let printed = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-base-"));
  await mkdir(join(root, ".git"));
  printed = "";
  spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed += String(chunk);
    return true;
  });
  spyOn(process.stderr, "write").mockImplementation(() => true);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("ccgh base", () => {
  it("prints main when ccgh.json names no base", async () => {
    expect(await run({ argv: [], cwd: root })).toBe(0);
    expect(printed).toBe("main\n");
  });

  it("prints the base ccgh.json names", async () => {
    await writeFile(join(root, "ccgh.json"), '{ "base": "develop" }', "utf8");

    expect(await run({ argv: [], cwd: root })).toBe(0);
    expect(printed).toBe("develop\n");
  });

  it("fails on a ccgh.json that is not JSON, rather than printing a branch it guessed", async () => {
    await writeFile(join(root, "ccgh.json"), "{ nope", "utf8");

    expect(await run({ argv: [], cwd: root })).toBe(1);
    expect(printed).toBe("");
  });
});
```

If `spyOn` on `process.stdout.write` leaks into other files, restore it in `afterEach` with
`mock.restore()` from `bun:test`.

- [ ] **Run it to verify it fails**

```bash
bun test src/configuration.test.ts src/default-branch.test.ts src/commands/base.test.ts
```

Expected: FAIL, `baseBranch` is not exported and the two new modules do not exist.

- [ ] **Write the implementation**

In `src/configuration.ts`, add `base?: string;` to `Configuration`, after `action?: string;`, and
append:

```ts
// The one place that knows a missing key means main: every repository adopted before the key
// existed has none, and must keep running exactly as it did.
export const baseBranch = ({ from }: { from: string }): string =>
  configuration({ from }).base ?? "main";
```

Create `src/default-branch.ts`:

```ts
import { execFileSync } from "node:child_process";

export type Run = (input: { command: string; args: string[]; cwd: string }) => string;

export const shellRun: Run = ({ command, args, cwd }) =>
  execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const answerOf = ({ run, input }: { run: Run; input: Parameters<Run>[0] }): string => {
  try {
    return run(input).trim();
  } catch {
    return "";
  }
};

// origin/HEAD first because it needs no network; some clones lack it, and only then is GitHub
// asked. When neither answers, refusing is the caller's decision, not a guess made here.
export const detectBase = ({
  repository,
  run,
}: {
  repository: string;
  run: Run;
}): string | null => {
  const local = answerOf({
    run,
    input: {
      command: "git",
      args: ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
      cwd: repository,
    },
  });

  if (local) return local.replace(/^origin\//, "");

  const remote = answerOf({
    run,
    input: {
      command: "gh",
      args: ["repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"],
      cwd: repository,
    },
  });

  return remote || null;
};
```

Create `src/commands/base.ts`:

```ts
import { baseBranch } from "../configuration";

export const run = async ({ cwd }: { argv: string[]; cwd: string }): Promise<number> => {
  try {
    process.stdout.write(`${baseBranch({ from: cwd })}\n`);

    return 0;
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);

    return 1;
  }
};
```

In `bin/ccgh`, add `import { run as base } from "../src/commands/base";`, add `base,` to
`commands`, and add the line `"  ccgh base",` to `usage` after `"  ccgh validate",`.

- [ ] **Run the tests to verify they pass**

```bash
bun test src/configuration.test.ts src/default-branch.test.ts src/commands/base.test.ts
bun bin/ccgh base
bun run verify
```

Expected: PASS; `bun bin/ccgh base` prints `main` in this repository, whose `ccgh.json` names no
base.

- [ ] **Commit**

```bash
git add src/configuration.ts src/configuration.test.ts src/default-branch.ts src/default-branch.test.ts src/commands/base.ts src/commands/base.test.ts bin/ccgh
git commit -m "Read the base branch from one place"
```
