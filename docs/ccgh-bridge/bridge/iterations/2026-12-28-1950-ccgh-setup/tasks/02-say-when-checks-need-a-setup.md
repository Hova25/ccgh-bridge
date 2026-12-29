---
title: Say when checks need a setup
order: 2
issue: 376
github:
  state: closed
  pr: 380
  merged_at: 2026-12-29T00:48:51Z
  synced_at: 2026-12-29T01:30:04.229Z
---

# Say when checks need a setup

Make `ccgh doctor` say two things, only when `check` has a command. A `note`, one for each language, when git tracks
Python, Gradle or Cargo files, in any directory, and the project has no `.github/actions/ccgh-setup`: the image of
`ubuntu-latest` may hold the tool, in a version that changes with the image. A `fix` when the action and
`ccgh-validate.yml` do not go together, which happens to a project that makes or removes the action and forgets to run
`ccgh init` again: either CI never calls it, or `validate` fails.

What is looked for is data, one entry for each language, with the files that already fix its version. Those count at the
root only, where `check` runs. Rust has one, `rust-toolchain.toml`. Nothing under `hooks/` changes.

**Files**

- Create: `src/toolchains.ts`
- Modify: `src/commands/doctor.ts`, `README.md`
- Test: `src/commands/doctor.test.ts`

**Interfaces**

- Consumes, from `src/setup-action.ts` of task 1:
  - `setupAction: string` and `setupActionFiles: string[]`
  - `trackedSetupAction({ repository, run }: { repository: string; run: Run }): string | undefined`
  - `callsSetupAction({ workflow }: { workflow: string }): boolean`
- Produces: `Toolchain` and `toolchains: Toolchain[]` in `src/toolchains.ts`. No other task relies on them.

- [ ] **Write the failing test**

git answers for real in these tests, on a real index, so that what it ignores or does not track is what CI would miss.
One of them runs `ccgh init` and then `ccgh doctor`, so that the two never part.

````diff
diff --git a/src/commands/doctor.test.ts b/src/commands/doctor.test.ts
--- a/src/commands/doctor.test.ts
+++ b/src/commands/doctor.test.ts
@@ -1,13 +1,14 @@
 import { afterEach, beforeEach, describe, expect, it } from "bun:test";
 import { execFileSync } from "node:child_process";
-import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
+import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
 import { tmpdir } from "node:os";
-import { join } from "node:path";
+import { dirname, join } from "node:path";
 import { linkPackage, withRefusedBiome } from "../../tests/host";
 import { minimumClaudeCode } from "../claude-code";
-import type { Run } from "../default-branch";
+import { type Run, shellRun } from "../default-branch";
 import type { HookState } from "../git-hooks";
 import { diagnose, exitCode, type Finding, report } from "./doctor";
+import { run as init } from "./init";
 
 let root = "";
 
@@ -552,3 +553,194 @@ describe("ccgh doctor", () => {
     ).toBe("ok    a\n?     b\n");
   });
 });
