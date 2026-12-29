---
title: Call the project's setup action before its checks
order: 1
issue: 375
github:
  state: closed
  pr: 379
  merged_at: 2026-12-29T00:01:22Z
  synced_at: 2026-12-29T01:30:04.226Z
---

# Call the project's setup action before its checks

Give a project one place to set up what the commands of `check` need in CI: an action of its own, at
`.github/actions/ccgh-setup`. When git tracks it, the `ccgh-validate.yml` that `ccgh init` writes calls it right
before those commands. When it does not, there is no step at all, and a file that is there and not tracked is named, with
the command to run. When git does not answer, `ccgh init` stops before it writes anything and says why, or the step of a
project that has an action would go without a word. Today the workflow installs what a `package.json` asks for and
nothing else, and an edit of it is overwritten. This task is useful alone: the next one only makes `ccgh doctor` talk
about it.

The step says `./` and not `$/`, which GitHub recommends and which GitHub Enterprise Server does not have. The action
gets no secret. `ccgh init` never writes it. Nothing under `hooks/` changes, and neither does this repository's own
workflow, since it has no such action. The YAML is read with `js-yaml`, already a dependency.

**Files**

- Create: `src/setup-action.ts`
- Modify: `src/commands/init.ts`, `README.md`
- Test: `src/setup-action.test.ts`, `src/commands/init.test.ts`

**Interfaces**

- Consumes: nothing from another task.
- Produces, in `src/setup-action.ts`:
  - `setupAction: string`, the directory of the action
  - `setupActionFiles: string[]`, the two paths of its file, `action.yml` first
  - `setupStep: string[]`, the lines of the step
  - `trackedSetupAction({ repository, run }: { repository: string; run: Run }): string | undefined`, the file git tracks;
    it throws when git does not answer
  - `callsSetupAction({ workflow }: { workflow: string }): boolean`, whether a workflow's text has that step

- [ ] **Write the failing test**

