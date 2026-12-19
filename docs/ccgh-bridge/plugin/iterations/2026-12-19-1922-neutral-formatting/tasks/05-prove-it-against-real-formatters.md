---
title: Prove every file ccgh writes passes the real formatters
order: 5
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Prove every file ccgh writes passes the real formatters

One test file walks a repository through the whole lifecycle under each of the five host
configurations the specification names: adoption by `init`, promotion to `ready` then `active`,
scaffolds, a task body written through the hook, then every writer of the bridge's mirror as CI
runs it. After each step the real Prettier or Biome checks every file ccgh wrote, and a second
`init` must change no byte. The same walk with `"format": false` proves that neutral writing alone
holds. Then the result is shown on a copy of a real host and on the documentation site, by hand. It
is the last task because it exercises all the others together.

**Files**

- Create: `tests/formatting-matrix.test.ts`
- Modify: nothing else, unless the matrix finds a file that fails, in which case see the last step

**Interfaces**

- Consumes: `run` from `src/commands/init.ts`, `src/commands/promote.ts` and
  `src/commands/scaffold.ts`; `writeIssueNumbers`, `writePullRequest`, `writeMirror`,
  `writeCompletion`, `markShipped` from `src/bridge/mirror.ts`; `afterWrite` from
  `hooks/format.ts` (task 4); `linkPackage`, `verdict`, `type Package` from `tests/host.ts`
  (tasks 2 and 3); `contentRoot` from `src/project.ts`.
- Produces: nothing other tasks use.

- [ ] **Write the failing test**

Create `tests/formatting-matrix.test.ts`:

```ts
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { afterWrite } from "../hooks/format";
import {
  markShipped,
  writeCompletion,
  writeIssueNumbers,
  writeMirror,
  writePullRequest,
} from "../src/bridge/mirror";
import { run as init } from "../src/commands/init";
import { run as promote } from "../src/commands/promote";
import { run as scaffold } from "../src/commands/scaffold";
import { contentRoot } from "../src/project";
import { linkPackage, type Package, verdict } from "./host";

// Each walk runs git and the real formatters some thirty times.
setDefaultTimeout(120_000);

type Host = { name: string; files: Record<string, string>; formatter: Package };

const declaresPrettier = JSON.stringify({ devDependencies: { prettier: "^3" } });

const hosts: Host[] = [
  { name: "Prettier, defaults", files: { "package.json": declaresPrettier }, formatter: "prettier" },
  {
    name: "Prettier, single quotes",
    files: { ".prettierrc": '{"singleQuote": true}' },
    formatter: "prettier",
  },
  { name: "Biome, defaults", files: { "biome.json": "{}" }, formatter: "@biomejs/biome" },
  {
    name: "Biome, spaces",
    files: { "biome.json": '{"formatter": {"indentStyle": "space"}}' },
    formatter: "@biomejs/biome",
  },
  {
    name: "EditorConfig",
    files: { ".editorconfig": "root = true\n\n[*]\nindent_style = tab\n", "package.json": declaresPrettier },
    formatter: "prettier",
  },
];

const everything = [".github/workflows", "ccgh.json", "CLAUDE.md", "docs/ccgh-bridge"];

// A 100-column block, the width this repository writes at: Prettier rewraps it at 80 and, with
// singleQuote, requotes its strings.
const modelBody = [
  "",
  "```ts",
  // A template literal, not a quoted string: Biome refuses `${` inside a plain string literal.
  `export const describeTheHost = ({ name, formatter }: { name: string; formatter: string }) => \`\${name} uses "\${formatter}"\`;`,
  "```",
  "",
].join("\n");

const adopted = async ({ host, extra = {} }: { host: Host; extra?: Record<string, string> }) => {
  const base = await mkdtemp(join(tmpdir(), "ccgh-matrix-"));
  const clone = join(base, "clone");
  const git = (args: string[], cwd = clone) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

  await mkdir(clone);
  git(["init", "-q", "-b", "main"]);
  git(["config", "user.name", "t"]);
  git(["config", "user.email", "t@t"]);

  for (const [name, text] of Object.entries({ ...host.files, ...extra, ".gitignore": "node_modules/\n" })) {
    await writeFile(join(clone, name), text, "utf8");
  }

  git(["add", "-A"]);
  git(["commit", "-q", "-m", "host"]);
  git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
  git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
  await linkPackage({ home: clone, name: host.formatter });

  expect(await init({ argv: ["--no-doctor"], cwd: clone, diagnose: () => "" })).toBe(0);

  const worktree = join(base, "worktrees", readdirSync(join(base, "worktrees"))[0] as string);
  const reference = git(["rev-parse", "--abbrev-ref", "HEAD"], worktree);

  return { worktree, reference };
};

const accepted = ({ host, worktree, step }: { host: Host; worktree: string; step: string }) => {
  expect(verdict({ root: worktree, formatter: host.formatter, files: everything }), step).toBe("");
};

const snapshot = async (root: string): Promise<Record<string, string>> => {
  const files: string[] = [];
  const walk = async (directory: string) => {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if ([".git", "node_modules"].includes(item.name)) continue;

      const path = join(directory, item.name);

      if (item.isDirectory()) await walk(path);
      else files.push(path);
    }
  };

  await walk(root);

  return Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [relative(root, file).split(sep).join("/"), await readFile(file, "utf8")]),
    ),
  );
};