+
+describe("ccgh doctor on what the checks need", () => {
+  const action = ".github/actions/ccgh-setup/action.yml";
+  const workflow = ".github/workflows/ccgh-validate.yml";
+
+  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
+
+  const add = async (...files: string[]) => {
+    for (const file of files) {
+      await mkdir(dirname(join(root, file)), { recursive: true });
+      await writeFile(join(root, file), "", "utf8");
+    }
+
+    git("add", "--", ...files);
+  };
+
+  const check = (commands?: string[]) =>
+    configure({ repository: "o/r", action: "Hova25/ccgh-bridge@v1", check: commands });
+
+  // git answers for real, on a real index; everything else answers as a healthy repository.
+  const about = (overrides: Record<string, string | Error> = {}) => {
+    const others = world(overrides);
+    const run: Run = (input) =>
+      input.command === "git" && !("git" in overrides) ? shellRun(input) : others(input);
+
+    return diagnose({ cwd: root, gitHook: active, run }).filter(({ text }) =>
+      /ccgh-setup|what the checks need/.test(text),
+    );
+  };
+
+  beforeEach(async () => {
+    await rm(join(root, ".git"), { recursive: true });
+    git("init", "-q", "-b", "main");
+    await check(["bun run verify"]);
+  });
+
+  it.each([
+    ["pyproject.toml", "Python"],
+    ["tools/requirements-dev.txt", "Python"],
+    ["build.gradle", "a JDK"],
+    ["android/settings.gradle.kts", "a JDK"],
+    ["native/Cargo.toml", "Rust"],
+  ])("notes that %s may need %s", async (file, name) => {
+    await add(file);
+
+    const findings = about();
+
+    expect(verdicts(findings)).toEqual(["note"]);
+    expect(findings[0]?.text).toStartWith(`${file}: `);
+    expect(findings[0]?.text).toContain(`may need ${name}`);
+    expect(findings[0]?.text).toContain("changes with the image");
+    expect(findings[0]?.text).toContain(action);
+  });
+
+  it("says nothing of a file git ignores, of one it does not track, or of another name", async () => {
+    await writeFile(join(root, ".gitignore"), "vendor/\n", "utf8");
+    await mkdir(join(root, "vendor"));
+    await writeFile(join(root, "vendor", "Cargo.toml"), "", "utf8");
+    await writeFile(join(root, "pyproject.toml"), "", "utf8");
+    await add("docs/my-Cargo.toml", "docs/requirements.md");
+
+    expect(about()).toEqual([]);
+  });
+
+  it("says nothing, and asks git nothing, when there is nothing to check", async () => {
+    await add("Cargo.toml", action);
+
+    for (const commands of [[], undefined]) {
+      await check(commands);
+      expect(about({ git: new Error("asked") })).toEqual([]);
+    }
+  });
+
+  it("gives one note a language, naming the file closest to the root and counting the others", async () => {
+    await add(
+      "z/Cargo.toml",
+      "b/Cargo.toml",
+      "a/deep/Cargo.toml",
+      "x/pyproject.toml",
+      "x/requirements.txt",
+    );
+
+    const findings = about();
+
+    expect(verdicts(findings)).toEqual(["note", "note"]);
+    expect(findings[0]?.text).toStartWith("x/pyproject.toml and 1 more: ");
+    expect(findings[1]?.text).toStartWith("b/Cargo.toml and 2 more: ");
+  });
+
+  it.each(["rust-toolchain.toml", "rust-toolchain"])(
+    "says nothing of Rust when %s is at the root",
+    async (file) => {
+      await add("native/Cargo.toml", file);
+
+      expect(about()).toEqual([]);
+    },
+  );
+
+  // `check` runs from the root, and rustup looks for the file from there upwards.
+  it.each(["native/rust-toolchain.toml", "other/rust-toolchain.toml"])(
+    "still notes Rust when only %s is there",
+    async (file) => {
+      await add("native/Cargo.toml", file);
+
+      expect(verdicts(about())).toEqual(["note"]);
+      expect(about()[0]?.text).toContain("rust-toolchain.toml at the root");
+    },
+  );
+
+  it("does not take the file that fixes Rust for one that fixes Python", async () => {
+    await add("pyproject.toml", "rust-toolchain.toml");
+
+    expect(verdicts(about())).toEqual(["note"]);
+    expect(about()[0]?.text).not.toContain("rust-toolchain");
+  });
+
+  it.each([action, action.replace(".yml", ".yaml")])(
+    "asks for ccgh init when %s is there and the workflow does not call it",
+    async (file) => {
+      await add("Cargo.toml", file);
+
+      expect(about()).toEqual([
+        {
+          verdict: "fix",
+          text: `${file} is there and ccgh-validate.yml does not call it; run ccgh init`,
+        },
+      ]);
+    },
+  );
+
+  // What init writes and what doctor looks for would otherwise part without anyone noticing.
+  describe("once ccgh init has written the step", () => {
+    beforeEach(async () => {
+      // On a repository without a commit, or without content, init would start or adopt a project.
+      await add("Cargo.toml", action, "docs/ccgh-bridge/bridge/index.md");
+      git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "x");
+      // init refuses the one written above, which does not carry its first line.
+      await rm(join(root, workflow));
+      await init({ argv: [], cwd: root, diagnose: () => "" });
+    });
+
+    it("recognises it", async () => {
+      expect(await readFile(join(root, workflow), "utf8")).toContain("ccgh-setup");
+      expect(about()).toEqual([]);
+    });
+
+    // git still lists a file deleted from the disk alone, so init keeps the step. The commit that
+    // records the deletion is the one that breaks validate, and doctor says so once it is staged.
+    it("catches an action deleted without telling git before ccgh init", async () => {
+      await rm(join(root, action));
+      await init({ argv: [], cwd: root, diagnose: () => "" });
+      expect(await readFile(join(root, workflow), "utf8")).toContain("ccgh-setup");
+
+      git("add", "-A");
+      expect(verdicts(about())).toEqual(["fix"]);
+      expect(about()[0]?.text).toContain("so validate fails");
+
+      await init({ argv: [], cwd: root, diagnose: () => "" });
+      expect(verdicts(about())).toEqual(["note"]);
+    });
+
+    it("says that validate fails when git no longer tracks the action", () => {
+      git("rm", "-q", "--cached", action);
+
+      expect(about()).toEqual([
+        {
+          verdict: "fix",
+          text: "ccgh-validate.yml calls .github/actions/ccgh-setup, which git does not track, so validate fails; git add the action, or run ccgh init to drop the step",
+        },
+      ]);
+    });
+  });
+
+  it("counts as absent an action git does not track and no workflow calls", async () => {
+    await add("Cargo.toml", action);
+    git("rm", "-q", "--cached", action);
+
+    expect(verdicts(about())).toEqual(["note"]);
+  });
+
+  it("leaves a workflow that is not written yet to the line about workflows", async () => {
+    await add(action);
+    await rm(join(root, workflow));
+
+    expect(about()).toEqual([]);
+  });
+
+  it("cannot tell when git does not answer", () => {
+    expect(verdicts(about({ git: new Error("not a repository") }))).toEqual(["?"]);
+  });
+});
````

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 src/commands/doctor.test.ts
```

Expected: FAIL. `ccgh doctor` says nothing yet of what the checks need.

- [ ] **Write the implementation**

`src/toolchains.ts`:

```ts
// What a check may need beyond what `ccgh init` installs, one entry per language. `files` are names,
// looked for in every directory git tracks. `fixedBy` are files that already fix the version, at the
// root only: `check` runs there, and rustup looks for them from the current directory upwards.
//
// Adding a language, or a file that fixes one, is changing this table; what reads it does not change.
export type Toolchain = { name: string; files: string[]; fixedBy: string[] };

