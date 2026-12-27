---
title: Scaffold the checks task
order: 3
issue: 329
github:
  state: closed
  pr: 337
  merged_at: 2026-12-27T12:49:05Z
  synced_at: 2026-12-27T21:37:24.281Z
---

# Scaffold the checks task

Let the first iteration of a project that started empty take the task that chooses its checks, the one
an adoption already writes: `ccgh scaffold task <domain>/<iteration> configure-the-checks --checks`. The
template and the proposal of commands are the adoption's own, moved to a module both use, not copied.
What an adoption writes stays the same to the byte.

**Files**

- Create: `src/commands/checks-task.ts`
- Modify: `src/commands/adoption.ts`, `src/commands/scaffold.ts`, `src/templates/adoption/task.md`, `bin/ccgh`
- Test: `src/commands/scaffold.test.ts`

**Interfaces**

- Consumes: `packageManagerOf` (`src/package-manager.ts`); `taskScaffold`, `write`, `Scaffold`
  (`src/commands/scaffold.ts`).
- Produces:
  - `checkProposal({ repository }): string[]`, still exported by `src/commands/adoption.ts` too
  - `checksTask({ proposal, order, source }): string`
  - `ccghDomain(): Scaffold` in `src/commands/adoption.ts`, which task 6 uses
  - the option `--checks` of `ccgh scaffold task`

- [ ] **Write the failing test**

```diff
diff --git a/src/commands/scaffold.test.ts b/src/commands/scaffold.test.ts
--- a/src/commands/scaffold.test.ts
+++ b/src/commands/scaffold.test.ts
@@ -253,6 +253,40 @@ describe("ccgh scaffold", () => {
     expect(tasks.sort()).toEqual(["01-first.md", "02-second.md"]);
   });
 
+  it("writes the adoption's checks task after the tasks already there", async () => {
+    await run({ argv: ["iteration", "engine/probe"], cwd: root });
+
+    const [iteration = ""] = await readdir(join(root, content, "engine", "iterations"));
+    const tasks = join(root, content, "engine", "iterations", iteration, "tasks");
+    const checks = ["task", `engine/${iteration}`, "configure-the-checks", "--checks"];
+
+    await writeFile(join(root, "package.json"), '{ "scripts": { "lint": "x", "dev": "y" } }');
+    await writeFile(join(root, "bun.lock"), "");
+    await run({ argv: ["task", `engine/${iteration}`, "skeleton"], cwd: root });
+    expect(await run({ argv: checks, cwd: root })).toBe(0);
+
+    const text = await readFile(join(tasks, "02-configure-the-checks.md"), "utf8");
+
+    expect(parseFrontMatter(text).data).toMatchObject({
+      title: "Configure the checks",
+      order: 2,
+      issue: null,
+    });
+    expect(text).toContain("the workflows and `ccgh.json` `ccgh init` wrote");
+    expect(text).toContain("- `bun run lint`");
+    expect(text).not.toContain("bun run dev");
+    expect(text).not.toMatch(/__[A-Z]+__/);
+
+    // The order is part of the name, so the file alone would not stop a second one.
+    expect(await run({ argv: checks, cwd: root })).toBe(1);
+    expect(await readdir(tasks)).toHaveLength(2);
+  });
+
+  it("refuses --checks for anything but a task", async () => {
+    expect(await run({ argv: ["iteration", "engine/probe", "--checks"], cwd: root })).toBe(1);
+    expect(await run({ argv: ["fix", "engine/probe", "--checks"], cwd: root })).toBe(1);
+  });
+
   it("creates a domain, and the content directory when it is missing", async () => {
     await rm(join(root, content), { recursive: true });
 
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 src/commands/scaffold.test.ts
```

Expected: the skeleton of an ordinary task is written, and `--checks` is accepted everywhere.

- [ ] **Write the implementation**

`src/commands/checks-task.ts`:

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packageManagerOf } from "../package-manager";

// The scripts that check rather than build or serve, in the order a reader would run them.
const checking = ["lint", "format:check", "typecheck", "test", "check", "verify"];

