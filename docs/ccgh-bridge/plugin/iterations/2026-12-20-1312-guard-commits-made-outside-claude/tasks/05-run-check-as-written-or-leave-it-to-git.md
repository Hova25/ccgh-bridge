---
title: Run check as written or leave it to git
order: 5
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Run check as written or leave it to git

The commit hook, `check-staged-files`, changes in two ways. First, it runs each command of
`check` as written, in the repository's root, with nothing appended. Today it appends the staged
file names, so `bun run verify` becomes `bun run verify a.ts` and its last step tests one file.
Second, it leaves a commit to git only on the repository's declaration: when `ccgh.json` sets
`"gitHooks": true` (task 1) and `gitHookState` (task 2) says git would run a pre-commit hook.
In every other case it runs `check` as before: the key absent or `false`, git running no hook,
or the answer unknown. A pre-commit hook may scan for secrets or format files and check
nothing, so its presence alone must not switch `check` off. This repository sets the key, since
task 4 gave it a pre-commit hook that runs Biome on the staged content; `CLAUDE.md` and the
README say what each layer checks now.

**Files**

- Modify: `hooks/context.ts`, `hooks/shell.ts`, `hooks/rules/check-staged-files.ts`
- Modify: `ccgh.json`, `CLAUDE.md`, `README.md`
- Test: `hooks/shell.test.ts`, `hooks/rules/check-staged-files.test.ts`,
  `hooks/rules/require-a-home.test.ts`

**Interfaces**

- Consumes: `Configuration["gitHooks"]` from task 1; `type HookState` and
  `gitHookState({ directory, name })` from `src/git-hooks.ts`, task 2; the README section *What
  checks what* from task 4.
- Produces, in `hooks/context.ts`:
  - `check: () => string`, replacing `check: (input: { files: string[] }) => string`
  - `gitHook: (name: "pre-commit" | "pre-push") => HookState`, wired in `hooks/shell.ts`. Every
    `Context` literal and fake a later task writes must define it when the rule reads it.

- [ ] **Write the failing test**

In `hooks/shell.test.ts`, add `import { execFileSync } from "node:child_process";` after the
`bun:test` import, and replace everything from `it("reports nothing when every command passes", …)`
to the end of the file with:

```ts
  it("reports nothing when every command passes", async () => {
    await configure(["bun --version"]);

    expect(shell({ directory }).check()).toBe("");
  });

  it("reports a command that cannot start, rather than taking silence for a pass", async () => {
    await configure(["no-such-check-command-anywhere"]);

    expect(shell({ directory }).check()).toMatch(/^no-such-check-command-anywhere: could not run/);
  });

  it("reports a command that fails without printing anything", async () => {
    await configure(["bun -e process.exit(3)"]);

    expect(shell({ directory }).check()).toMatch(/exited with 3/);
  });

  it("runs each command as written, in the repository's root, with nothing appended", async () => {
    await configure(["bun -e console.log(process.cwd(),process.argv.length);process.exit(1)"]);
    await mkdir(join(directory, "deep", "deeper"), { recursive: true });

    expect(shell({ directory: join(directory, "deep", "deeper") }).check()).toBe(`${directory} 1`);
  });
});

describe("the shell's git hook", () => {
  it("asks git about the repository the command runs in", async () => {
    const repository = await mkdtemp(join(tmpdir(), "ccgh-shell-hooks-"));

    execFileSync("git", ["init", "-q"], { cwd: repository });
    await writeFile(join(repository, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 0\n", {
      mode: 0o755,
    });

    expect(shell({ directory: repository }).gitHook("pre-commit")).toBe("active");
    expect(shell({ directory: repository }).gitHook("pre-push")).toBe("absent");
  });
});
```

`bun -e` with no extra argument has a `process.argv` of length 1, and 2 when one is appended, so
the fourth test fails the day a file name is appended again. The expectation of the second test
changes: it read `no-such-check-command-anywhere a\.ts: could not run`, and the file name is no
longer appended.

In `hooks/rules/check-staged-files.test.ts`, the context helper gains the two inputs:

```ts
import { describe, expect, it } from "bun:test";
import type { HookState } from "../../src/git-hooks";
import { fake } from "../fake-context";
import { decide } from "./check-staged-files";

const commit = { tool_input: { command: "git commit -m x" } };

const context = ({
  files,
  failures = "",
  check = ["bun run lint"],
  gitHooks,
  hook = "absent",
}: {
  files: string[];
  failures?: string;
  check?: string[];
  gitHooks?: boolean;
  hook?: HookState;
}) =>
  fake({
    stagedFiles: () => files,
    check: () => failures,
    gitHook: () => hook,
    configuration: () => (gitHooks === undefined ? { check } : { check, gitHooks }),
  });
```

and at the end of `describe("check-staged-files", …)`:

