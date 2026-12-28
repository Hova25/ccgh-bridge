---
title: Check every commit but text
order: 1
issue: 356
github:
  state: closed
  pr: 358
  merged_at: 2026-12-28T18:15:17Z
  synced_at: 2026-12-28T19:34:47.382Z
---

# Check every commit but text

Run `check` before every commit Claude makes, whatever its language, unless every change it records is text:
Markdown, or ccgh's content directory. Today it runs only when a JavaScript or TypeScript file is staged, so a
Kotlin or Rust project is not checked before a commit. A file that is only deleted counts too, which no
language had. The definition of text is one short function with its own tests.

**Files**

- Create: `hooks/staged-text.ts`
- Modify: `hooks/rules/check-staged-files.ts`, `hooks/context.ts`, `hooks/shell.ts`
- Modify: `README.md`, `src/templates/adoption/task.md`
- Test: `hooks/staged-text.test.ts`, `hooks/rules/check-staged-files.test.ts`, `hooks/shell.test.ts`,
  `hooks/rules/require-a-home.test.ts`

**Interfaces**

- Consumes: nothing from another task. The two can be accepted or refused on their own.
- Produces:
  - `isText({ file, content }: { file: string; content: string }): boolean` in `hooks/staged-text.ts`
  - `stagedChanges: () => string[]` in `Context`, beside `stagedFiles`, which does not change

- [ ] **Write the failing test**

`hooks/staged-text.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { isText } from "./staged-text";

const content = "docs/ccgh-bridge";

describe("isText", () => {
  it.each(["README.md", "docs/guide/setup.md", "NOTES.MD", `${content}/app/index.md`])(
    "takes %s for text",
    (file) => {
      expect(isText({ file, content })).toBe(true);
    },
  );

  it("takes everything in the content directory for text, whatever its extension", () => {
    expect(isText({ file: `${content}/app/diagram.svg`, content })).toBe(true);
  });

  it.each([
    "src/a.ts",
    "app/src/main/java/A.kt",
    "native/src/lib.rs",
    "Cargo.toml",
    "build.gradle.kts",
    "biome.json",
    "Dockerfile",
    "LICENSE",
    "notes.txt",
    "page.mdx",
    "docs/ccgh-bridge-tools/run.sh",
  ])("does not take %s for text", (file) => {
    expect(isText({ file, content })).toBe(false);
  });
});
```

One test is replaced, on purpose: a commit of `biome.json` was expected to run nothing, and must now be checked,
since that file decides what the linter does. `require-a-home` only gains the new member of its context.

