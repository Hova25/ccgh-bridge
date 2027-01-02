---
title: Judge beside a project's own hook
order: 7
issue: 428
github:
  state: closed
  pr: 435
  merged_at: 2027-01-01T21:43:16Z
  synced_at: 2027-01-01T22:11:27.976Z
---

# Judge beside a project's own hook

The rule steps aside for any active `commit-msg` git hook, since ccgh cannot tell what a hook looks at. In a
project whose hook only looks for personal data, nothing would ever ask for the format, and nothing would say so.
Let `commits.convention` take `"always"`, which makes Claude's hook judge beside that git hook, and let
`ccgh doctor` note that the rule steps aside while the project has not chosen. The default does not change.

**Files**

- Modify: `src/configuration-file.ts`, `hooks/rules/check-commit-message.ts`, `src/commands/doctor.ts`, `README.md`
- Test: `hooks/rules/check-commit-message.test.ts`, `src/configuration.test.ts`, `src/commands/commits.test.ts`,
  `src/commands/doctor.test.ts`

**Interfaces**

- Consumes:
  - `commits?: { convention?: boolean; ci?: boolean }` in `Configuration`, and `commitMessageHook` in `Context`,
    which task 3 added
  - `gitHookState({ directory, name }): HookState` from `src/git-hooks.ts`, which knows `commit-msg` since task 3
  - `ccgh commits`, which task 5 wrote. It only asks whether `convention` is `false`, so it does not change
- Produces:
  - `convention?: boolean | "always"` in `Configuration`
  - `messageHook?: () => HookState`, an optional parameter of `diagnose` in `src/commands/doctor.ts`, which a test
    passes to answer for git

- [ ] **Write the failing test**

Tests are added, and a row to the table of refused values; no existing one changes.

