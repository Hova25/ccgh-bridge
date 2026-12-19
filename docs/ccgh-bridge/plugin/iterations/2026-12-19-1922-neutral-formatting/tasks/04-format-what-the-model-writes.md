---
title: Format what the model writes in the content directory
order: 4
issue: 166
github:
  state: closed
  pr: 171
  merged_at: 2026-12-19T22:22:17Z
  synced_at: 2026-12-19T23:01:29.498Z
---

# Format what the model writes in the content directory

A `PostToolUse` hook on `Write|Edit` runs the host's formatter on the one file the model just wrote,
when that file is inside ccgh's content directory and a formatter is configured and installed. When
it changes the file it tells the model to read it again; when it cannot format, it says why, next to
the tool result, instead of letting the write pass in silence. It runs locally only, with no shell.
This is what makes the Markdown the model writes (code blocks included) pass the host's check, which
no change to ccgh's own writers can do.

**Files**

- Create: `hooks/format.ts` — `afterWrite`, and the entry point Claude Code runs
- Create: `hooks/format.test.ts`
- Modify: `hooks/hooks.json` — the `PostToolUse` entry
- Modify: `tests/plugin.test.ts` — the wiring of the new hook
- Modify: `README.md` — the hook and the `format` key

**Interfaces**

- Consumes: `formattingOf`, `formatText`, `type Pipe` from `src/format.ts` (task 2);
  `repositoryRoot`, `contentRoot` from `src/project.ts`; `hostRepository` from `tests/host.ts`
  (task 2).
- Produces, in `hooks/format.ts`:
  - `type PostToolUseInput = { tool_input?: { file_path?: unknown }; tool_response?: unknown }`
  - `type PostToolUseOutput = { hookSpecificOutput: { hookEventName: "PostToolUse"; additionalContext: string } } | { decision: "block"; reason: string }`
  - `afterWrite({ input, pipe }: { input: PostToolUseInput; pipe?: Pipe }): PostToolUseOutput | null`
  - run as a script, it reads the hook's JSON on stdin, prints `afterWrite`'s answer as JSON when
    there is one, and always exits 0.

The output follows the Claude Code hooks reference (read on 2026-12-19): for `PostToolUse`,
`hookSpecificOutput.additionalContext` is added to the model's context next to the tool result, and
`decision: "block"` puts `reason` next to it; neither undoes the write, which has already happened.

- [ ] **Write the failing test**