`src/setup-action.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { callsSetupAction, setupStep } from "./setup-action";

const workflow = (steps: string[]) =>
  `${["jobs:", "  validate:", "    steps:", "      - run: bun install", ...steps].join("\n")}\n`;

const prettier = join(import.meta.dir, "..", "node_modules", "prettier", "bin", "prettier.cjs");

const formatted = ({ text, options }: { text: string; options: string[] }) =>
  execFileSync(process.execPath, [prettier, "--parser=yaml", ...options], {
    input: text,
    encoding: "utf8",
  });

describe("callsSetupAction", () => {
  it("recognises the step ccgh init writes", () => {
    expect(callsSetupAction({ workflow: workflow(setupStep) })).toBe(true);
  });

  it("recognises it once Prettier has moved it", () => {
    const written = workflow(setupStep);
    const text = formatted({ text: written, options: ["--tab-width=4"] });

    expect(text).not.toContain(setupStep.join("\n"));
    expect(callsSetupAction({ workflow: text })).toBe(true);
  });

  it.each([
    ["has no such step", workflow([])],
    ["calls the action on a condition of its own", workflow([...setupStep, "        if: false"])],
    ["only names it in a comment", workflow(setupStep.map((line) => `#${line}`))],
    ["is empty", ""],
    ["cannot be read", "jobs: [\n"],
  ])("does not when the workflow %s", (_, text) => {
    expect(callsSetupAction({ workflow: text })).toBe(false);
  });
});
```

````diff
diff --git a/src/commands/init.test.ts b/src/commands/init.test.ts
--- a/src/commands/init.test.ts
+++ b/src/commands/init.test.ts
@@ -8,6 +8,7 @@ import { load } from "js-yaml";
 import { linkPackage, verdict } from "../../tests/host";
 import { spawnSync } from "../../tests/processes";
 import { type Run, shellRun } from "../default-branch";
+import { callsSetupAction } from "../setup-action";
 import { run } from "./init";
 
 // No test asks GitHub anything: the doctor init runs is replaced by one that reports nothing, and
@@ -331,6 +332,19 @@ describe("ccgh init and CLAUDE.md", () => {
 });
 
 describe("ccgh init and the repository's checks", () => {
+  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
+
+  // init asks git about the action as soon as there is a check. On a repository without a commit, it
+  // would start a project.
+  beforeEach(async () => {
+    await rm(join(root, ".git"), { recursive: true });
+    git("init", "-q", "-b", "main");
+    git(
+      ...["-c", "user.name=t", "-c", "user.email=t@example.invalid"],
+      ...["commit", "-q", "--allow-empty", "-m", "x"],
+    );
+  });
+
   const validate = async ({ files }: { files: Record<string, string> }) => {
     await writeFile(join(root, "ccgh.json"), '{ "check": ["npm run lint"] }\n', "utf8");
 
@@ -446,6 +460,140 @@ describe("ccgh init and the repository's checks", () => {
     expect(written).toContain("run: npm run lint");
   });
 
+  describe("and the action that sets them up", () => {
+    const action = ".github/actions/ccgh-setup/action.yml";
+
+    const write = async (file: string) => {
+      await mkdir(dirname(join(root, file)), { recursive: true });
+      await writeFile(join(root, file), "", "utf8");
+    };
+
+    it.each([action, action.replace(".yml", ".yaml")])(
+      "calls %s once git tracks it, after the installs and right before the commands",
+      async (file) => {
+        await write(file);
+        git("add", file);
+
+        const written = await validate({ files: { "package.json": "{}", "bun.lock": "" } });
+        const { steps } = (
+          load(written) as { jobs: { validate: { steps: Record<string, unknown>[] } } }
+        ).jobs.validate;
+
+        expect(steps.slice(-3)).toEqual([
+          { run: "bun install --frozen-lockfile", env: { HUSKY: "0" } },
+          { name: "Set up what the checks need", uses: "./.github/actions/ccgh-setup" },
+          { run: "npm run lint" },
+        ]);
+        expect(callsSetupAction({ workflow: written })).toBe(true);
+      },
+    );
+
+    it("calls it in a repository without package.json too", async () => {
+      await write(action);
+      git("add", action);
+
+      expect(callsSetupAction({ workflow: await validate({ files: {} }) })).toBe(true);
+    });
+
+    it("writes no step, and creates nothing, when there is no action", async () => {
+      expect(await validate({ files: {} })).not.toContain("ccgh-setup");
+      expect(existsSync(join(root, ".github", "actions"))).toBe(false);
+    });
+
+    // CI never sees it, and the step would fail there.
+    it("writes no step for an action git does not track, and says what to run", async () => {
+      const said = spyOn(process.stderr, "write").mockImplementation(() => true);
+
+      await write(action);
+
+      try {
+        expect(await validate({ files: {} })).not.toContain("ccgh-setup");
+        expect(said.mock.calls.join("")).toContain(`run git add ${action}, then ccgh init again`);
+      } finally {
+        said.mockRestore();
+      }
+    });
+
+    it("drops the step once the action is gone", async () => {
+      await write(action);
+      git("add", action);
+      expect(await validate({ files: {} })).toContain("ccgh-setup");
+
+      git("rm", "-q", "-f", action);
+      expect(await validate({ files: {} })).not.toContain("ccgh-setup");
+    });
+
+    // Removed from git, still on the disk, and still called: init drops the step and says why.
+    it("drops the step, and says what to run, for an action git no longer tracks", async () => {
+      await write(action);
+      git("add", action);
+      expect(await validate({ files: {} })).toContain("ccgh-setup");
+
+      git("rm", "-q", "--cached", action);
+
+      const said = spyOn(process.stderr, "write").mockImplementation(() => true);
+
+      try {
+        expect(await validate({ files: {} })).not.toContain("ccgh-setup");
+        expect(said.mock.calls.join("")).toContain(`run git add ${action}, then ccgh init again`);
+      } finally {
+        said.mockRestore();
+      }
+
+      git("add", action);
+      expect(await validate({ files: {} })).toContain("ccgh-setup");
+    });
+
+    // Taking the action for absent would drop the step without a word.
+    it("writes nothing, and says why, when git does not answer", async () => {
+      await write(action);
+      git("add", action);
+      await validate({ files: {} });
+
+      const files = ["ccgh.json", "CLAUDE.md", join(workflows, "ccgh-validate.yml")];
+      const settings = '{ "check": ["npm run other"], "action": "o/other@v1" }\n';
+
+      await writeFile(join(root, "ccgh.json"), settings, "utf8");
+      await rm(join(root, workflows, "ccgh-push.yml"));
+
+      const read = () => Promise.all(files.map((file) => readFile(join(root, file), "utf8")));
+      const before = await read();
+
+      expect(before[2]).toContain("ccgh-setup");
+      await rm(join(root, ".git"), { recursive: true });
+      await mkdir(join(root, ".git"));
+
+      const said = spyOn(process.stderr, "write").mockImplementation(() => true);
+
+      try {
+        expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(1);
+        expect(said.mock.calls.join("")).toContain(
+          "refusing to write anything: cannot tell whether git tracks .github/actions/ccgh-setup",
+        );
+        expect(said.mock.calls.join("")).toContain("not a git repository");
+      } finally {
+        said.mockRestore();
+      }
+
+      expect(await read()).toEqual(before);
+      expect(existsSync(join(root, workflows, "ccgh-push.yml"))).toBe(false);
+    });
+
+    it("writes no step when there is nothing to check", async () => {
+      await write(action);
+      git("add", action);
+
+      for (const settings of ["{}", '{ "check": [] }']) {
+        await writeFile(join(root, "ccgh.json"), settings, "utf8");
+        await run({ diagnose: quiet, argv: [], cwd: root });
+
+        const written = await readFile(join(root, workflows, "ccgh-validate.yml"), "utf8");
+
+        expect(written, settings).not.toContain("ccgh-setup");
+      }
+    });
+  });
+
   // Prettier, EditorConfig and most linters refuse a file without a final newline, so the
   // repository adopting ccgh would fail its own checks on a file it did not write.
   it("ends every workflow with exactly one newline, checks or not", async () => {
````

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 src/setup-action.test.ts src/commands/init.test.ts
```