```ts
  it("leaves the commit to git when ccgh.json declares gitHooks and a pre-commit hook is active", () => {
    const decision = decide({
      input: commit,
      context: context({
        files: ["a.ts"],
        failures: "a.ts: failed",
        gitHooks: true,
        hook: "active",
      }),
    });

    expect(decision).toBeNull();
  });

  it("runs check when gitHooks is declared but git would run no hook, or cannot tell", () => {
    for (const hook of ["absent", "unknown"] as const) {
      const decision = decide({
        input: commit,
        context: context({ files: ["a.ts"], failures: "a.ts: failed", gitHooks: true, hook }),
      });

      expect(decision, hook).toContain("a.ts: failed");
    }
  });

  // A pre-commit hook may scan for secrets or format, and run none of the checks.
  it("runs check when a pre-commit hook is active but ccgh.json does not declare gitHooks", () => {
    for (const gitHooks of [undefined, false]) {
      const decision = decide({
        input: commit,
        context: context({ files: ["a.ts"], failures: "a.ts: failed", gitHooks, hook: "active" }),
      });

      expect(decision, String(gitHooks)).toContain("a.ts: failed");
    }
  });
```

In `hooks/rules/require-a-home.test.ts`, the `Context` literal gains, after `check: () => "",`:

```ts
  gitHook: () => "absent",
```

It is needed to type-check once `Context` has the member; nothing that file asserts changes.

- [ ] **Run it to verify it fails**

```bash
bun test hooks/shell.test.ts hooks/rules/check-staged-files.test.ts
```

Expected: FAIL, six tests: the five of `hooks/shell.test.ts`, since `check` still destructures
an argument and `gitHook` does not exist, and *leaves the commit to git*.

- [ ] **Write the implementation**

`hooks/context.ts`: import the state, and replace the `check` member:

```ts
import type { HookState } from "../src/git-hooks";
```

```ts
  // The commands of `check`, run as written in the repository root: what they report, or "".
  check: () => string;
  gitHook: (name: "pre-commit" | "pre-push") => HookState;
```

`hooks/shell.ts`: import `gitHookState` from `../src/git-hooks`, and in `shell` replace `check`
and add `gitHook`:

```ts
    check: () =>
      (configuration({ from: directory }).check ?? [])
        .map((command) => {
          const [name, ...args] = command.split(" ");

          return attempt({
            command: name as string,
            args,
            cwd: repositoryRoot({ from: directory }),
          });
        })
        .join("\n")
        .trim(),
    gitHook: (name) => gitHookState({ directory, name }),
```

`hooks/rules/check-staged-files.ts`, the body of `decide` after the commit test:

```ts
  const settings = context.configuration();
  const commands = settings.check ?? [];

  // An unconfigured repository gets no checks rather than somebody else's.
  if (commands.length === 0) return null;

  const staged = context.stagedFiles().filter((file) => checkable.test(file));

  if (staged.length === 0) return null;

  // Only on the declaration: a pre-commit hook may scan for secrets or format, and check nothing.
  if (settings.gitHooks === true && context.gitHook("pre-commit") === "active") return null;

  const failures = context.check();
```

The refusal message after it is unchanged.

`ccgh.json` gains the declaration:

```json
  "language": { "refuse": [] },
  "gitHooks": true
```

`CLAUDE.md`, section *Checks*, replacing "The commit hook runs the same command through `check`
in `ccgh.json`.":

```markdown
Run `bun run verify` before pushing: Biome, `tsc --noEmit`, then `bun test`. Three layers run
checks, each for whom it reaches:

- The git hooks, installed by `bun install` through Husky, for every commit and push from a
  clone: Biome on the staged content before a commit, `bun run verify` before a push. A worktree
  runs them only after its own `bun install`.
- The Claude commit hook runs `check` from `ccgh.json` before Claude's commits, unless
  `"gitHooks": true` there and git would run the pre-commit hook.
- CI, the `validate` workflow, on every pull request, binds everyone.
```

`README.md`, three changes. In *Configuring it*, the example ends with
`"format": true,` then `"gitHooks": false`; the sentence on `check` becomes:

```markdown
`content` names the content directory. `check` names the commands the commit hook runs before a
commit that stages a JavaScript or TypeScript file, each as written, in the repository's root:
no file name is appended, so a command that checks the whole repository, such as
`bun run verify`, checks exactly that. With none, it runs nothing rather than somebody else's
checks. `language.refuse`
```

and after the paragraph on `base`:

```markdown
`gitHooks` declares that the repository's own git hooks run the checks of `check`. When it is
`true` and git would run a pre-commit hook, the commit hook leaves Claude's commits to that hook
rather than running every check twice; when git would run none, or ccgh cannot tell, `check`
runs as before. It is off unless set to `true`, because a pre-commit hook may scan for secrets
or format files and check nothing.
```

In *What checks what*, the first bullet's last sentence becomes "They refuse what the workflow
forbids, and before a commit they run the commands of `check` in `ccgh.json`, unless `gitHooks`
leaves it to the git pre-commit hook."

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks
bun run verify
```

Expected: PASS. Each guard is held by a test: dropping `settings.gitHooks === true &&` fails
*runs check when a pre-commit hook is active but ccgh.json does not declare gitHooks*, and
appending a file name again fails the second and fourth tests of `hooks/shell.test.ts`.

- [ ] **Commit**

```bash
git add hooks/context.ts hooks/shell.ts hooks/rules/check-staged-files.ts hooks/shell.test.ts hooks/rules/check-staged-files.test.ts hooks/rules/require-a-home.test.ts ccgh.json CLAUDE.md README.md
git commit -m "Run check as written, and leave a commit to git only on gitHooks"
```