Create `hooks/format.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pipe } from "../src/format";
import { hostRepository } from "../tests/host";
import { afterWrite } from "./format";

const task = "docs/ccgh-bridge/plugin/iterations/2026-01-01-0900-probe/tasks/01-a.md";
const wide = [
  "---",
  "title: A",
  "order: 1",
  "---",
  "",
  "# A",
  "",
  "A paragraph far longer than forty columns, which Prettier rewraps when it is asked to.",
  "",
].join("\n");
const narrow = JSON.stringify({ proseWrap: "always", printWidth: 40 });

const written = (root: string, file = task) => ({
  tool_input: { file_path: join(root, file) },
  tool_response: { filePath: join(root, file), type: "create" },
});

const prettierHost = (files: Record<string, string> = {}) =>
  hostRepository({ files: { ".prettierrc": narrow, [task]: wide, ...files }, install: ["prettier"] });

describe("the hook that formats what the model writes", () => {
  it("formats a file of the content directory and tells the model to read it again", async () => {
    const root = await prettierHost();

    expect(afterWrite({ input: written(root) })).toEqual({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext: `ccgh formatted ${task} with prettier to match this repository's settings; read it again before editing it.`,
      },
    });
    expect(await readFile(join(root, task), "utf8")).not.toBe(wide);
  });

  it("says nothing when the file is already formatted", async () => {
    const root = await prettierHost();

    afterWrite({ input: written(root) });

    expect(afterWrite({ input: written(root) })).toBeNull();
  });

  it("takes the path Windows gives, with backslashes", async () => {
    const root = await prettierHost();
    const path = join(root, task).replaceAll("/", "\\");

    expect(afterWrite({ input: { tool_input: { file_path: path }, tool_response: {} } })).not.toBeNull();
  });

  it("leaves a file outside the content directory alone", async () => {
    const root = await prettierHost({ "README.md": wide });

    expect(afterWrite({ input: written(root, "README.md") })).toBeNull();
    expect(await readFile(join(root, "README.md"), "utf8")).toBe(wide);
  });

  it("does nothing when the write failed", async () => {
    const root = await prettierHost();
    const input = { tool_input: { file_path: join(root, task) }, tool_response: "File not found" };

    expect(afterWrite({ input })).toBeNull();
    expect(await readFile(join(root, task), "utf8")).toBe(wide);
  });

  it("does nothing when no formatter is configured", async () => {
    const root = await hostRepository({ files: { [task]: wide } });

    expect(afterWrite({ input: written(root) })).toBeNull();
  });

  it("does nothing when ccgh.json turns formatting off", async () => {
    const root = await prettierHost({ "ccgh.json": '{ "format": false }' });

    expect(afterWrite({ input: written(root) })).toBeNull();
    expect(await readFile(join(root, task), "utf8")).toBe(wide);
  });

  it("tells the model when the formatter is configured but not installed", async () => {
    const root = await hostRepository({ files: { ".prettierrc": narrow, [task]: wide } });

    expect(afterWrite({ input: written(root) })).toEqual({
      decision: "block",
      reason: `ccgh could not format ${task}: prettier configured but not installed; install the repository's dependencies. It was written as is, and this repository's format check may refuse it.`,
    });
  });

  it("tells the model when ccgh.json's format key is not a boolean", async () => {
    const root = await prettierHost({ "ccgh.json": '{ "format": "yes" }' });

    expect(afterWrite({ input: written(root) })).toMatchObject({
      decision: "block",
      reason: expect.stringContaining("ccgh.json: format must be true or false"),
    });
  });

  it("tells the model when the formatter refuses the file, and leaves the file as written", async () => {
    const root = await prettierHost();
    const refusing: Pipe = () => ({ status: 2, stdout: "", stderr: "SyntaxError: nope" });

    expect(afterWrite({ input: written(root), pipe: refusing })).toEqual({
      decision: "block",
      reason: `ccgh could not format ${task}: prettier: SyntaxError: nope. It was written as is, and this repository's format check may refuse it.`,
    });
    expect(await readFile(join(root, task), "utf8")).toBe(wide);
  });

  it("answers in JSON on stdout and exits 0, as Claude Code expects", async () => {
    const root = await hostRepository({ files: { ".prettierrc": narrow, [task]: wide } });
    const script = fileURLToPath(new URL("./format.ts", import.meta.url));
    const result = spawnSync(process.execPath, [script], {
      input: JSON.stringify(written(root)),
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).decision).toBe("block");
  });
});
```

Append to the describe "the hook wiring" of `tests/plugin.test.ts`:

```ts
  it("formats what the model writes after each Write and Edit, within a bounded time", async () => {
    const parsed = JSON.parse(await readFile(join(root, "hooks/hooks.json"), "utf8"));
    const pluginRoot = ["$", "{CLAUDE_PLUGIN_ROOT}"].join("");

    expect(parsed.hooks.PostToolUse).toEqual([
      {
        matcher: "Write|Edit",
        hooks: [{ type: "command", command: `bun "${pluginRoot}/hooks/format.ts"`, timeout: 30 }],
      },
    ]);
  });
```

- [ ] **Run it to verify it fails**

Run: `bun test hooks/format.test.ts tests/plugin.test.ts`
Expected: FAIL — `./format` does not exist, and `hooks.json` has no `PostToolUse` entry.

- [ ] **Write the implementation**

Everything this task creates under `hooks/` is part of the harness for the rule
`require-decision-notice`, which asks before each write there, and the repository's rules ask for
notice before touching it. Say so before starting; this task is that change, and the specification
validated it.

Create `hooks/format.ts`:

```ts
#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, sep } from "node:path";
import { formatText, formattingOf, type Pipe } from "../src/format";
import { contentRoot, repositoryRoot } from "../src/project";

export type PostToolUseInput = { tool_input?: { file_path?: unknown }; tool_response?: unknown };

export type PostToolUseOutput =
  | { hookSpecificOutput: { hookEventName: "PostToolUse"; additionalContext: string } }
  | { decision: "block"; reason: string };