Expected: FAIL. `src/setup-action.ts` does not exist.

- [ ] **Write the implementation**

`src/setup-action.ts`:

```ts
import { isDeepStrictEqual } from "node:util";
import { load } from "js-yaml";
import type { Run } from "./default-branch";

export const setupAction = ".github/actions/ccgh-setup";

export const setupActionFiles = [`${setupAction}/action.yml`, `${setupAction}/action.yaml`];

// `./`, though GitHub recommends `$/` for an action of the same repository: GitHub Enterprise Server
// does not know `$/`. The job has already checked the repository out, which `./` asks for.
export const setupStep = [
  "      - name: Set up what the checks need",
  `        uses: ./${setupAction}`,
];

// Asked of git and not of the disk: CI sees only what is committed. It throws when git does not
// answer, which is not the same as answering that there is no action.
export const trackedSetupAction = ({
  repository,
  run,
}: {
  repository: string;
  run: Run;
}): string | undefined =>
  run({ command: "git", args: ["ls-files", "-z", "--", ...setupActionFiles], cwd: repository })
    .split("\0")
    .find(Boolean);

const stepsOf = ({ workflow }: { workflow: string }): unknown => {
  try {
    const read = load(workflow) as { jobs?: { validate?: { steps?: unknown } } } | undefined;

    return read?.jobs?.validate?.steps;
  } catch {
    return undefined;
  }
};

// Compared once read, not as text: the repository's formatter may have moved it.
export const callsSetupAction = ({ workflow }: { workflow: string }): boolean => {
  const [written] = load(setupStep.join("\n")) as unknown[];
  const steps = stepsOf({ workflow });

  return Array.isArray(steps) && steps.some((step) => isDeepStrictEqual(step, written));
};
```

````diff
diff --git a/src/commands/init.ts b/src/commands/init.ts
--- a/src/commands/init.ts
+++ b/src/commands/init.ts
@@ -9,6 +9,7 @@ import { messageOf } from "../errors";
 import { hostFormat, indent, indentationOf, type Shape, warnOnStderr } from "../format";
 import { packageManagerOf } from "../package-manager";
 import { contentDirectory, contentRoot, repositoryRoot } from "../project";
+import { setupAction, setupActionFiles, setupStep, trackedSetupAction } from "../setup-action";
 import { isEmptyRepository } from "../starting-branch";
 import { adoptionContent, checkProposal } from "./adoption";
 import { diagnose as examine, report } from "./doctor";
@@ -175,9 +176,32 @@ const installSteps = ({ repository }: { repository: string }): string[][] => {
   return [];
 };
 
+// Without the action the step would fail, so it is written only for a repository that has one.
+const setupSteps = ({ repository }: { repository: string }): string[][] => {
+  let tracked: string | undefined;
+
+  try {
+    tracked = trackedSetupAction({ repository, run: shellRun });
+  } catch (error) {
+    throw new Error(`cannot tell whether git tracks ${setupAction}: ${messageOf(error)}`);
+  }
+
+  if (tracked) return [setupStep];
+
+  const untracked = setupActionFiles.find((file) => existsSync(join(repository, file)));
+
+  if (untracked) {
+    warnOnStderr(
+      `ccgh-validate.yml does not call ${untracked}, which git does not track; run git add ${untracked}, then ccgh init again`,
+    );
+  }
+
+  return [];
+};
+
 // A repository's own checks are its own: the commands come from `check` in ccgh.json, and the