```diff
diff --git a/hooks/rules/check-commit-message.test.ts b/hooks/rules/check-commit-message.test.ts
--- a/hooks/rules/check-commit-message.test.ts
+++ b/hooks/rules/check-commit-message.test.ts
@@ -100,4 +100,24 @@ describe("check-commit-message", () => {
   it("judges when it cannot tell whether the project checks its messages", () => {
     expect(said({ command: bad, given: { commitMessageHook: () => "unknown" } })).not.toBeNull();
   });
+
+  describe('with the convention set to "always"', () => {
+    const always: Partial<Context> = {
+      configuration: () => ({ commits: { convention: "always" } }),
+      commitMessageHook: () => "active",
+    };
+
+    it("judges beside a git hook that checks the messages too", () => {
+      expect(said({ command: bad, given: always })).toContain("Refusing this commit message");
+      expect(said({ command: `git commit -F - <<'EOF'\n${good}\nEOF`, given: always })).toBeNull();
+    });
+
+    it.each<[string, Partial<Context>]>([
+      ["there is no commit yet", { hasCommits: () => false }],
+      ["a merge is being concluded", { isMerging: () => true }],
+      ["ccgh was never adopted", { fileExists: () => false }],
+    ])("still steps aside when %s", (_, given) => {
+      expect(said({ command: bad, given: { ...always, ...given } })).toBeNull();
+    });
+  });
 });
diff --git a/src/commands/commits.test.ts b/src/commands/commits.test.ts
--- a/src/commands/commits.test.ts
+++ b/src/commands/commits.test.ts
@@ -128,6 +128,20 @@ describe("ccgh commits", () => {
     expect(await judged()).toEqual({ code: 0, said: "commits: 1 judged, 4 left alone\n" });
   });
 
+  it('judges with the convention set to "always" as it does by default', async () => {
+    await commit({
+      message: good,
+      files: {
+        "ccgh.json": '{ "commits": { "ci": true, "convention": "always" } }',
+        [record]: "x\n",
+      },
+    });
+    expect((await judged()).code).toBe(0);
+
+    await commit({ message: "Update things" });
+    expect((await judged()).code).toBe(1);
+  });
+
   it("looks for records in the tree of the commit, under the content directory it names", async () => {
     await commit({
       message: good,
diff --git a/src/commands/doctor.test.ts b/src/commands/doctor.test.ts
--- a/src/commands/doctor.test.ts
+++ b/src/commands/doctor.test.ts
@@ -882,3 +882,40 @@ describe("ccgh doctor on the commits", () => {
     expect(about()).toEqual([]);
   });
 });
+
+describe("ccgh doctor on a commit-msg git hook", () => {
+  const about = (messageHook?: () => HookState) =>
+    diagnose({ cwd: root, gitHook: active, messageHook, run: world() }).filter(({ text }) =>
+      text.includes("commit-msg"),
+    );
+
+  it("notes that the convention leaves the messages to the hook, and how to have both", async () => {
+    for (const settings of [{}, { commits: { convention: true } }]) {
+      await configure({ repository: "o/r", check: [], ...settings });
+      expect(verdicts(about(active)), JSON.stringify(settings)).toEqual(["note"]);
+      expect(about(active)[0]?.text).toContain('"commits": { "convention": "always" }');
+    }
+  });
+
+  it("says nothing once the project has chosen, nor when the hook is not seen to run", async () => {
+    for (const convention of ["always", false]) {
+      await configure({ repository: "o/r", check: [], commits: { convention } });
+      expect(about(active), String(convention)).toEqual([]);
+    }
+
+    await configure({ repository: "o/r", check: [] });
+    expect(about(() => "absent")).toEqual([]);
+    expect(about(() => "unknown")).toEqual([]);
+  });
+
+  it("asks git itself when nobody answers for it", async () => {
+    await configure({ repository: "o/r", check: [] });
+    execFileSync("git", ["init", "-q"], { cwd: root });
+    await mkdir(join(root, ".git", "hooks"), { recursive: true });
+    await writeFile(join(root, ".git", "hooks", "commit-msg"), "#!/bin/sh\nexit 0\n", {
+      mode: 0o755,
+    });
+
+    expect(verdicts(about())).toEqual(["note"]);
+  });
+});
diff --git a/src/configuration.test.ts b/src/configuration.test.ts
--- a/src/configuration.test.ts
+++ b/src/configuration.test.ts
@@ -111,6 +111,10 @@ describe("the configuration", () => {
       [{ language: { refuse: "foo" } }, "ccgh.json: language.refuse must be a list of words"],
       [{ language: [] }, 'ccgh.json: language must be an object such as { "refuse": [] }'],
       [{ commits: { ci: "on" } }, "ccgh.json: commits.ci must be true or false"],
+      [
+        { commits: { convention: "Always" } },
+        'ccgh.json: commits.convention must be true, false or "always"',
+      ],
       [{ commits: true }, 'ccgh.json: commits must be an object such as { "ci": true }'],
       [[], "ccgh.json must hold an object"],
     ];
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./hooks/rules/check-commit-message.test.ts ./src/configuration.test.ts ./src/commands/commits.test.ts ./src/commands/doctor.test.ts
```

Five tests fail: the rule says nothing beside an active hook, `ccgh.json` refuses `"always"` in other words than
the new ones, `ccgh commits` cannot read a `ccgh.json` that holds it, and `ccgh doctor` has no line on the hook, in
two tests. The four others that are new pass already, and hold what must not move.

- [ ] **Write the implementation**

