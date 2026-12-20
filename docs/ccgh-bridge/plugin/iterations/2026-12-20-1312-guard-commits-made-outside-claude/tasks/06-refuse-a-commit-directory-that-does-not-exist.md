---
title: Refuse a commit directory that does not exist
order: 6
issue: 212
github:
  state: closed
  pr: 220
  merged_at: 2026-12-20T20:42:39Z
  synced_at: 2026-12-20T21:15:42.456Z
---

# Refuse a commit directory that does not exist

The hook entry point follows a `cd` or `git -C` to the directory a commit runs in, then asks git
about it. When that directory does not exist when the hook runs, every rule fails with
`hook failed: ENOENT … uv_spawn 'git'` or `no repository above …`, and the reader cannot tell
why. It happens for two common forms: a variable, as in `cd $dir && git commit`, which the hook
reads literally, and a directory the same command creates, as in
`mkdir x && cd x && git init && git commit`. This task refuses those commits with a message
that names the directory and says what to write instead. Only commits are refused this way.
Any other tool call is left to its rule, even when the session's own directory has gone; a
broader check would refuse every Write in such a session.

**Files**

- Modify: `hooks/commit.ts`, `hooks/run.ts`
- Test: `hooks/run.test.ts`

**Interfaces**

- Consumes: `commitCommand` and `commitDirectory({ command, cwd })` from `hooks/commit.ts`, as
  they are.
- Produces: `const missingDirectory: (directory: string) => string` in `hooks/commit.ts`, the
  refusal's text.

- [ ] **Write the failing test**

In `hooks/run.test.ts`, inside `describe("the hook entry point", …)`, before
`it("reads a Windows path the way it reads any other", …)`:

```ts
  it("refuses a commit into a directory that does not exist, saying how to write it", async () => {
    const root = await mkdtemp(join(tmpdir(), "ccgh-run-missing-"));

    for (const [command, missing] of [
      ["mkdir fresh && cd fresh && git init -q && git commit -m x", "fresh"],
      ["cd $dir && git commit -m x", "$dir"],
    ]) {
      for (const rule of ["protect-main-branch", "check-staged-files", "require-a-home"]) {
        const { code, stderr } = await invoke({
          rule,
          input: { cwd: root, tool_input: { command } },
        });

        expect(code, `${rule}: ${command}`).toBe(2);
        expect(stderr).toContain(join(root, missing as string));
        // One message for both causes, since the hook cannot tell them apart.
        expect(stderr).toContain("write the path literally");
        expect(stderr).toContain("create it in a command of its own first");
        expect(stderr).not.toContain("ENOENT");
      }
    }
  });

  it("leaves a tool call that commits nothing alone, wherever the session stands", async () => {
    const gone = join(tmpdir(), "ccgh-run-no-such-directory");

    for (const input of [
      { cwd: gone, tool_input: { command: "git status" } },
      { cwd: gone, tool_input: { file_path: "a.md", content: "An ordinary sentence." } },
    ]) {
      expect((await invoke({ rule: "protect-main-branch", input })).code).toBe(0);
    }
  });
```

`mkdtemp`, `tmpdir`, `join` and `invoke` are already defined in the file. The temporary root is
removed by the test preload, `tests/temporary-directory.ts`.

- [ ] **Run it to verify it fails**

```bash
bun test hooks/run.test.ts
```

Expected: FAIL on the first new test, whose stderr reads `hook failed: no repository above
…fresh: no .git found` instead of the advice. The second passes already; it pins the limit.

- [ ] **Write the implementation**

At the end of `hooks/commit.ts`:

```ts
export const missingDirectory = (directory: string): string =>
  [
    `Refusing to judge a commit in ${directory}, which does not exist when the hook runs.`,
    "A variable such as $dir is not expanded here: write the path literally.",
    "A directory this same command creates is not there yet: create it in a command of its own first.",
  ].join("\n");
```

In `hooks/run.ts`, import `existsSync` from `node:fs` and `commitCommand` and
`missingDirectory` beside `commitDirectory`; inside the `try`, the directory is computed and
checked as:

```ts
  const command = input.tool_input?.command ?? "";
  const directory = commitDirectory({ command, cwd: input.cwd ?? project() });

  // Every rule asks git about a commit's directory, and git cannot start in one not there yet.
  if (commitCommand.test(command) && !existsSync(directory)) refuse(missingDirectory(directory));
```

followed by the existing `verdict = …` line. `refuse` exits with 2, so the rule never runs.

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks/run.test.ts hooks/commit.test.ts
bun run verify
```

Expected: PASS, 21 tests in the two files. Dropping `commitCommand.test(command) &&` fails
*leaves a tool call that commits nothing alone*.

- [ ] **Commit**

```bash
git add hooks/commit.ts hooks/run.ts hooks/run.test.ts
git commit -m "Refuse a commit into a directory that does not exist, saying why"
```