const runner = { bun: "bun run", pnpm: "pnpm", yarn: "yarn", npm: "npm run" } as const;

const template = fileURLToPath(new URL("../templates/adoption/task.md", import.meta.url));

export const checkProposal = ({ repository }: { repository: string }): string[] => {
  const manager = packageManagerOf({ repository });

  if (!manager) return [];

  const scripts: Record<string, string> =
    JSON.parse(readFileSync(join(repository, "package.json"), "utf8")).scripts ?? {};

  return checking.filter((name) => name in scripts).map((name) => `${runner[manager]} ${name}`);
};

const proposed = (proposal: string[]): string =>
  proposal.length === 0
    ? "No `package.json` was found, so nothing is proposed: list the repository's own check commands, or none."
    : proposal.map((command) => `- \`${command}\``).join("\n");

// The one task that chooses the checks, whoever asks for it: an adoption, or the first iteration of
// a project that started empty. `source` names the commit that wrote what the task changes.
export const checksTask = ({
  proposal,
  order,
  source,
}: {
  proposal: string[];
  order: number;
  source: string;
}): string =>
  readFileSync(template, "utf8")
    .replaceAll("__ORDER__", String(order))
    .replaceAll("__SOURCE__", source)
    .replaceAll("__PROPOSAL__", proposed(proposal));
```

`src/commands/adoption.ts`, whole:

```ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checksTask } from "./checks-task";
import { prefixAt, type Scaffold } from "./scaffold";

export { checkProposal } from "./checks-task";

const template = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../templates/adoption/${name}`, import.meta.url)), "utf8");

// The domain every repository starts with, adopted or begun empty.
export const ccghDomain = (): Scaffold => ({
  file: "ccgh/index.md",
  content: template("index.md"),
});

export const adoptionContent = ({
  now,
  proposal,
  base,
}: {
  now: Date;
  proposal: string[];
  base: string;
}): { reference: string; files: Scaffold[] } => {
  const iteration = `${prefixAt({ now })}-adopt-ccgh`;
  const directory = `ccgh/iterations/${iteration}`;
  const fill = (text: string) =>
    text.replaceAll("__DAY__", now.toISOString().slice(0, 10)).replaceAll("__BASE__", base);

  return {
    reference: `ccgh/${iteration}`,
    files: [
      ccghDomain(),
      { file: `${directory}/brainstorm.md`, content: fill(template("brainstorm.md")) },
      { file: `${directory}/spec.md`, content: fill(template("spec.md")) },
      {
        file: `${directory}/tasks/01-configure-the-checks.md`,
        content: checksTask({ proposal, order: 1, source: "the adoption commit" }),
      },
    ],
  };
};
```