const walkTheLifecycle = async ({
  host,
  worktree,
  reference,
  throughTheHook,
}: {
  host: Host;
  worktree: string;
  reference: string;
  throughTheHook: boolean;
}) => {
  accepted({ host, worktree, step: "adoption" });

  expect(await promote({ argv: [reference, "--to", "ready"], cwd: worktree })).toBe(0);
  accepted({ host, worktree, step: "promote to ready" });

  expect(await promote({ argv: [reference, "--to", "active"], cwd: worktree })).toBe(0);
  accepted({ host, worktree, step: "promote to active" });

  expect(await scaffold({ argv: ["iteration", "ccgh/probe"], cwd: worktree })).toBe(0);
  expect(await scaffold({ argv: ["fix", "ccgh/probe"], cwd: worktree })).toBe(0);

  const content = contentRoot({ from: worktree });
  const probe = readdirSync(join(content, "ccgh", "iterations")).find((name) => name.endsWith("-probe"));

  expect(await scaffold({ argv: ["task", `ccgh/${probe}`, "first"], cwd: worktree })).toBe(0);
  accepted({ host, worktree, step: "scaffolds" });

  const iteration = reference.split("/")[1] as string;
  const specFile = `ccgh/iterations/${iteration}/spec.md`;
  const [taskName] = readdirSync(join(content, "ccgh", "iterations", iteration, "tasks"));
  const taskFile = `ccgh/iterations/${iteration}/tasks/${taskName}`;

  if (throughTheHook) {
    const path = join(content, taskFile);

    await writeFile(path, `${await readFile(path, "utf8")}${modelBody}`, "utf8");
    afterWrite({ input: { tool_input: { file_path: path }, tool_response: {} } });
    accepted({ host, worktree, step: "the model's body, through the hook" });
  }

  // As CI runs them: no formatter is asked.
  await writeIssueNumbers({ root: content, created: [{ file: taskFile, number: 1 }] });
  await writePullRequest({ root: content, file: taskFile, pr: 2 });
  await writeMirror({
    root: content,
    file: taskFile,
    state: { state: "open", pr: 2, merged_at: null },
  });
  await writeCompletion({
    root: content,
    completion: { file: taskFile, pr: 2, mergedAt: "2026-12-19T17:57:07Z" },
  });
  await markShipped({ root: content, specFile });
  accepted({ host, worktree, step: "the bridge's mirror" });

  const before = await snapshot(worktree);

  expect(await init({ argv: ["--no-doctor"], cwd: worktree, diagnose: () => "" })).toBe(0);
  expect(await snapshot(worktree), "a second init").toEqual(before);
};

for (const host of hosts) {
  describe(`a host with ${host.name}`, () => {
    it("accepts every file ccgh writes, the model's included, at every step", async () => {
      const { worktree, reference } = await adopted({ host });

      await walkTheLifecycle({ host, worktree, reference, throughTheHook: true });
    });

    it("accepts what ccgh's own code writes with formatting turned off", async () => {
      const { worktree, reference } = await adopted({
        host,
        extra: { "ccgh.json": '{ "format": false }\n' },
      });

      await walkTheLifecycle({ host, worktree, reference, throughTheHook: false });
    });
  });
}
```

- [ ] **Run it to verify it fails**

The matrix needs every earlier task to load at all (it imports `afterWrite` from task 4), so it
cannot run on the code before the iteration. Prove instead that it can fail: on the iteration
branch, put the quotes back around `fix/**` in `src/workflows/ccgh-push.yml`, then run
`bun test tests/formatting-matrix.test.ts`
Expected: FAIL in "Prettier, single quotes", both with the hook and with `"format": false`, naming
`ccgh-push.yml`. Restore the template (`git checkout src/workflows/ccgh-push.yml`) and
record the failure in the pull request.

- [ ] **Write the implementation**

Nothing to implement when tasks 1 to 4 are merged: run the test on the iteration branch.

Then show it by hand, and record the output of each in the pull request:

1. **A copy of a real host.** Copy `tropi83/reweared` into a scratch directory (never the real
   clone), give it a local `origin` whose default branch is its own, run
   `bun <worktree>/bin/ccgh init` in it, then `promote`, `scaffold`, and a task body written with
   the Write tool in a Claude Code session on that copy, started with
   `claude --plugin-dir <worktree>` so that it loads this branch's plugin and its hook rather than
   the installed one. Then run the
   host's own `prettier --check .`. Expected: no file ccgh wrote is refused.
2. **The documentation site.** In that copy, after `promote` and the mirror writers, run
   `bun <worktree>/bin/ccgh docs --build` with a `site` key set. Expected: the build succeeds, and the
   built iteration page shows who validated it and the task as done.

- [ ] **Run the tests to verify they pass**

Run: `bun test tests/formatting-matrix.test.ts`
Expected: PASS, ten tests.

Run: `bun run lint:fix` (it sorts the imports and wraps the lines as Biome wants), then
`bun run verify` and `bun bin/ccgh validate`
Expected: Biome, `tsc --noEmit` and every test pass; `content is valid`. Note in the pull request
how much the matrix adds to `bun test`: the commit hook runs it.

If a case fails, do not weaken the test or drop the case. Name the file, the host and the step,
and stop: a fix inside the scope of tasks 1 to 4 is made there, with its own failing test; anything
else is a decision for tropi83. The step with formatting turned off is the most likely to find a
limit of neutral writing (an EditorConfig with tabs, a `check` array Biome collapses); such a limit
is reported, and the README says it, rather than hidden.

- [ ] **Commit**

```bash
git add tests/formatting-matrix.test.ts
git commit -m "Prove every file ccgh writes passes the real formatters"
```