```diff
diff --git a/hooks/rules/check-staged-files.test.ts b/hooks/rules/check-staged-files.test.ts
--- a/hooks/rules/check-staged-files.test.ts
+++ b/hooks/rules/check-staged-files.test.ts
@@ -15,7 +15,8 @@ const context = ({
   check?: string[];
 }) =>
   fake({
-    stagedFiles: () => files,
+    stagedChanges: () => files,
+    content: () => "docs/ccgh-bridge",
     check: () => failures,
     configuration: () => ({ check }),
   });
@@ -50,15 +51,46 @@ describe("check-staged-files", () => {
     expect(decision).toMatch(/ccgh\.json/);
   });
 
-  it("ignores a commit staging nothing it can check", () => {
+  it("leaves alone a commit of text only", () => {
     const decision = decide({
       input: commit,
-      context: context({ files: ["README.md", "biome.json"], failures: "should not be reached" }),
+      context: context({
+        files: ["README.md", "docs/ccgh-bridge/app/index.md", "docs/ccgh-bridge/app/flow.svg"],
+        failures: "should not be reached",
+      }),
     });
 
     expect(decision).toBeNull();
   });
 
+  // It decides what the linter does, so a commit of it alone can break every check.
+  it("checks a commit of biome.json alone", () => {
+    const decision = decide({
+      input: commit,
+      context: context({ files: ["biome.json"], failures: "biome.json: unknown rule" }),
+    });
+
+    expect(decision).toContain("biome.json: unknown rule");
+  });
+
+  it("checks a commit whatever the language of its files", () => {
+    for (const file of [
+      "A.kt",
+      "build.gradle.kts",
+      "lib.rs",
+      "Cargo.toml",
+      "main.go",
+      "Dockerfile",
+    ]) {
+      const decision = decide({
+        input: commit,
+        context: context({ files: ["README.md", file], failures: `${file}: failed` }),
+      });
+
+      expect(decision, file).toContain(`${file}: failed`);
+    }
+  });
+
   it("ignores a commit staging nothing at all", () => {
     expect(decide({ input: commit, context: context({ files: [] }) })).toBeNull();
   });
diff --git a/hooks/rules/require-a-home.test.ts b/hooks/rules/require-a-home.test.ts
--- a/hooks/rules/require-a-home.test.ts
+++ b/hooks/rules/require-a-home.test.ts
@@ -9,6 +9,7 @@ const context = ({ branch, files }: { branch: string; files: string[] }): Contex
   currentBranch: () => branch,
   hasCommits: () => true,
   stagedFiles: () => files,
+  stagedChanges: () => files,
   content: () => content,
   repository: () => "/repo",
   check: () => "",
diff --git a/hooks/shell.test.ts b/hooks/shell.test.ts
--- a/hooks/shell.test.ts
+++ b/hooks/shell.test.ts
@@ -151,6 +151,26 @@ describe("the staged files", () => {
 
   it("are none when nothing is staged", async () => {
     expect((await stage([])).stagedFiles()).toEqual([]);
+    expect(shell({ directory }).stagedChanges()).toEqual([]);
+  });
+
+  // A deleted file is nowhere to be read, and the code that called it no longer builds.
+  it("count, among the changes, a file deleted and both names of a file moved", async () => {
+    await stage(["src/A.kt", "src/B.kt"]);
+
+    for (const args of [
+      ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "x"],
+      ["rm", "-q", "src/A.kt"],
+      ["mv", "src/B.kt", "B.md"],
+    ]) {
+      expect(spawnSync(["git", ...args], { cwd: directory }).exitCode).toBe(0);
+    }
+
+    expect(shell({ directory }).stagedChanges()).toEqual(["B.md", "src/A.kt", "src/B.kt"]);
+
+    await configure(["no-such-check-command-anywhere"]);
+
+    expect(checkStagedFiles({ input, context: shell({ directory }) })).toContain("could not run");
   });
 
   it("have their check run, whatever their names hold", async () => {
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 hooks/staged-text.test.ts hooks/rules/check-staged-files.test.ts hooks/shell.test.ts
```

Expected: FAIL. `hooks/staged-text.ts` does not exist, the rule reads `stagedFiles`, which its test no longer
describes, and the shell has no `stagedChanges`.

- [ ] **Write the implementation**

`hooks/staged-text.ts`:

```ts
const markdown = /\.md$/i;

// The only files a commit may record without the repository's checks: Markdown, and what ccgh keeps
// in its content directory, which has a validation of its own. Anything else may decide what a check
// answers, a file nobody thought of included.
export const isText = ({ file, content }: { file: string; content: string }): boolean =>
  markdown.test(file) || file.startsWith(`${content}/`);
```

