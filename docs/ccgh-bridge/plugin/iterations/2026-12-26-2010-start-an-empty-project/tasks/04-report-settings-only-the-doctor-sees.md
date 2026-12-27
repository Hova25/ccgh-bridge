---
title: Report settings only the doctor sees
order: 4
issue: 330
github:
  state: closed
  pr: 338
  merged_at: 2026-12-27T13:55:39Z
  synced_at: 2026-12-27T21:37:24.279Z
---

# Report settings only the doctor sees

Make `ccgh doctor`, the last step of a start, report three things that fail in silence. A plugin
installed for one project lives in `.claude/settings.json`: while git does not track that file, a session
opened in a worktree has none of ccgh's guards. A private repository on a free plan has no rulesets, and
the doctor answers `?` today although GitHub gives the reason. And GitHub keeps the branches of merged
pull requests unless told otherwise. Each finding is silent when there is nothing to say.

**Files**

- Create: `src/claude-settings.ts`
- Modify: `src/commands/doctor.ts`
- Test: `src/commands/doctor.test.ts`

**Interfaces**

- Consumes: `Run` (`src/default-branch.ts`); `messageOf` (`src/errors.ts`); in `doctor.ts`, `ask`,
  `namesIn` and `uncheckedFindings`, the last one added by task 2.
- Produces, for task 6:
  - `projectSettingsFile = ".claude/settings.json"`
  - `type ProjectSettings = { enablesCcgh: boolean; plugins: string[]; marketplaces: string[]; otherKeys: string[] }`
  - `projectSettings({ repository }): ProjectSettings | null`, which never returns the value of another
    key, since `env` may hold a token
  - `whyTracked: string`

- [ ] **Write the failing test**

```diff
diff --git a/src/commands/doctor.test.ts b/src/commands/doctor.test.ts
--- a/src/commands/doctor.test.ts
+++ b/src/commands/doctor.test.ts
@@ -458,6 +458,18 @@ describe("ccgh doctor", () => {
     expect(diagnose({ cwd: root, gitHook: active, run: enough })[6]?.verdict).toBe("ok");
   });
 
+  it("says a private repository on a free plan cannot require the check", () => {
+    const refused = new Error(
+      "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)",
+    );
+    const run = world({ [branchChecks]: "[]", [ruleChecks]: refused });
+    const finding = diagnose({ cwd: root, gitHook: active, run })[6];
+
+    expect(finding?.verdict).toBe("note");
+    expect(finding?.text).toContain("main cannot require the validate check");
+    expect(finding?.text).toContain("nothing stops a push straight to main");
+  });
+
   it("warns while nobody has chosen the checks, and says nothing once they are", async () => {
     const about = (findings: Finding[]) =>
       findings.filter(({ text }) => text.startsWith("check is missing"));
@@ -474,6 +486,41 @@ describe("ccgh doctor", () => {
     }
   });
 
+  it("notes that merged branches are kept, and only when GitHub says so", () => {
+    const question = "gh api repos/o/r --jq .delete_branch_on_merge";
+    const about = (answer: string | Error) =>
+      diagnose({ cwd: root, gitHook: active, run: world({ [question]: answer }) }).filter(
+        ({ text }) => text.includes("--delete-branch-on-merge"),
+      );
+
+    expect(verdicts(about("false"))).toEqual(["note"]);
+    expect(about("true")).toEqual([]);
+    expect(about("null")).toEqual([]);
+    expect(about(new Error("HTTP 403"))).toEqual([]);
+  });
+
+  it("warns when the file that enables ccgh for the project is not tracked", async () => {
+    const question = "git ls-files -- .claude/settings.json";
+    const about = (answer: string | Error) =>
+      diagnose({ cwd: root, gitHook: active, run: world({ [question]: answer }) }).filter(
+        ({ text }) => text.includes(".claude/settings.json"),
+      );
+    const settings = (enabledPlugins: Record<string, boolean>) =>
+      writeFile(join(root, ".claude", "settings.json"), JSON.stringify({ enabledPlugins }), "utf8");
+
+    await mkdir(join(root, ".claude"));
+    await settings({ "ccgh@ccgh-bridge": true });
+
+    expect(verdicts(about(""))).toEqual(["warn"]);
+    expect(about("")[0]?.text).toContain("worktree");
+    expect(about("")[0]?.text).toContain("git add .claude/settings.json");
+    expect(about(".claude/settings.json")).toEqual([]);
+    expect(verdicts(about(new Error("not a repository")))).toEqual(["?"]);
+
+    await settings({ "ccgh@ccgh-bridge": false, "other@market": true });
+    expect(about("")).toEqual([]);
+  });
+
   // A warning is not a breakage: only a fix fails the command, unless --strict asks for more.
   it("still reports everything else when claude cannot be asked", () => {
     const run = world({ "claude --version": new Error("not found") });
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 src/commands/doctor.test.ts
```

Expected: the refused plan reads `?`, and the two other findings are absent.

- [ ] **Write the implementation**

`src/claude-settings.ts`:

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const projectSettingsFile = ".claude/settings.json";

export type ProjectSettings = {
  enablesCcgh: boolean;
  plugins: string[];
  marketplaces: string[];
  // Names only: `env`, among others, may hold a token.
  otherKeys: string[];
};

const keysOf = (value: unknown): string[] =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? Object.keys(value) : [];

