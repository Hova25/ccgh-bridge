---
title: Follow it in what ccgh writes
order: 4
issue: 425
github:
  state: closed
  pr: 432
  merged_at: 2027-01-01T20:07:46Z
  synced_at: 2027-01-01T22:11:27.976Z
---

# Follow it in what ccgh writes

Claude copies the commits the skills give, and `ccgh init` makes one itself. Bring them all to the format that
the hook now asks for, and show that format in the skills that leave the message to Claude and in the block
`ccgh init` writes in `CLAUDE.md`. A test reads the command of each skill as the hook does and judges it, so that
ccgh cannot tell Claude to write what ccgh refuses.

**Files**

- Modify: `skills/open-fix/SKILL.md`, `skills/open-iteration/SKILL.md`, `skills/validate-iteration/SKILL.md`,
  `skills/launch-iteration/SKILL.md`, `skills/decompose-into-tasks/SKILL.md`
- Modify: `src/commands/init.ts`, `src/commands/start-report.ts`, `src/templates/claude-md.md`
- Modify, by `ccgh init`: `CLAUDE.md`
- Test: `tests/commit-messages.test.ts`, `tests/plugin.test.ts`, `src/commands/init.test.ts`,
  `src/commands/start.test.ts`, `src/commands/start-report.test.ts`

**Interfaces**

- Consumes:
  - `faultsOf({ message, content, changed, exists }): string[]`, `commitFormat: string` and
    `commitTypes: string[]` from `src/commit-message.ts`, which task 1 wrote
  - `commitMessagesOf(input: HookInput): CommitMessage[]` from `hooks/commit-messages.ts`, which task 2 wrote
- Produces: nothing a later task calls. The titles are `docs(<domain>): validate <iteration>`,
  `docs(<domain>): launch <iteration>`, `chore(ccgh): adopt ccgh` and `chore(ccgh): start with ccgh`.

- [ ] **Write the failing test**

`tests/commit-messages.test.ts`:

````ts
import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { commitMessagesOf } from "../hooks/commit-messages";
import { commitFormat, commitTypes, faultsOf } from "../src/commit-message";

const root = join(import.meta.dir, "..");
const dated = "2026-01-01-0900-probe";
const files = new Set([
  "docs/app",
  `docs/app/fixes/${dated}.md`,
  `docs/app/iterations/${dated}/spec.md`,
]);

const filled = (command: string): string =>
  command
    .replaceAll(/^ {3}/gm, "")
    .replaceAll("<type>", "fix")
    .replaceAll("<domain>", "app")
    .replaceAll(/<iteration>|<yyyy-mm-dd-HHMM>-<slug>/g, dated)
    .replaceAll(/: <what [^>]*>/g, ": judge a command")
    .replaceAll(/<Why[^>]*>/g, "It was wrong.");

const commitsOf = async (skill: string): Promise<string[]> => {
  const body = await readFile(join(root, "skills", skill, "SKILL.md"), "utf8");

  return [...body.matchAll(/```bash\n([\s\S]*?)```/g)]
    .map(([, code = ""]) => filled(code))
    .filter((code) => /^git commit/m.test(code));
};

describe("the commit a skill gives", () => {
  // Claude copies it, so a hook would refuse what ccgh itself told it to write.
  it.each(["open-fix", "open-iteration", "validate-iteration", "launch-iteration"])(
    "follows the format in %s",
    async (skill) => {
      const commands = await commitsOf(skill);

      expect(commands).toHaveLength(1);

      const [message] = commitMessagesOf({
        tool_name: "Bash",
        tool_input: { command: commands[0] as string },
      });

      expect(
        message?.kind === "text"
          ? faultsOf({
              message: message.text,
              content: "docs",
              changed: null,
              exists: (file) => files.has(file),
            })
          : message,
      ).toEqual([]);
    },
  );
});

describe("the format CLAUDE.md shows", () => {
  it("is the one a refusal shows, with every type", async () => {
    const template = await readFile(join(root, "src", "templates", "claude-md.md"), "utf8");

    expect(template).toContain(`\`\`\`\n${commitFormat}\n\`\`\``);

    for (const type of commitTypes) expect(template, type).toContain(`\`${type}\``);
  });
});
````

Four existing tests pin the texts this task replaces, as the specification announces. Each keeps what it
verifies, with the new text, and the one on the adoption judges the whole message too.