```diff
diff --git a/src/templates/adoption/task.md b/src/templates/adoption/task.md
--- a/src/templates/adoption/task.md
+++ b/src/templates/adoption/task.md
@@ -1,6 +1,6 @@
 ---
 title: Configure the checks
-order: 1
+order: __ORDER__
 issue: null
 github:
   state: null
@@ -22,7 +22,7 @@ file, and the validation workflow runs on every pull request, and write them int
 
 **Interfaces**
 
-- Consumes: the workflows and `ccgh.json` the adoption commit wrote.
+- Consumes: the workflows and `ccgh.json` __SOURCE__ wrote.
 - Produces: `check` in `ccgh.json`, run as written in the repository root by the commit hook
   and by `ccgh-validate`.
 
diff --git a/bin/ccgh b/bin/ccgh
--- a/bin/ccgh
+++ b/bin/ccgh
@@ -29,7 +29,7 @@ const usage = [
   "  ccgh base",
   "  ccgh scaffold iteration <domain>/<slug>",
   "  ccgh scaffold fix <domain>/<slug>",
-  "  ccgh scaffold task <domain>/<iteration> <slug>",
+  "  ccgh scaffold task <domain>/<iteration> <slug> [--checks]",
   "  ccgh promote <domain>/<iteration> --to <status> [--dry-run]",
   "  ccgh require-a-home [<base> [<changed...>]]",
   "  ccgh docs [--port <n>] [--build]",
diff --git a/src/commands/scaffold.ts b/src/commands/scaffold.ts
--- a/src/commands/scaffold.ts
+++ b/src/commands/scaffold.ts
@@ -7,6 +7,7 @@ import { identity } from "../identity";
 import { scalar } from "../model/front-matter";
 import { DATED_PREFIX, SLUG } from "../model/schemas";
 import { contentRoot, repositoryRoot } from "../project";
+import { checkProposal, checksTask } from "./checks-task";
 
 export type Scaffold = { file: string; content: string };
 
@@ -306,21 +307,21 @@ const existingIterations = async ({
   }
 };
 
-const nextOrder = async ({
+const existingTasks = async ({
   root,
   reference,
 }: {
   root: string;
   reference: string;
-}): Promise<number> => {
+}): Promise<string[]> => {
   const [domain, iteration] = reference.split("/");
 
   try {
     const files = await readdir(join(root, `${domain}/iterations/${iteration}/tasks`));
 
-    return files.filter((name) => name.endsWith(".md")).length + 1;
+    return files.filter((name) => name.endsWith(".md"));
   } catch {
-    return 1;
+    return [];
   }
 };
 
@@ -333,6 +334,10 @@ export const run = async ({ argv, cwd }: { argv: string[]; cwd: string }): Promi
   const at = argv.includes("--at") ? argv[argv.indexOf("--at") + 1] : undefined;
 
   try {
+    if (argv.includes("--checks") && kind !== "task") {
+      throw new Error("--checks goes with ccgh scaffold task");
+    }
+
     if (argv.includes("--at") && (at === undefined || !prefixPattern.test(at))) {
       throw new Error(`--at takes a prefix shaped yyyy-mm-dd-HHMM, got ${at ?? "nothing"}`);
     }
@@ -382,9 +387,24 @@ export const run = async ({ argv, cwd }: { argv: string[]; cwd: string }): Promi
     }
 
     if (kind === "task" && target && slug) {
-      const order = await nextOrder({ root, reference: target });
+      const existing = await existingTasks({ root, reference: target });
+      const order = existing.length + 1;
+      const task = taskScaffold({ reference: target, slug, order });
+
+      if (argv.includes("--checks")) {
+        // The order is in the name, so a second one would be written beside the first.
+        const same = existing.find((name) => name.replace(/^\d+-/, "") === `${slug}.md`);
+
+        if (same) throw new Error(`${target} already has ${same}; refusing to write a second one`);
+
+        task.content = checksTask({
+          proposal: checkProposal({ repository }),
+          order,
+          source: "`ccgh init`",
+        });
+      }
 
-      await write({ root, files: [taskScaffold({ reference: target, slug, order })], shape });
+      await write({ root, files: [task], shape });
 
       return 0;
     }
@@ -400,7 +420,7 @@ export const run = async ({ argv, cwd }: { argv: string[]; cwd: string }): Promi
       "  ccgh scaffold domain <name>",
       "  ccgh scaffold iteration <domain>/<slug> [--at yyyy-mm-dd-HHMM]",
       "  ccgh scaffold fix <domain>/<slug>",
-      "  ccgh scaffold task <domain>/<iteration> <slug>",
+      "  ccgh scaffold task <domain>/<iteration> <slug> [--checks]",
       "",
     ].join("\n"),
   );
```

- [ ] **Run the tests to verify they pass**

```bash
bun test --timeout 30000 src/commands/scaffold.test.ts src/commands/adoption.test.ts src/commands/init.test.ts
```

The tests of the adoption are not touched. Compare its content with that of 1.6.2 as well: import
`adoptionContent` from this branch and from a checkout of the tag `v1.6.2`, call both with the same
date, base and proposal, once with an empty proposal and once with two commands, and compare the JSON.
Expected: identical.

Then, before pushing:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/commands src/templates/adoption/task.md bin/ccgh
```

```bash
git commit -m "Scaffold the task that chooses the checks"
```
