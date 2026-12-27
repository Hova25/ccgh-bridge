---
title: Say when checks are not chosen
order: 2
issue: 328
github:
  state: closed
  pr: 336
  merged_at: 2026-12-27T00:17:25Z
  synced_at: 2026-12-27T21:37:24.280Z
---

# Say when checks are not chosen

Make `ccgh validate` and `ccgh doctor` say that nobody has chosen the checks of a project. Without a
`check` key in `ccgh.json`, no command of the project runs before a commit or on a pull request, and
both commands report that everything is fine. A missing key means that nobody has chosen; `[]` means
none, on purpose, and is left in silence. It warns and never fails `ccgh validate`, so no repository
already adopted turns red; `ccgh doctor --strict`, which fails on any `warn`, does fail there.

**Files**

- Create: `src/unchosen-checks.ts`
- Modify: `src/commands/validate.ts`, `src/commands/doctor.ts`
- Test: `src/unchosen-checks.test.ts`, `src/commands/validate.test.ts`, `src/commands/doctor.test.ts`

**Interfaces**

- Consumes: `Configuration`, `configuration` (`src/configuration.ts`).
- Produces:
  - `uncheckedNotice({ settings }: { settings: Configuration }): string | null`
  - `ccgh validate` takes an optional `environment`, `process.env` by default
  - in `ccgh doctor`, a `warn` placed after the finding on Claude Code's version

- [ ] **Write the failing test**

`src/unchosen-checks.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { uncheckedNotice } from "./unchosen-checks";

describe("uncheckedNotice", () => {
  it("says what to write when nobody has chosen the checks", () => {
    const notice = uncheckedNotice({ settings: {} });

    expect(notice).toContain("check is missing from ccgh.json");
    expect(notice).toContain('"check": [] for none, on purpose');
  });

  it("says nothing once they are chosen, none included", () => {
    expect(uncheckedNotice({ settings: { check: [] } })).toBeNull();
    expect(uncheckedNotice({ settings: { check: ["bun run lint"] } })).toBeNull();
  });
});
```

In `src/commands/validate.test.ts`:

```diff
diff --git a/src/commands/validate.test.ts b/src/commands/validate.test.ts
--- a/src/commands/validate.test.ts
+++ b/src/commands/validate.test.ts
@@ -1,4 +1,4 @@
-import { afterEach, beforeEach, describe, expect, it } from "bun:test";
+import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
 import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
 import { tmpdir } from "node:os";
 import { join } from "node:path";
@@ -72,4 +72,46 @@ describe("ccgh validate", () => {
     // A repository that named its content directory and got it wrong is a typo, not a start.
     expect(await run({ argv: [], cwd: root })).toBe(1);
   });
+
+  const printed = async ({
+    settings,
+    environment = {},
+  }: {
+    settings: string;
+    environment?: Record<string, string>;
+  }) => {
+    const lines: string[] = [];
+    const written = spyOn(process.stdout, "write").mockImplementation((chunk) => {
+      lines.push(String(chunk));
+      return true;
+    });
+
+    await writeFile(join(root, "ccgh.json"), settings, "utf8");
+
+    try {
+      return { code: await run({ argv: [], cwd: root, environment }), text: lines.join("") };
+    } finally {
+      written.mockRestore();
+    }
+  };
+
+  it("warns, without failing, while nobody has chosen the checks", async () => {
+    const { code, text } = await printed({ settings: '{ "base": "main" }' });
+
+    expect(code).toBe(0);
+    expect(text).toContain("content is valid\n");
+    expect(text).toContain("warn  check is missing from ccgh.json");
+  });
+
+  it("annotates the run on GitHub, where nobody opens the log of a green one", async () => {
+    const { text } = await printed({ settings: "{}", environment: { GITHUB_ACTIONS: "true" } });
+
+    expect(text).toContain("\n::warning title=ccgh::check is missing from ccgh.json");
+  });
+
+  it("says nothing of checks that are chosen, none included", async () => {
+    for (const settings of ['{ "check": [] }', '{ "check": ["bun run lint"] }']) {
+      expect((await printed({ settings })).text).toBe("content is valid\n");
+    }
+  });
 });
```

In `src/commands/doctor.test.ts`, the three fixtures of a healthy repository choose their checks, since
these tests compare whole reports; no expectation changes:

