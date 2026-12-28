---
title: Call the project's setup action before its checks
order: 1
issue: null
github:
  state: null
  pr: null
  merged_at: null
  synced_at: null
---

# Call the project's setup action before its checks

Give a project one place to set up what the commands of `check` need in CI: an action of its own, at
`.github/actions/ccgh-setup`. The `ccgh-validate.yml` that `ccgh init` writes calls it right before those commands,
and skips it when the file is absent. Today the workflow installs what a `package.json` asks for and nothing else, and
an edit of it is overwritten. This task is useful alone: the next one only makes `ccgh doctor` talk about it.

The step says `./` and not `$/`, which GitHub recommends: the runner resolves `$/` before it reads any `if`, and the
file may be absent. The action gets no secret. Nothing under `hooks/` changes, and `ccgh init` never writes the action.

**Files**

- Create: `src/setup-action.ts`
- Modify: `src/commands/init.ts`, `README.md`
- Generate: `.github/workflows/ccgh-validate.yml`
- Test: `src/setup-action.test.ts`, `src/commands/init.test.ts`, `tests/pins.test.ts`

**Interfaces**

- Consumes: nothing from another task.
- Produces, in `src/setup-action.ts`:
  - `setupActionFiles: string[]`, the two paths of the action, `action.yml` first
  - `setupStep: string[]`, the lines of the step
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

  it.each([["--prose-wrap=always"], ["--tab-width=4"]])(
    "recognises it once Prettier has rewritten it with %s",
    (option) => {
      const written = workflow(setupStep);
      const text = formatted({ text: written, options: [option] });

      expect(text).not.toBe(written);
      expect(callsSetupAction({ workflow: text })).toBe(true);
    },
  );

  it.each([
    ["has no such step", workflow([])],
    ["calls the action without its condition", workflow([setupStep[0], setupStep[2]] as string[])],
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
@@ -446,6 +447,45 @@ describe("ccgh init and the repository's checks", () => {
     expect(written).toContain("run: npm run lint");
   });
 
+  it("lets the project set up its checks, after the installs and right before the commands", async () => {
+    const written = await validate({ files: { "package.json": "{}", "bun.lock": "" } });
+    const { steps } = (
+      load(written) as { jobs: { validate: { steps: Record<string, unknown>[] } } }
+    ).jobs.validate;
+
+    expect(steps.slice(-3)).toEqual([
+      { run: "bun install --frozen-lockfile", env: { HUSKY: "0" } },
+      {
+        name: "Set up what the checks need",
+        if: "hashFiles('.github/actions/ccgh-setup/action.yml', '.github/actions/ccgh-setup/action.yaml') != ''",
+        uses: "./.github/actions/ccgh-setup",
+      },
+      { run: "npm run lint" },
+    ]);
+    expect(callsSetupAction({ workflow: written })).toBe(true);
+  });
+
+  it("lets a project without package.json set up its checks too", async () => {
+    expect(callsSetupAction({ workflow: await validate({ files: {} }) })).toBe(true);
+  });
+
+  it("calls nothing of the project's when there is nothing to check", async () => {
+    for (const settings of ["{}", '{ "check": [] }']) {
+      await writeFile(join(root, "ccgh.json"), settings, "utf8");
+      await run({ diagnose: quiet, argv: [], cwd: root });
+
+      const written = await readFile(join(root, workflows, "ccgh-validate.yml"), "utf8");
+
+      expect(written, settings).not.toContain("ccgh-setup");
+    }
+  });
+
+  it("never creates the action itself", async () => {
+    await validate({ files: {} });
+
+    expect(existsSync(join(root, ".github", "actions"))).toBe(false);
+  });
+
   // Prettier, EditorConfig and most linters refuse a file without a final newline, so the
   // repository adopting ccgh would fail its own checks on a file it did not write.
   it("ends every workflow with exactly one newline, checks or not", async () => {
````

One test is widened, on purpose: `tests/pins.test.ts` asks every `uses:` for a pinned commit, but for `./`. An action
of the same repository has none, and is let through by its exact name.

````diff
diff --git a/tests/pins.test.ts b/tests/pins.test.ts
--- a/tests/pins.test.ts
+++ b/tests/pins.test.ts
@@ -25,6 +25,8 @@ const sources = async (): Promise<string[]> => [
 
 const notPinned = ({ file, reference }: { file: string; reference: string }): boolean =>
   reference === "./" ||
+  // The action a repository may have of its own, which follows the commit being checked.
+  reference === "./.github/actions/ccgh-setup" ||
   reference === "__ACTION__" ||
   (file === ".github/workflows/ccgh-action.yml" && reference === "Hova25/ccgh-bridge@main");
 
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

const directory = ".github/actions/ccgh-setup";

export const setupActionFiles = [`${directory}/action.yml`, `${directory}/action.yaml`];

// `./`, though GitHub recommends `$/` for an action of the same repository: the file may be absent,
// and the runner resolves `$/` while it prepares the job, before it reads any `if`.
export const setupStep = [
  "      - name: Set up what the checks need",
  `        if: hashFiles(${setupActionFiles.map((file) => `'${file}'`).join(", ")}) != ''`,
  `        uses: ./${directory}`,
];

const stepsOf = ({ workflow }: { workflow: string }): unknown => {
  try {
    const read = load(workflow) as { jobs?: { validate?: { steps?: unknown } } } | undefined;

    return read?.jobs?.validate?.steps;
  } catch {
    return undefined;
  }
};

// Compared once read, not as text: the repository's formatter may have folded the condition.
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
+import { setupStep } from "../setup-action";
 import { isEmptyRepository } from "../starting-branch";
 import { adoptionContent, checkProposal } from "./adoption";
 import { diagnose as examine, report } from "./doctor";
@@ -176,8 +177,8 @@ const installSteps = ({ repository }: { repository: string }): string[][] => {
 };
 
 // A repository's own checks are its own: the commands come from `check` in ccgh.json, and the
-// toolchain they need is inferred from what the repository looks like. This is the one part of
-// the generated workflow that cannot be the same everywhere.
+// toolchain they need is inferred from what the repository looks like, or set up by an action of
+// its own. This is the one part of the generated workflow that cannot be the same everywhere.
 const checkSteps = ({
   commands,
   repository,
@@ -189,6 +190,7 @@ const checkSteps = ({
 
   const steps = [
     ...installSteps({ repository }),
+    setupStep,
     ...commands.map((command) => [`      - run: ${command}`]),
   ];
 
````

Generate this repository's own workflow again, from the working tree's copy of ccgh:

```bash
bun bin/ccgh init --from ./ --no-doctor
```

Only `ccgh-validate.yml` changes, by this:

````diff
diff --git a/.github/workflows/ccgh-validate.yml b/.github/workflows/ccgh-validate.yml
--- a/.github/workflows/ccgh-validate.yml
+++ b/.github/workflows/ccgh-validate.yml
@@ -36,4 +36,8 @@ jobs:
         env:
           HUSKY: "0"
 
+      - name: Set up what the checks need
+        if: hashFiles('.github/actions/ccgh-setup/action.yml', '.github/actions/ccgh-setup/action.yaml') != ''
+        uses: ./.github/actions/ccgh-setup
+
       - run: bun run verify
````

Then the README:

````diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -226,6 +226,65 @@ does not count. A formatter used but not installed is reported, never skipped in
 Nothing ccgh writes in CI is formatted: there, it writes YAML that needs no quotes and changes
 only the front matter lines it owns.
 
+### Setting up what the checks need
+
+In CI, `ccgh init` installs what a `package.json` asks for, with bun, pnpm, Yarn or npm. Anything
+else the commands of `check` need is yours to set up, in a composite action of your repository:
+`.github/actions/ccgh-setup/action.yml`, or `action.yaml`. When it is there, `validate` calls it right
+before those commands; `ccgh init` never writes it. An action made of a `Dockerfile` alone is not
+seen. A repository that adopted ccgh before this step existed runs `ccgh init` again to get it.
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
git add src/setup-action.ts src/setup-action.test.ts src/commands/init.ts src/commands/init.test.ts tests/pins.test.ts README.md .github/workflows/ccgh-validate.yml
```

```bash
git commit -m "Call the project's setup action before its checks"
```