// What the project asks of Claude Code, or null when it asks nothing that can be read.
export const projectSettings = ({ repository }: { repository: string }): ProjectSettings | null => {
  let parsed: Record<string, unknown>;

  try {
    parsed = JSON.parse(readFileSync(join(repository, projectSettingsFile), "utf8"));
  } catch {
    return null;
  }

  const enabled = (parsed?.enabledPlugins ?? {}) as Record<string, unknown>;
  const plugins = keysOf(enabled).filter((name) => enabled[name] === true);

  return {
    enablesCcgh: plugins.some((name) => name.startsWith("ccgh@")),
    plugins,
    marketplaces: keysOf(parsed?.extraKnownMarketplaces),
    otherKeys: keysOf(parsed).filter(
      (key) => key !== "enabledPlugins" && key !== "extraKnownMarketplaces",
    ),
  };
};

export const whyTracked =
  "a session opened in a worktree has none of ccgh's guards unless the worktree carries this file, and a worktree carries only what git tracks";
```

```diff
diff --git a/src/commands/doctor.ts b/src/commands/doctor.ts
--- a/src/commands/doctor.ts
+++ b/src/commands/doctor.ts
@@ -1,6 +1,7 @@
 import { existsSync, readFileSync } from "node:fs";
 import { join } from "node:path";
 import { claudeCodeFinding } from "../claude-code";
+import { projectSettings, projectSettingsFile, whyTracked } from "../claude-settings";
 import { baseBranch, type Configuration, configuration, isBranchName } from "../configuration";
 import { type Run, shellRun } from "../default-branch";
 import { messageOf } from "../errors";
@@ -298,6 +299,19 @@ const namesIn = (answer: string | null): string[] | null => {
   }
 };
 
+// GitHub answers this, with a 403, for a private repository whose plan has no rulesets.
+const needsAPlan = /Upgrade to GitHub Pro or make this repository public/;
+
+const planRefuses = ({ run, cwd, args }: { run: Run; cwd: string; args: string[] }): boolean => {
+  try {
+    run({ command: "gh", args, cwd });
+
+    return false;
+  } catch (error) {
+    return needsAPlan.test(messageOf(error));
+  }
+};
+
 const requiredCheckFinding = ({
   run,
   cwd,
@@ -309,28 +323,32 @@ const requiredCheckFinding = ({
   repository: string;
   base: string;
 }): Finding => {
+  const rules = [
+    "api",
+    `repos/${repository}/rules/branches/${base}?per_page=100`,
+    "--jq",
+    rulesetChecks,
+  ];
   const answers = [
     ask({
       run,
       cwd,
       args: ["api", `repos/${repository}/branches/${base}`, "--jq", protectionChecks],
     }),
-    ask({
-      run,
-      cwd,
-      args: [
-        "api",
-        `repos/${repository}/rules/branches/${base}?per_page=100`,
-        "--jq",
-        rulesetChecks,
-      ],
-    }),
+    ask({ run, cwd, args: rules }),
   ].map(namesIn);
 
   if (answers.some((names) => names?.includes("validate"))) {
     return { verdict: "ok", text: `${base} requires the validate check` };
   }
 
+  if (answers.includes(null) && planRefuses({ run, cwd, args: rules })) {
+    return {
+      verdict: "note",
+      text: `${base} cannot require the validate check: GitHub offers rulesets to this private repository only on a paid plan, such as GitHub Pro, or once it is public; until then nothing stops a push straight to ${base}, or a merge before validate passes`,
+    };
+  }
+
   if (answers.includes(null)) {
     return { verdict: "?", text: `required check: cannot read ${base}'s protection and rulesets` };
   }
@@ -348,6 +366,47 @@ const uncheckedFindings = (settings: Configuration): Finding[] => {
   return notice ? [{ verdict: "warn", text: notice }] : [];
 };
 
+// Only the answer "false" is worth a line: anyone without the rights to change it reads nothing.
+const mergedBranchFindings = ({
+  run,
+  cwd,
+  repository,
+}: {
+  run: Run;
+  cwd: string;
+  repository: string;
+}): Finding[] =>
+  ask({ run, cwd, args: ["api", `repos/${repository}`, "--jq", ".delete_branch_on_merge"] }) ===
+  "false"
+    ? [
+        {
+          verdict: "note",
+          text: "GitHub keeps the branches of merged pull requests; gh repo edit --delete-branch-on-merge deletes each one as it merges",
+        },
+      ]
+    : [];
+
+const projectSettingsFindings = ({ run, root }: { run: Run; root: string }): Finding[] => {
+  if (!projectSettings({ repository: root })?.enablesCcgh) return [];
+
+  let tracked: string;
+
+  try {
+    tracked = run({ command: "git", args: ["ls-files", "--", projectSettingsFile], cwd: root });
+  } catch {
+    return [{ verdict: "?", text: `${projectSettingsFile}: cannot tell whether git tracks it` }];
+  }
+
+  if (tracked.trim() !== "") return [];
+
+  return [
+    {
+      verdict: "warn",
+      text: `${projectSettingsFile} enables ccgh for this project and git does not track it: ${whyTracked}; run git add ${projectSettingsFile}, then commit it`,
+    },
+  ];
+};
+
 const approvalNote: Finding = {
   verdict: "note",
   text: "the bridge writes with GITHUB_TOKEN, so its commits start no run of their own; on a branch whose pull request is open, that pull request's runs for them wait for approval, which anyone with write access gives from the Actions tab",
@@ -443,6 +502,8 @@ export const diagnose = ({
           : unknown({ subject: "required check", why })),
     claudeCodeFinding({ run, cwd: root }),
     ...uncheckedFindings(settings),
+    ...projectSettingsFindings({ run, root }),
+    ...(repository ? mergedBranchFindings({ run, cwd: root, repository }) : []),
     approvalNote,
   ];
 };
```

- [ ] **Run the tests to verify they pass**

```bash
bun test --timeout 30000 src/commands/doctor.test.ts
```

Then, before pushing:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/claude-settings.ts src/commands/doctor.ts src/commands/doctor.test.ts
```

```bash
git commit -m "Report the settings only the doctor sees"
```