```diff
diff --git a/src/commands/doctor.test.ts b/src/commands/doctor.test.ts
--- a/src/commands/doctor.test.ts
+++ b/src/commands/doctor.test.ts
@@ -18,7 +18,7 @@ beforeEach(async () => {
   root = await mkdtemp(join(tmpdir(), "ccgh-doctor-"));
   await mkdir(join(root, ".git"));
   await mkdir(join(root, ".github", "workflows"), { recursive: true });
-  await configure({ repository: "o/r", action: "Hova25/ccgh-bridge@v1" });
+  await configure({ repository: "o/r", action: "Hova25/ccgh-bridge@v1", check: [] });
   await writeFile(
     join(root, ".github", "workflows", "ccgh-validate.yml"),
     "on:\n  pull_request:\n    branches: [main]\n",
@@ -230,7 +230,7 @@ describe("ccgh doctor", () => {
   });
 
   it("asks GitHub which repository it is when ccgh.json does not say", async () => {
-    await configure({});
+    await configure({ check: [] });
 
     const findings = diagnose({
       cwd: root,
@@ -242,7 +242,7 @@ describe("ccgh doctor", () => {
   });
 
   it("says which key to add when GitHub cannot tell which repository this is", async () => {
-    await configure({});
+    await configure({ check: [] });
 
     const findings = diagnose({ cwd: root, gitHook: active, run: world() });
 
@@ -458,6 +458,22 @@ describe("ccgh doctor", () => {
     expect(diagnose({ cwd: root, gitHook: active, run: enough })[6]?.verdict).toBe("ok");
   });
 
+  it("warns while nobody has chosen the checks, and says nothing once they are", async () => {
+    const about = (findings: Finding[]) =>
+      findings.filter(({ text }) => text.startsWith("check is missing"));
+    const settings = { repository: "o/r", action: "Hova25/ccgh-bridge@v1" };
+
+    await configure(settings);
+    expect(verdicts(about(diagnose({ cwd: root, gitHook: active, run: world() })))).toEqual([
+      "warn",
+    ]);
+
+    for (const check of [[], ["bun run lint"]]) {
+      await configure({ ...settings, check });
+      expect(about(diagnose({ cwd: root, gitHook: active, run: world() }))).toEqual([]);
+    }
+  });
+
   // A warning is not a breakage: only a fix fails the command, unless --strict asks for more.
   it("still reports everything else when claude cannot be asked", () => {
     const run = world({ "claude --version": new Error("not found") });
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 src/unchosen-checks.test.ts src/commands/validate.test.ts src/commands/doctor.test.ts
```

Expected: `./unchosen-checks` is not found, and neither command mentions the missing key.

- [ ] **Write the implementation**

`src/unchosen-checks.ts`:

```ts
import type { Configuration } from "./configuration";

// A missing key and an empty list run nothing alike, and mean the opposite: nobody has chosen, or
// somebody chose none.
export const uncheckedNotice = ({ settings }: { settings: Configuration }): string | null =>
  settings.check === undefined
    ? 'check is missing from ccgh.json, so nothing of this project is checked before a commit or on a pull request; write its commands there, or "check": [] for none, on purpose'
    : null;
```

```diff
diff --git a/src/commands/validate.ts b/src/commands/validate.ts
--- a/src/commands/validate.ts
+++ b/src/commands/validate.ts
@@ -3,8 +3,16 @@ import { configuration } from "../configuration";
 import { loadContent } from "../model/load";
 import { validate } from "../model/validate";
 import { contentRoot } from "../project";
-
-export const run = async ({ cwd }: { argv: string[]; cwd: string }): Promise<number> => {
+import { uncheckedNotice } from "../unchosen-checks";
+
+export const run = async ({
+  cwd,
+  environment = process.env,
+}: {
+  argv: string[];
+  cwd: string;
+  environment?: Record<string, string | undefined>;
+}): Promise<number> => {
   const root = contentRoot({ from: cwd });
 
   if (!existsSync(root)) {
@@ -32,5 +40,14 @@ export const run = async ({ cwd }: { argv: string[]; cwd: string }): Promise<num
     failures.length === 0 ? "content is valid\n" : `${failures.length} problem(s) found\n`,
   );
 
+  const notice = uncheckedNotice({ settings: configuration({ from: cwd }) });
+
+  // In a green run nobody opens the log; GitHub shows an annotation on the run itself.
+  if (notice) {
+    const prefix = environment.GITHUB_ACTIONS === "true" ? "::warning title=ccgh::" : "warn  ";
+
+    process.stdout.write(`${prefix}${notice}\n`);
+  }
+
   return failures.length === 0 ? 0 : 1;
 };
diff --git a/src/commands/doctor.ts b/src/commands/doctor.ts
--- a/src/commands/doctor.ts
+++ b/src/commands/doctor.ts
@@ -8,6 +8,7 @@ import { formattingOf, spawnPipe } from "../format";
 import { gitHookState, type HookState } from "../git-hooks";
 import { repositoryRoot } from "../project";
 import { refusalIn } from "../refused-program";
+import { uncheckedNotice } from "../unchosen-checks";
 
 export type Finding = { verdict: "ok" | "fix" | "warn" | "?" | "note"; text: string };
 
@@ -341,6 +342,12 @@ const requiredCheckFinding = ({
   };
 };
 
+const uncheckedFindings = (settings: Configuration): Finding[] => {
+  const notice = uncheckedNotice({ settings });
+
+  return notice ? [{ verdict: "warn", text: notice }] : [];
+};
+
 const approvalNote: Finding = {
   verdict: "note",
   text: "the bridge writes with GITHUB_TOKEN, so its commits start no run of their own; on a branch whose pull request is open, that pull request's runs for them wait for approval, which anyone with write access gives from the Actions tab",
@@ -435,6 +442,7 @@ export const diagnose = ({
           ? requiredCheckFinding({ run, cwd: root, repository, base })
           : unknown({ subject: "required check", why })),
     claudeCodeFinding({ run, cwd: root }),
+    ...uncheckedFindings(settings),
     approvalNote,
   ];
 };
```

- [ ] **Run the tests to verify they pass**

```bash
bun test --timeout 30000 src/unchosen-checks.test.ts src/commands/validate.test.ts src/commands/doctor.test.ts
```

Then, before pushing:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/unchosen-checks.ts src/unchosen-checks.test.ts src/commands
```

```bash
git commit -m "Say when nobody has chosen the checks"
```