export const toolchains: Toolchain[] = [
  { name: "Python", files: ["pyproject.toml", "requirements*.txt"], fixedBy: [] },
  {
    name: "a JDK",
    files: ["build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"],
    fixedBy: [],
  },
  // Read on 2026-12-28 in the rustup book: overrides, and RUSTUP_AUTO_INSTALL.
  { name: "Rust", files: ["Cargo.toml"], fixedBy: ["rust-toolchain.toml", "rust-toolchain"] },
];
```

````diff
diff --git a/src/commands/doctor.ts b/src/commands/doctor.ts
--- a/src/commands/doctor.ts
+++ b/src/commands/doctor.ts
@@ -9,6 +9,13 @@ import { formattingOf, spawnPipe } from "../format";
 import { gitHookState, type HookState } from "../git-hooks";
 import { repositoryRoot } from "../project";
 import { refusalIn } from "../refused-program";
+import {
+  callsSetupAction,
+  setupAction,
+  setupActionFiles,
+  trackedSetupAction,
+} from "../setup-action";
+import { type Toolchain, toolchains } from "../toolchains";
 import { uncheckedNotice } from "../unchosen-checks";
 
 export type Finding = { verdict: "ok" | "fix" | "warn" | "?" | "note"; text: string };
@@ -407,6 +414,90 @@ const projectSettingsFindings = ({ run, root }: { run: Run; root: string }): Fin
   ];
 };
 
+// Null when there is no workflow, for which workflowFinding already asks for ccgh init.
+const workflowCallsSetup = ({ root }: { root: string }): boolean | null => {
+  const file = join(root, ".github", "workflows", "ccgh-validate.yml");
+
+  return existsSync(file) ? callsSetupAction({ workflow: readFileSync(file, "utf8") }) : null;
+};
+
+const depthOf = (file: string): number => file.split("/").length;
+
+const toolchainFindings = ({
+  toolchain,
+  tracked,
+}: {
+  toolchain: Toolchain;
+  tracked: (paths: string[]) => string[];
+}): Finding[] => {
+  const { name, files, fixedBy } = toolchain;
+  // git lists them in alphabetical order, which the sort keeps between files as deep as each other.
+  const [first, ...others] = tracked(files.map((file) => `:(glob)**/${file}`)).sort(
+    (one, other) => depthOf(one) - depthOf(other),
+  );
+
+  if (!first || (fixedBy.length > 0 && tracked(fixedBy).length > 0)) return [];
+
+  const found = others.length > 0 ? `${first} and ${others.length} more` : first;
+  const remedies = [
+    `in ${setupActionFiles[0]}`,
+    ...fixedBy.slice(0, 1).map((file) => `with a ${file} at the root of the repository`),
+  ].join(", or ");
+
+  return [
+    {
+      verdict: "note",
+      text: `${found}: the checks may need ${name}, which the image of ubuntu-latest may already hold, in a version that changes with the image; fix yours ${remedies}`,
+    },
+  ];
+};
+
+const checkNeedsFindings = ({
+  run,
+  root,
+  settings,
+}: {
+  run: Run;
+  root: string;
+  settings: Configuration;
+}): Finding[] => {
+  if (!settings.check?.length) return [];
+
+  const tracked = (paths: string[]) =>
+    run({ command: "git", args: ["ls-files", "-z", "--", ...paths], cwd: root })
+      .split("\0")
+      .filter(Boolean);
+
+  try {
+    const action = trackedSetupAction({ repository: root, run });
+    const called = workflowCallsSetup({ root });
+
+    if (action && called === false) {
+      return [
+        {
+          verdict: "fix",
+          text: `${action} is there and ccgh-validate.yml does not call it; run ccgh init`,
+        },
+      ];
+    }
+
+    if (action) return [];
+
+    if (called) {
+      return [
+        {
+          verdict: "fix",
+          text: `ccgh-validate.yml calls ${setupAction}, which git does not track, so validate fails; git add the action, or run ccgh init to drop the step`,
+        },
+      ];
+    }
+
+    return toolchains.flatMap((toolchain) => toolchainFindings({ toolchain, tracked }));
+  } catch {
+    return [{ verdict: "?", text: "what the checks need: cannot tell which files git tracks" }];
+  }
+};
+
 const approvalNote: Finding = {
   verdict: "note",
   text: "the bridge writes with GITHUB_TOKEN, so its commits start no run of their own; on a branch whose pull request is open, that pull request's runs for them wait for approval, which anyone with write access gives from the Actions tab",
@@ -502,6 +593,7 @@ export const diagnose = ({
           : unknown({ subject: "required check", why })),
     claudeCodeFinding({ run, cwd: root }),
     ...uncheckedFindings(settings),
+    ...checkNeedsFindings({ run, root, settings }),
     ...projectSettingsFindings({ run, root }),
     ...(repository ? mergedBranchFindings({ run, cwd: root, repository }) : []),
     approvalNote,
````

Then the README:

````diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -104,6 +104,12 @@ branches of merged pull requests.
 `ccgh init` prints the same report when it finishes, without changing its own exit code;
 `--no-doctor` skips it.
 
+When `check` has a command, it also looks at what the checks may need in CI. A Python, Gradle or Cargo
+file that git tracks, in any directory, without the action of
+[Setting up what the checks need](#setting-up-what-the-checks-need), is a `note`, one for each language;
+a `rust-toolchain.toml` at the root is enough for Rust. An action that `ccgh-validate.yml` does not call
+is a `fix`, and so is a call to an action that git does not track: run `ccgh init` again.
+
 The ruleset it asks for requires `validate` from GitHub Actions on the default branch, without
 requiring the branch to be up to date. It has a cost: while the bridge commits with
 `GITHUB_TOKEN`, `validate` stays pending on a pull request whose last commit is the bridge's
````

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/toolchains.ts src/commands/doctor.ts src/commands/doctor.test.ts README.md
```

```bash
git commit -m "Say when checks need a setup"
```