-// toolchain they need is inferred from what the repository looks like. This is the one part of
-// the generated workflow that cannot be the same everywhere.
+// toolchain they need is inferred from what the repository looks like, or set up by an action of
+// its own. This is the one part of the generated workflow that cannot be the same everywhere.
 const checkSteps = ({
   commands,
   repository,
@@ -189,6 +213,7 @@ const checkSteps = ({
 
   const steps = [
     ...installSteps({ repository }),
+    ...setupSteps({ repository }),
     ...commands.map((command) => [`      - run: ${command}`]),
   ];
 
@@ -227,6 +252,17 @@ const install = async ({
     return 1;
   }
 
+  let checks: string;
+
+  // Before anything is written: a step dropped because git did not answer would go unnoticed.
+  try {
+    checks = checkSteps({ commands: settings.check ?? [], repository });
+  } catch (error) {
+    process.stderr.write(`refusing to write anything: ${messageOf(error)}\n`);
+
+    return 1;
+  }
+
   const asked = argv.includes("--from") ? argv[argv.indexOf("--from") + 1] : undefined;
   const action = asked ?? settings.action ?? defaultAction;
   const directory = join(repository, ".github", "workflows");
@@ -269,12 +305,7 @@ const install = async ({
       .replaceAll("__ACTION__", action)
       .replaceAll("__BASE__", base);
 
-    if (name === "ccgh-validate.yml") {
-      body += checkSteps({
-        commands: settings.check ?? [],
-        repository,
-      });
-    }
+    if (name === "ccgh-validate.yml") body += checks;
 
     const formatted = format({ file: destination, text: `${marker}\n${body}` });
 
````

Then the README:

````diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -226,6 +226,66 @@ does not count. A formatter used but not installed is reported, never skipped in
 Nothing ccgh writes in CI is formatted: there, it writes YAML that needs no quotes and changes
 only the front matter lines it owns.
 
+### Setting up what the checks need
+
+In CI, `ccgh init` installs what a `package.json` asks for, with bun, pnpm, Yarn or npm. Anything
+else the commands of `check` need is yours to set up, in a composite action of your repository:
+`.github/actions/ccgh-setup/action.yml`, or `action.yaml`. Create the action, `git add` it, then run
+`ccgh init` again: `validate` now calls it right before those commands. Run it again too when you
+remove the action, or `validate` fails on a step that finds nothing. `ccgh init` never writes the
+action itself, and does not see one made of a `Dockerfile` alone.
+
+```yaml
+name: ccgh-setup
+description: What this project's checks need
+runs:
+  using: composite
+  steps:
+    - run: pipx install uv==<version>
+      shell: bash
+```
+
+The image behind `ubuntu-latest` already holds Python, Rust, Gradle and several JDKs. Relying on one
+of them is accepting that its version changes with the image; this is where a project fixes its own:
+
+- **Python:** the action above, whose `uv` then installs the Python the project asks for.
+- **A JDK:** the step below. The Gradle wrapper, `./gradlew`, already fixes Gradle. Not tried yet in a
+  real run.
+- **Rust:** no action. Commit a `rust-toolchain.toml` at the root, where `check` runs: rustup installs
+  the version it names. Not tried yet in a real run.
+
+```yaml
+    - uses: actions/setup-java@<commit> # vX.Y.Z
+      with:
+        distribution: temurin
+        java-version: "21"
+```
+
+Pin a third-party action to a full commit. This prints the one behind a tag:
+
+```
+gh api repos/actions/setup-java/commits/<tag> --jq .sha
+```
+
+Set on `/`, Dependabot does not read this action. Once the file exists, add its directory to
+`.github/dependabot.yml`, or its pins age unseen:
+
+```yaml
+  - package-ecosystem: github-actions
+    directories:
+      - /
+      - /.github/actions/ccgh-setup
+    schedule:
+      interval: weekly
+```
+
+GitHub's documentation names only `/` for actions; that Dependabot reads another directory was seen in
+its code on 2026-12-28, and not tried.
+
+The action runs on the code of the pull request, with the `contents: read` of the `validate` job, as
+`check` does. Never give it a secret. It serves CI only: on your machine, each worktree needs its own
+environment, such as a `.venv`, before `check` passes there.
+
 ## What checks what
 
 Three layers check a change, each reaching whom it can:
````

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/setup-action.ts src/setup-action.test.ts src/commands/init.ts src/commands/init.test.ts README.md
```

```bash
git commit -m "Call the project's setup action before its checks"
```
