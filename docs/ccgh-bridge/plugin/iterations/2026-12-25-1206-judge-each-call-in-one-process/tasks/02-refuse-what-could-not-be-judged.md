---
title: Refuse what could not be judged
order: 2
issue: 296
github:
  state: closed
  pr: 298
  merged_at: 2026-12-25T20:45:25Z
  synced_at: 2026-12-25T21:55:56.818Z
---

# Refuse what could not be judged

When the hook that judges a call crashes, cannot start or exceeds its time limit, Claude Code lets the
call through. It now refuses it, and a plugin that is broken says how to repair it or turn it off. The one
exception is Bun missing: ccgh then cannot run at all, so Claude goes on working and the session starts
with a message that says so.

**Files**

- Modify: `hooks/hooks.json`
- Modify: `hooks/run.ts`
- Modify: `hooks/require-bun.sh`
- Modify: `README.md`
- Test: `hooks/require-bun.test.ts`
- Test: `hooks/run.test.ts`
- Test: `tests/plugin.test.ts`

**Interfaces**

- Consumes, from task 1: `hooks/run.ts`, which takes no argument and imports `./answer` while it runs, and
  the single `PreToolUse` entry of `hooks/hooks.json`.
- Produces: nothing another task uses.

- [ ] **Write the failing test**

In `tests/plugin.test.ts`, the test `starts one hook before a call, for exactly the tools that have rules`
gains `, and blocks when it fails` in its name, and expects this hook:

```ts
        hooks: [
          {
            type: "command",
            // sh reads the guard between the two `set`; PowerShell, which Claude Code uses on Windows
            // without Git Bash, reads it as one string, and exits with what bun answered.
            command: `set \\"; command -v bun >/dev/null 2>&1 || exit 0; set \\"; bun "${pluginRoot}/hooks/run.ts"; exit $LASTEXITCODE`,
            timeout: 1800,
            onFailure: "block",
          },
        ],
```

In `hooks/run.test.ts`, with `copyFile` and `basename` added to the imports, at the end:

```ts
describe("the hook entry point, broken", () => {
  it("refuses and gives the way out when its own code cannot be loaded", async () => {
    const alone = await mkdtemp(join(tmpdir(), "ccgh-broken-"));
    const copy = join(alone, "hooks", "run.ts");

    // All the entry point needs to say why it failed, and nothing of what it needs to judge.
    await mkdir(join(alone, "hooks"));
    await mkdir(join(alone, "src"));
    await copyFile(entry, copy);
    await copyFile(join(entry, "..", "..", "src", "errors.ts"), join(alone, "src", "errors.ts"));

    const child = spawn(["bun", copy], { stdin: "pipe", stderr: "pipe" });

    child.stdin.write("{}");
    await child.stdin.end();

    const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);

    await rm(alone, { recursive: true, force: true });

    expect(code).toBe(2);
    expect(stderr).toContain("hook failed: ");
    expect(stderr).toMatch(new RegExp(`\`bun install\` in .*${basename(alone)}`));
    expect(stderr).toContain("claude plugin disable ccgh@ccgh-bridge");
  });
});
```

In `hooks/require-bun.test.ts`, with `readFile` added to the imports, `executable` learns to do something:

```ts
const executable = async (file: string, does = ""): Promise<void> => {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `#!/bin/sh\n${does}\n`, { mode: 0o755 });
};
```

The message when Bun is missing is about ccgh as a whole. Replace the line that expects
`hooks are not running` with:

```ts
    expect(answer.systemMessage).toContain("ccgh cannot run");
    expect(answer.systemMessage).toContain("neither its hooks nor its commands");