```diff
diff --git a/src/commands/init.test.ts b/src/commands/init.test.ts
--- a/src/commands/init.test.ts
+++ b/src/commands/init.test.ts
@@ -7,6 +7,7 @@ import { dirname, join } from "node:path";
 import { load } from "js-yaml";
 import { linkPackage, verdict } from "../../tests/host";
 import { spawnSync } from "../../tests/processes";
+import { faultsOf } from "../commit-message";
 import { type Run, shellRun } from "../default-branch";
 import { callsSetupAction } from "../setup-action";
 import { run } from "./init";
@@ -770,8 +771,17 @@ describe("ccgh init on a repository that has not adopted ccgh", () => {
 
     const inside = join(base, "worktrees", worktree);
     const committed = git(["show", "--name-only", "--format=%s", "HEAD"], inside).split("\n");
+    const message = git(["log", "-1", "--format=%B"], inside);
 
-    expect(committed[0]).toBe("Adopt ccgh");
+    expect(committed[0]).toBe("chore(ccgh): adopt ccgh");
+    expect(
+      faultsOf({
+        message,
+        content: "docs/ccgh-bridge",
+        changed: null,
+        exists: (file) => existsSync(join(inside, file)),
+      }),
+    ).toEqual([]);
     expect(committed).toContain(".github/workflows/ccgh-validate.yml");
     expect(committed).toContain("ccgh.json");
     expect(committed).toContain("CLAUDE.md");
diff --git a/src/commands/start-report.test.ts b/src/commands/start-report.test.ts
--- a/src/commands/start-report.test.ts
+++ b/src/commands/start-report.test.ts
@@ -78,7 +78,7 @@ describe("what ccgh init says of a project it starts", () => {
 
     expect(said).toContain("The remote origin is not on GitHub");
     expect(said).not.toMatch(/^gh /m);
-    expect(said).toContain('\ngit commit -m "Start with ccgh"\n');
+    expect(said).toContain('\ngit commit -m "chore(ccgh): start with ccgh"\n');
   });
 
   it("shows forty files and counts the others", () => {
diff --git a/src/commands/start.test.ts b/src/commands/start.test.ts
--- a/src/commands/start.test.ts
+++ b/src/commands/start.test.ts
@@ -236,7 +236,7 @@ describe("ccgh init in an empty repository", () => {
   it("gives the GitHub steps in order, only the private form, and no wider right", async () => {
     const said = (await prepare()).out();
     const steps = [
-      'git commit -m "Start with ccgh"',
+      'git commit -m "chore(ccgh): start with ccgh"',
       "gh repo create --source=. --private --remote=origin --push",
       "-f default_workflow_permissions=read -F can_approve_pull_request_reviews=true",
       "gh repo edit --delete-branch-on-merge",
diff --git a/tests/plugin.test.ts b/tests/plugin.test.ts
--- a/tests/plugin.test.ts
+++ b/tests/plugin.test.ts
@@ -221,7 +221,7 @@ describe("launching an iteration", () => {
 
     expect(promote).toBeGreaterThan(-1);
     expect(push).toBeGreaterThan(promote);
-    expect(body).toContain('git commit -m "Launch $reference"');
+    expect(body).toContain('git commit -m "docs(<domain>): launch <iteration>"');
     expect(body).toContain("`ccgh-push`");
     expect(existsSync(join(root, "src", "workflows", "ccgh-push.yml"))).toBe(true);
     expect(body).not.toContain("documentation-to-github");
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./tests/commit-messages.test.ts ./tests/plugin.test.ts ./src/commands/init.test.ts ./src/commands/start.test.ts ./src/commands/start-report.test.ts
```

Every test of the first file fails, since no skill and no template shows the format, and so do the four tests
whose text changed.

- [ ] **Write the implementation**

The skills. `<domain>` and `<iteration>` are the two halves of the reference each one is given.

````diff
diff --git a/skills/decompose-into-tasks/SKILL.md b/skills/decompose-into-tasks/SKILL.md
--- a/skills/decompose-into-tasks/SKILL.md
+++ b/skills/decompose-into-tasks/SKILL.md
@@ -22,6 +22,9 @@ is a failure: repeat the content.
 Size a task so that it carries one test cycle and could be accepted or rejected on its own.
 Fold setup, configuration and documentation into the task whose deliverable needs them.
 
+End each task with its commit, message included: a title `<type>(<domain>): <subject>`, a description that
+says why, and `Record: <iteration>/<task>`, where `<task>` is the name of the task's file without `.md`.
+
 Order tasks so that each one's dependencies come before it. Do not add dependency fields
 between tasks; `order` is the only sequencing the contract has.
 
diff --git a/skills/launch-iteration/SKILL.md b/skills/launch-iteration/SKILL.md
--- a/skills/launch-iteration/SKILL.md
+++ b/skills/launch-iteration/SKILL.md
@@ -38,7 +38,7 @@ Promote `$reference` from `ready` to `active`.
    ```
 
    ```bash
-   git commit -m "Launch $reference"
+   git commit -m "docs(<domain>): launch <iteration>"
    ```
 
    ```bash
diff --git a/skills/open-fix/SKILL.md b/skills/open-fix/SKILL.md
--- a/skills/open-fix/SKILL.md
+++ b/skills/open-fix/SKILL.md
@@ -80,9 +80,20 @@ most likely to cause.
    ```
 
    ```bash