export const afterWrite = ({
  input,
  pipe,
}: {
  input: PostToolUseInput;
  pipe?: Pipe;
}): PostToolUseOutput | null => {
  const given = input.tool_input?.file_path;

  // A string in place of the tool's result is its error message: nothing was written.
  if (typeof given !== "string" || typeof input.tool_response === "string") return null;

  const file = given.replaceAll("\\", "/");

  if (!existsSync(file)) return null;

  let repository: string;
  let inside: string;

  // The repository is the one holding the file, which is not always the session's: the model
  // writes into worktrees under ../worktrees/.
  try {
    repository = repositoryRoot({ from: dirname(file) });
    inside = relative(contentRoot({ from: repository }), file);
  } catch {
    return null;
  }

  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return null;

  const formatting = formattingOf({ repository });

  if (formatting.status === "off" || formatting.status === "none") return null;

  const shown = relative(repository, file).split(sep).join("/");
  const refuse = (reason: string): PostToolUseOutput => ({
    decision: "block",
    reason: `ccgh could not format ${shown}: ${reason}. It was written as is, and this repository's format check may refuse it.`,
  });

  if (formatting.status === "invalid") return refuse(formatting.reason);

  if (formatting.status === "missing") {
    return refuse(
      `${formatting.names.join(" and ")} configured but not installed; install the repository's dependencies`,
    );
  }

  const text = readFileSync(file, "utf8");
  const result = formatText({
    formatters: formatting.formatters,
    repository,
    path: shown,
    text,
    pipe,
  });

  if (result.status === "failed") return refuse(result.reason);

  if (result.text === text) return null;

  writeFileSync(file, result.text, "utf8");

  return {
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: `ccgh formatted ${shown} with ${result.by.join(" and ")} to match this repository's settings; read it again before editing it.`,
    },
  };
};

const readInput = async (): Promise<PostToolUseInput> => {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);

  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
};

if (import.meta.main) {
  let output: PostToolUseOutput | null;

  // The write has already happened, so a failure here can only be reported, never refused.
  try {
    output = afterWrite({ input: await readInput() });
  } catch (error) {
    output = {
      decision: "block",
      reason: `ccgh could not format the file just written: ${(error as Error).message}`,
    };
  }

  if (output) process.stdout.write(JSON.stringify(output));

  process.exit(0);
}
```

In `hooks/hooks.json`, add after `PreToolUse`:

```json
    "PostToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "bun \"${CLAUDE_PLUGIN_ROOT}/hooks/format.ts\"",
            "timeout": 30
          }
        ]
      }
    ]
```

In `README.md`, after the bullet "**Eight hook rules** …", add:

```markdown
- **A formatting hook** that runs the repository's own Prettier or Biome on each file the model
  writes into the content directory, so that what ccgh's lifecycle produces passes the
  repository's format check without being excluded from it.
```

In "Configuring it", add `"format": true` to the example, and after the paragraph on `base`:

```markdown
`format` decides whether ccgh runs the repository's formatter on what it writes: `ccgh init`,
`ccgh promote` and `ccgh scaffold` on their files, and the formatting hook on each file the model
writes into the content directory. It is on unless set to `false`, and does something only when
the repository uses Prettier or Biome and has it installed in its `node_modules` (or the clone's,
from a worktree). A repository uses a formatter when its root holds the formatter's configuration,
or when a package script, a lint-staged command or a Husky hook runs it; a dependency alone does
not count. A formatter used but not installed is reported, never skipped in silence. Nothing ccgh writes in CI is formatted: there, it writes YAML that needs no quotes and
changes only the front matter lines it owns.
```

- [ ] **Run the tests to verify they pass**

Run: `bun test hooks/format.test.ts tests/plugin.test.ts`
Expected: PASS. "names a command that resolves to a file" already covers `hooks/format.ts`.

Run: `bun run lint:fix` (it sorts the imports and wraps the lines as Biome wants), then
`bun run verify` and `bun bin/ccgh validate`
Expected: Biome, `tsc --noEmit` and every test pass; `content is valid`.

- [ ] **Commit**

```bash
git add hooks/format.ts hooks/format.test.ts hooks/hooks.json tests/plugin.test.ts README.md
git commit -m "Format what the model writes in the content directory"
```