```

And at the end of the file:

```ts
describe("the hook that judges a call", () => {
  // Claude Code starts it with sh, or with PowerShell on a Windows without Git Bash.
  const shells = process.platform === "win32" ? ["sh", "powershell"] : ["sh"];
  const windows = process.env.SystemRoot ?? "";

  const bun = async ({ shell, code }: { shell: string; code: number }): Promise<void> => {
    if (shell === "sh") {
      await executable(join(path, "bun"), `echo "$1"; exit ${code}`);
    } else {
      await writeFile(join(path, "bun.cmd"), `@echo %~1\r\n@exit /b ${code}\r\n`);
    }
  };

  // The plugin stands in a directory with a space, and Claude Code writes its path in the command.
  const judge = async (shell: string): Promise<{ code: number; output: string; root: string }> => {
    const { hooks } = JSON.parse(await readFile(join(import.meta.dir, "hooks.json"), "utf8"));
    const root = join(home, "a plugin").replaceAll("\\", "/");
    const command = (hooks.PreToolUse[0].hooks[0].command as string).replace(
      /\$\{CLAUDE_PLUGIN_ROOT\}/g,
      () => root,
    );
    const child = spawnSync(
      shell === "sh"
        ? [sh(), "-c", command]
        : [
            join(windows, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
            ...["-NoProfile", "-NonInteractive", "-Command", command],
          ],
      {
        env: { HOME: home, PATH: path, SystemRoot: windows, PATHEXT: ".EXE;.CMD" },
        stderr: "pipe",
      },
    );

    return { code: child.exitCode ?? -1, output: child.stdout.toString().trim(), root };
  };

  it.each(shells)(
    "lets the call through, answering nothing, when %s finds no Bun",
    async (shell) => {
      expect(await judge(shell)).toMatchObject({ code: 0, output: "" });
    },
  );

  it.each(shells.flatMap((shell) => [0, 1, 2, 7].map((code) => ({ shell, code }))))(
    "answers $code through $shell when Bun does, so that a failure is seen",
    async ({ shell, code }) => {
      await bun({ shell, code });

      const judged = await judge(shell);

      expect(judged).toMatchObject({ code, output: `${judged.root}/hooks/run.ts` });
    },
  );
});
```

- [ ] **Run it to verify it fails**

```bash
bun test hooks/require-bun.test.ts hooks/run.test.ts tests/plugin.test.ts
```

Expected: the wiring test, the message about Bun, the way out, and the call without Bun fail.

- [ ] **Write the implementation**

In `hooks/hooks.json`, the hook of `PreToolUse` becomes:

```json
          {
            "type": "command",
            "command": "set \\\"; command -v bun >/dev/null 2>&1 || exit 0; set \\\"; bun \"${CLAUDE_PLUGIN_ROOT}/hooks/run.ts\"; exit $LASTEXITCODE",
            "timeout": 1800,
            "onFailure": "block"
          }
```

In `hooks/run.ts`, import `join` from `node:path` and replace `failed`:

```ts
const plugin = join(import.meta.dir, "..");

// This failure stops every command and every write, so its reason carries the way out.
const failed = (error: unknown): Verdict => ({
  kind: "refuse",
  reason: [
    `hook failed: ${messageOf(error)}`,
    "ccgh refuses what it could not judge. When every call is refused this way, the plugin itself is broken.",
    `Repair it from a terminal with \`bun install\` in ${plugin},`,
    "or turn it off with `claude plugin disable ccgh@ccgh-bridge` and start Claude Code again.",
  ].join("\n"),
});
```

In `hooks/require-bun.sh`, the comment starts with:

```sh
# Everything else in this plugin is run by Bun. When Bun cannot be found, the hook that judges a
# call lets it through, because refusing would leave Claude unable to run even the command that
# installs Bun: the session goes on with no guard at all, and nothing but this check says so. It
# is written in plain sh so that it runs precisely when Bun does not. Its messages
```

Its `systemMessage` starts with `ccgh cannot run, because Bun cannot be found: neither its hooks nor its
commands work in this session.`, and its `additionalContext` with `The ccgh plugin cannot run in this
session because Bun is not on the PATH: its commands fail, and none of its guards is enforced,`. What
follows each of them does not change.

In `README.md`, replace the paragraph that starts with `Install Bun first` with:

```markdown
Install Bun first: the plugin's installer runs `bun install`, and every command and hook it
carries is run by Bun. Without it ccgh cannot run: Claude goes on working with none of its guards,
and a check at the start of every session says so and gives the command that installs Bun.

With Bun, one hook judges each command and each write before it happens. If that hook crashes,
cannot start or exceeds thirty minutes, the call is refused and the reason shown, rather than let
through unjudged. This needs Claude Code 2.1.295 or later. When the hook itself is broken it refuses
everything, and says how to repair it or turn the plugin off.
```

- [ ] **Run the tests to verify they pass**

```bash
bun run verify
```

Then try the plugin in Claude Code itself, under both shells: a call allowed, refused, asked about, a hook
that crashes, and Bun missing. The tests run the command line; only Claude Code shows what it does with
the answer.

- [ ] **Commit**

```bash
git add hooks tests/plugin.test.ts README.md
git commit -m "Refuse what the hook could not judge"
```