-   git commit
+   git commit -F - <<'EOF'
+   <type>(<domain>): <what changes, in the imperative>
+
+   <Why: what was wrong, and what came of it.>
+
+   Record: <yyyy-mm-dd-HHMM>-<slug>
+   EOF
    ```
 
+   The type is `fix`, unless the change is of another kind, such as `docs`, `chore` or `perf`. The title
+   holds 72 characters at most, without a capital after the colon or a final period. `Record:` names the
+   file of step 3 without its `.md`; any other trailer, such as `Co-Authored-By:`, goes on the next line,
+   with no blank line between them. A hook refuses a message that departs from this.
+
    A hook refuses a commit on a `fix/` branch that stages no record, and the validation
    workflow refuses the pull request. Committing them apart is not a shortcut, it is a
    refused commit.
diff --git a/skills/open-iteration/SKILL.md b/skills/open-iteration/SKILL.md
--- a/skills/open-iteration/SKILL.md
+++ b/skills/open-iteration/SKILL.md
@@ -86,9 +86,19 @@ a specification nobody argued with.
    ```
 
    ```bash
-   git commit
+   git commit -F - <<'EOF'
+   docs(<domain>): <what the iteration proposes, in the imperative>
+
+   <Why: the problem it answers.>
+
+   Record: <yyyy-mm-dd-HHMM>-<slug>
+   EOF
    ```
 
+   The title holds 72 characters at most, without a capital after the colon or a final period. `Record:`
+   names the iteration; any other trailer, such as `Co-Authored-By:`, goes on the next line, with no blank
+   line between them. A hook refuses a message that departs from this.
+
 8. Start the documentation site, so that the brainstorm, the specification and the tasks are
    read on the site rather than from file paths:
 
diff --git a/skills/validate-iteration/SKILL.md b/skills/validate-iteration/SKILL.md
--- a/skills/validate-iteration/SKILL.md
+++ b/skills/validate-iteration/SKILL.md
@@ -35,7 +35,7 @@ Promote `$reference` from `draft` to `ready`, then open the pull request that re
    ```
 
    ```bash
-   git commit -m "Validate $reference"
+   git commit -m "docs(<domain>): validate <iteration>"
    ```
 
    ```bash
````

What the command writes and prints:

```diff
diff --git a/src/commands/init.ts b/src/commands/init.ts
--- a/src/commands/init.ts
+++ b/src/commands/init.ts
@@ -515,6 +515,12 @@ const abandonedBecause = ({
   ].join("\n");
 };
 
+const adoptionMessage = (reference: string): string[] => [
+  "chore(ccgh): adopt ccgh",
+  "Specifications, decisions and fixes are now recorded with the code, and CI checks them.",
+  `Record: ${reference.split("/")[1]}`,
+];
+
 // Answers where the result lives as well, since an adoption writes into a worktree of its own.
 const adopt = async ({
   argv,
@@ -587,7 +593,10 @@ const adopt = async ({
 
     git({ cwd: worktree, args: ["add", "-A"] });
     refuseWhatGitSkipped({ worktree, files });
-    git({ cwd: worktree, args: ["commit", "-q", "-m", "Adopt ccgh"] });
+    git({
+      cwd: worktree,
+      args: ["commit", "-q", ...adoptionMessage(branch).flatMap((part) => ["-m", part])],
+    });
   } catch (error) {
     const left = await undoAdoption({ repository, branch, worktree, madeParent });
 
diff --git a/src/commands/start-report.ts b/src/commands/start-report.ts
--- a/src/commands/start-report.ts
+++ b/src/commands/start-report.ts
@@ -146,7 +146,7 @@ export const startReport = (prepared: Prepared): string => {
     "Next, in this order:",
     "",
     "1. Make the first commit, in a command of its own. In Claude Code, a hook asks you to confirm it:",
-    'git commit -m "Start with ccgh"',
+    'git commit -m "chore(ccgh): start with ccgh"',
     ...gitHubSteps(start),
     "",
     "Then open the first iteration, the project's skeleton:",
```

The block of `CLAUDE.md`, in its template:

````diff
diff --git a/src/templates/claude-md.md b/src/templates/claude-md.md
--- a/src/templates/claude-md.md
+++ b/src/templates/claude-md.md
@@ -58,6 +58,20 @@ Run `git commit` in a command of its own, after `git add`: the hooks read what i
 the command starts, so when one command does both they see nothing, and a missing fix record is
 found only by CI.
 
+A commit message says what changed, why, and where the reasoning is recorded:
+
+```
+<type>(<domain>): <subject, in the imperative>
+
+<Why the change was made.>
+
+Record: <fix>, <iteration> or <iteration>/<task>
+```
+
+The types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and
+`test`. The title holds 72 characters at most, without a capital after the colon or a final period. Any
+other trailer, such as `Co-Authored-By:`, follows `Record:` with no blank line between them.
+
 Merge every pull request with `gh pr merge --merge`. Never squash and never rebase-merge: both
 rewrite commits, which forces every branch stacked on the merged one to be rebased, and both
 collapse the step-by-step history a task's commits record.
````

Then write this repository's own block again from it, never by hand:

```bash
bun bin/ccgh init --from ./
```

Only `CLAUDE.md` changes, by the same fourteen lines.

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add skills src tests CLAUDE.md
```

```bash
git commit -F - <<'EOF'
feat(plugin): write every commit of ccgh in its own format

The skills said `git commit` and nothing more, or gave a title the hook now refuses.
Claude copies what they show, so they show a message that passes.

Record: 2027-01-01-1201-check-commit-messages/04-follow-it-in-what-ccgh-writes
EOF
```