```diff
diff --git a/hooks/context.ts b/hooks/context.ts
--- a/hooks/context.ts
+++ b/hooks/context.ts
@@ -8,6 +8,8 @@ export type Context = {
   // Whether any branch, tag or remote branch known here holds a commit.
   hasCommits: () => boolean;
   stagedFiles: () => string[];
+  // The same, with the files the commit deletes and both names of one it moves.
+  stagedChanges: () => string[];
   // The commands of `check`, run as written in the repository root: what they report, or "".
   check: () => string;
   // The content directory, relative to the repository root. The engine resolves it; a rule
diff --git a/hooks/rules/check-staged-files.ts b/hooks/rules/check-staged-files.ts
--- a/hooks/rules/check-staged-files.ts
+++ b/hooks/rules/check-staged-files.ts
@@ -2,8 +2,7 @@ import { commitCommand } from "../commit";
 import type { Decide } from "../context";
 import { commandText, readCommits } from "../read-commits";
 import { withoutHeredocBodies } from "../shell-words";
-
-const checkable = /\.(?:[cm]?[jt]sx?|astro|vue|svelte)$/;
+import { isText } from "../staged-text";
 
 export const decide: Decide = ({ input, context }) => {
   const text = commandText(input);
@@ -25,7 +24,11 @@ export const decide: Decide = ({ input, context }) => {
   const unread = commits === 0 && commitCommand.test(withoutHeredocBodies(text));
   const known = (commits === 0 && !unread) || (readable && commits === 1 && named);
 
-  if (known && !context.stagedFiles().some((file) => checkable.test(file))) return null;
+  if (known) {
+    const changes = context.stagedChanges();
+
+    if (changes.every((file) => isText({ file, content: context.content() }))) return null;
+  }
 
   const failures = context.check();
 
diff --git a/hooks/shell.ts b/hooks/shell.ts
--- a/hooks/shell.ts
+++ b/hooks/shell.ts
@@ -75,6 +75,8 @@ export const shell = ({ directory }: { directory: string }): Context => {
     hasCommits: () => git("rev-list", "--all", "--max-count=1").trim() !== "",
     stagedFiles: () =>
       git("diff", "--cached", "-z", "--name-only", "--diff-filter=d").split("\0").filter(Boolean),
+    stagedChanges: () =>
+      git("diff", "--cached", "-z", "--name-only", "--no-renames").split("\0").filter(Boolean),
     check: () =>
       (configuration({ from: directory }).check ?? [])
         .map((command) => {
```

Then the two texts that say when `check` runs:

```diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -192,7 +192,8 @@ command that checks the whole repository, such as `bun run verify`, checks exact
 started without a shell, on every system: quotes keep words together, and a command that needs one,
 such as `bun run lint && bun test`, is refused with the reason rather than run in part. List two
 commands instead, or a script that runs both. They
-run when the commit stages a JavaScript or TypeScript file, and whenever the hook cannot tell
+run before every commit but one of text only, which is Markdown and what the content directory
+holds, whatever the language of the project, and whenever the hook cannot tell
 what the commit will record: a command that stages files itself (`git add a.ts && git commit`,
 `git commit -a`, paths after `git commit`), a commit run inside another command, behind a
 prefix, or by a git it cannot read. With none, it runs nothing rather than somebody else's
```

```diff
diff --git a/src/templates/adoption/task.md b/src/templates/adoption/task.md
--- a/src/templates/adoption/task.md
+++ b/src/templates/adoption/task.md
@@ -11,9 +11,9 @@ github:
 
 # Configure the checks
 
-Choose the commands the commit hook runs before a commit that stages a JavaScript or TypeScript
-file, and the validation workflow runs on every pull request, and write them into `check` in
-`ccgh.json`. ccgh does not guess them: it proposes, and this task decides.
+Choose the commands the commit hook runs before every commit but one of text only, and the
+validation workflow runs on every pull request, and write them into `check` in `ccgh.json`. ccgh
+does not guess them: it proposes, and this task decides.
 
 **Files**
 
@@ -33,7 +33,7 @@ __PROPOSAL__
 The commit hook runs each command as written, in the repository's root, and appends nothing:
 `tsc --noEmit` checks the whole project, as it does in CI. Every listed command runs before each
 such commit, and before any commit whose staged files the hook cannot tell, so a slow one slows
-every commit. Leave `check` empty when the repository's own CI already runs them.
+them all. Leave `check` empty when the repository's own CI already runs them.
 
 - [ ] **Run each proposed command once from the repository root**, the way the hook will run it.
 
```

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add hooks README.md src/templates/adoption/task.md
```

```bash
git commit -m "Check every commit but text"
```