```diff
diff --git a/hooks/rules/check-commit-message.ts b/hooks/rules/check-commit-message.ts
--- a/hooks/rules/check-commit-message.ts
+++ b/hooks/rules/check-commit-message.ts
@@ -31,8 +31,14 @@ export const decide: Decide = ({ input, context }) => {
   const messages = commitMessagesOf(input);
 
   if (messages.length === 0 || isLeftAlone(context)) return null;
-  // The project checks its messages itself, and two rules may contradict each other.
-  if (context.commitMessageHook?.() === "active") return null;
+  // The project checks its messages itself, and two rules may contradict each other, unless it says
+  // that its hook looks at something else.
+  if (
+    context.configuration().commits?.convention !== "always" &&
+    context.commitMessageHook?.() === "active"
+  ) {
+    return null;
+  }
 
   const { commits, readable } = readCommits(commandText(input));
   const changed = readable && commits === 1 ? context.stagedChanges() : null;
diff --git a/src/commands/doctor.ts b/src/commands/doctor.ts
--- a/src/commands/doctor.ts
+++ b/src/commands/doctor.ts
@@ -423,6 +423,26 @@ const commitsFindings = ({
   ];
 };
 
+// The rule stepping aside is otherwise silent, and the hook may look at something else entirely.
+const messageHookFindings = ({
+  settings,
+  messageHook,
+}: {
+  settings: Configuration;
+  messageHook: () => HookState;
+}): Finding[] => {
+  const convention = settings.commits?.convention;
+
+  if (convention === "always" || convention === false || messageHook() !== "active") return [];
+
+  return [
+    {
+      verdict: "note",
+      text: 'a commit-msg git hook is active, so Claude\'s hook leaves the messages to it; if it does not check their format, set "commits": { "convention": "always" } in ccgh.json',
+    },
+  ];
+};
+
 const depthOf = (file: string): number => file.split("/").length;
 
 const toolchainFindings = ({
@@ -528,10 +548,12 @@ export const diagnose = ({
   cwd,
   run,
   gitHook,
+  messageHook,
 }: {
   cwd: string;
   run: Run;
   gitHook?: GitHook;
+  messageHook?: () => HookState;
 }): Finding[] => {
   const root = repositoryRoot({ from: cwd });
   let settings: Configuration;
@@ -601,6 +623,10 @@ export const diagnose = ({
     ...uncheckedFindings(settings),
     ...checkNeedsFindings({ run, root, settings }),
     ...commitsFindings({ root, settings }),
+    ...messageHookFindings({
+      settings,
+      messageHook: messageHook ?? (() => gitHookState({ directory: root, name: "commit-msg" })),
+    }),
     ...projectSettingsFindings({ run, root }),
     ...(unparsed
       ? [unparsed]
diff --git a/src/configuration-file.ts b/src/configuration-file.ts
--- a/src/configuration-file.ts
+++ b/src/configuration-file.ts
@@ -5,6 +5,9 @@ export const configurationFile = "ccgh.json";
 
 const text = z.string({ error: "must be a string" }).optional();
 const flag = z.boolean({ error: "must be true or false" }).optional();
+const convention = z
+  .union([z.boolean(), z.literal("always")], { error: 'must be true, false or "always"' })
+  .optional();
 const list = (what: string) =>
   z.array(z.string({ error: "must be a string" }), { error: `must be a list of ${what}` });
 
@@ -27,10 +30,7 @@ const schema = z.looseObject(
       )
       .optional(),
     commits: z
-      .looseObject(
-        { convention: flag, ci: flag },
-        { error: 'must be an object such as { "ci": true }' },
-      )
+      .looseObject({ convention, ci: flag }, { error: 'must be an object such as { "ci": true }' })
       .optional(),
   },
   { error: "must hold an object" },
```

The README says when to choose each value:

```diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -272,10 +272,13 @@ the command, so it also refuses one it cannot read there: a variable, a pipe, or
 an editor. It says nothing in a repository without a content directory.
 
 A project that checks its messages with a `commit-msg` git hook keeps its own convention: ccgh steps
-aside when that hook is active. When the convention is only written down, set
-`"commits": { "convention": false }`, which turns ccgh's off.
+aside when that hook is active, whatever it looks at. `commits.convention` in `ccgh.json` says otherwise:
 
-That hook sees Claude's commits only. For CI to refuse everyone's, set `"commits": { "ci": true }`, run
+- `"always"` judges beside that hook. Set it when the hook looks at something else, personal data for
+  instance: without it, nothing asks for the format. `ccgh doctor` shows a `note` while ccgh steps aside.
+- `false` turns ccgh's convention off, for a project whose own is only written down.
+
+Claude's hook sees Claude's commits only. For CI to refuse everyone's, set `"commits": { "ci": true }`, run
 `ccgh init`, and commit both files: `validate` then runs `ccgh commits`, which judges the commits a pull
 request adds. It judges a commit only when the `ccgh.json` of that commit sets `commits.ci`, so those made
 before never are, and it leaves merges and the commits of GitHub's bots alone. It exits 0 when none is
```

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add hooks src README.md
```

```bash
git commit -F - <<'EOF'
feat(plugin): judge a message beside a project's own git hook

A commit-msg hook that looks at something else, personal data for instance, silenced
the convention for good. A project can now ask for both, and doctor says when to.

Record: 2027-01-01-1201-check-commit-messages/07-judge-beside-a-projects-own-hook
EOF
```
