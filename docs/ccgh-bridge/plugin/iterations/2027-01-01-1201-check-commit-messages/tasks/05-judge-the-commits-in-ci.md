---
title: Judge the commits in CI
order: 5
issue: 426
github:
  state: closed
  pr: 433
  merged_at: 2027-01-01T21:09:47Z
  synced_at: 2027-01-01T22:11:27.975Z
---

# Judge the commits in CI

Claude's hook sees Claude's commits only. Add `ccgh commits`, which judges the commits a pull request adds,
whoever made them, and let `ccgh init` run it in `ccgh-validate.yml` when the project sets `commits.ci`. A commit
is judged by the `ccgh.json` it holds itself, so that none made before the setting ever is. It is off by default:
repairing a commit already pushed means rewriting it.

**Files**

- Create: `src/commands/commits.ts`, `src/commits-step.ts`, `src/validate-steps.ts`
- Modify: `bin/ccgh`, `src/commands/init.ts`, `src/commands/doctor.ts`, `src/setup-action.ts`, `src/project.ts`,
  `README.md`
- Test: `src/commands/commits.test.ts`, `src/commands/init.test.ts`, `src/commands/doctor.test.ts`

**Interfaces**

- Consumes:
  - `faultsOf({ message, content, changed, exists }): string[]` and `commitFormat: string` from
    `src/commit-message.ts`, which task 1 wrote
  - `commits?: { convention?: boolean; ci?: boolean }` in `Configuration`, which task 3 added to
    `src/configuration-file.ts`
- Produces:
  - `ccgh commits [<base>]`, which exits 0 when no commit is refused, 1 when one is, and 2 when it cannot read
    them
  - `commitsStep({ action }: { action: string }): string` and
    `judgesCommits({ workflow }: { workflow: string }): boolean` in `src/commits-step.ts`
  - `validateSteps({ workflow }: { workflow: string }): unknown` in `src/validate-steps.ts`, moved out of
    `src/setup-action.ts`
  - `defaultContent`, `"docs/ccgh-bridge"`, exported by `src/project.ts`

- [ ] **Write the failing test**

`src/commands/commits.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "../../tests/processes";
import { run } from "./commits";

const dated = "2026-01-01-0900-probe";
const record = `docs/ccgh-bridge/app/fixes/${dated}.md`;
const good = `fix(app): judge a command\n\nIt was wrong.\n\nRecord: ${dated}`;
const on = '{ "commits": { "ci": true } }';

let root = "";
let clone = "";

const git = ({ cwd = clone, args }: { cwd?: string; args: string[] }): string => {
  const { exitCode, stdout, stderr } = spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
    { cwd },
  );

  expect(exitCode, stderr.toString()).toBe(0);

  return stdout.toString().trim();
};

const commit = async ({
  message,
  files = {},
  author = "t <t@example.invalid>",
}: {
  message: string;
  files?: Record<string, string>;
  author?: string;
}): Promise<string> => {
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(clone, file)), { recursive: true });
    await writeFile(join(clone, file), text, "utf8");
  }

  git({ args: ["add", "-A"] });
  git({ args: ["commit", "-q", "--allow-empty", `--author=${author}`, "-m", message] });

  return git({ args: ["rev-parse", "--short=7", "HEAD"] });
};

// What the command says and answers, on the branch of a pull request into `main`.
const judged = async ({
  argv = ["main"],
  from = ".",
  environment = {},
}: {
  argv?: string[];
  from?: string;
  environment?: Record<string, string>;
} = {}): Promise<{ code: number; said: string }> => {
  const spies = [process.stdout, process.stderr].map((stream) =>
    spyOn(stream, "write").mockImplementation(() => true),
  );

  try {
    const code = await run({ argv, cwd: join(clone, from), environment });

    return { code, said: spies.flatMap((spy) => spy.mock.calls.map(([text]) => text)).join("") };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-commits-"));
  clone = join(root, "clone");

  git({ cwd: root, args: ["init", "-q", "--bare", "-b", "main", "origin.git"] });
  git({ cwd: root, args: ["clone", "-q", "origin.git", "clone"] });
  git({ args: ["switch", "-q", "-C", "main"] });
  await commit({ message: "first", files: { "a.txt": "a\n" } });
  git({ args: ["push", "-q", "origin", "main"] });
  git({ args: ["switch", "-q", "-c", "work"] });
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe("ccgh commits", () => {
  it("accepts the commits that follow the format", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    await commit({
      message: "docs(app): decide\n\nIt had to be.",
      files: { "docs/ccgh-bridge/app/decisions/001-x.md": "x\n" },
    });

    expect(await judged()).toEqual({ code: 0, said: "commits: 2 judged, 0 left alone\n" });
  });

  it("judges the same from a directory below the root", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    await commit({ message: "Update things", files: { "src/a.ts": "x\n" } });

    expect((await judged({ from: "src" })).said).toBe((await judged()).said);
    expect((await judged({ from: "src" })).code).toBe(1);
  });

  it("names each commit it refuses, with its faults and the format", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });

    const one = await commit({ message: "Update things" });
    const other = await commit({ message: `fix(app): a\n\nwhy\n\nRecord: ${dated}-not` });
    const { code, said } = await judged();

    expect(code).toBe(1);
    expect(said).toContain(`${one} "Update things"\n- The title is not`);
    expect(said).toContain(`${other} "fix(app): a"\n- \`Record: ${dated}-not\` names no fix`);
    expect(said).toContain("Record: <fix>, <iteration> or <iteration>/<task>");
    expect(said.match(/^[0-9a-f]{7} "/gm)).toHaveLength(2);
  });

  // Nothing made before a project turns CI on is ever judged, nor what comes once it is off again.
  it("judges a commit by the settings it holds itself", async () => {
    await commit({ message: "before any setting" });
    await commit({ message: "before the key", files: { "ccgh.json": "{}" } });
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    await commit({
      message: "convention off",
      files: { "ccgh.json": '{ "commits": { "ci": true, "convention": false } }' },
    });
    await commit({ message: "ci off", files: { "ccgh.json": '{ "commits": { "ci": false } }' } });

    expect(await judged()).toEqual({ code: 0, said: "commits: 1 judged, 4 left alone\n" });
  });

  it("looks for records in the tree of the commit, under the content directory it names", async () => {
    await commit({
      message: good,
      files: {
        "ccgh.json": '{ "content": "./notes/", "commits": { "ci": true } }',
        [`notes/app/fixes/${dated}.md`]: "x\n",
      },
    });
    await rm(join(clone, "notes"), { recursive: true });
    await commit({
      message: "chore(app): remove the notes\n\nwhy\n\nRecord: x",
      files: { "ccgh.json": "{}" },
    });

    expect((await judged()).code).toBe(0);
  });

  it("leaves merges and the commits of GitHub's bots alone", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });
    await commit({ message: "[bot] Mirror 1 fix record(s)" });
    await commit({
      message: "Bump a from 1 to 2",
      author: "dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>",
    });
    git({ args: ["switch", "-q", "-c", "side", "HEAD~1"] });
    await commit({ message: good });
    git({ args: ["switch", "-q", "work"] });
    git({ args: ["merge", "-q", "--no-ff", "-m", "Merge side", "side"] });

    expect(await judged()).toEqual({ code: 0, said: "commits: 2 judged, 2 left alone\n" });
  });

  it("says which commit it could not judge, whose ccgh.json cannot be read", async () => {
    const id = await commit({ message: "broken", files: { "ccgh.json": "{ not json" } });
    const { code, said } = await judged();

    expect(code).toBe(0);
    expect(said).toContain(`not judged: ${id} "broken": `);
  });

  it("takes the base from the pull request event, and refuses to guess one", async () => {
    await commit({ message: good, files: { "ccgh.json": on, [record]: "x\n" } });

    expect((await judged({ argv: [], environment: { GITHUB_BASE_REF: "main" } })).code).toBe(0);
    expect((await judged({ argv: [] })).code).toBe(2);
  });

  it("says in one line that it cannot read the commits", async () => {
    const { code, said } = await judged({ argv: ["no-such-branch"] });

    expect(code).toBe(2);
    expect(said).toContain("cannot read the commits made since no-such-branch on origin: ");
    expect(said).not.toContain("    at ");
  });
});
```

What `ccgh init` writes and what `ccgh doctor` reports:

```diff
diff --git a/src/commands/doctor.test.ts b/src/commands/doctor.test.ts
--- a/src/commands/doctor.test.ts
+++ b/src/commands/doctor.test.ts
@@ -846,3 +846,39 @@ describe("ccgh doctor on what the checks need", () => {
     expect(verdicts(about({ git: new Error("not a repository") }))).toEqual(["?"]);
   });
 });
+
+describe("ccgh doctor on the commits", () => {
+  const validate = (command: string) =>
+    writeFile(
+      join(root, ".github", "workflows", "ccgh-validate.yml"),
+      `on:\n  pull_request:\n    branches: [main]\njobs:\n  validate:\n    steps:\n      - with:\n          command: ${command}\n`,
+      "utf8",
+    );
+  const about = () =>
+    diagnose({ cwd: root, gitHook: active, run: world() }).filter(({ text }) =>
+      text.includes("commits.ci"),
+    );
+
+  it("asks for ccgh init when ccgh.json and the workflow disagree", async () => {
+    await configure({ repository: "o/r", check: [], commits: { ci: true } });
+    expect(verdicts(about())).toEqual(["fix"]);
+    expect(about()[0]?.text).toContain("does not judge the commits; run ccgh init");
+
+    await configure({ repository: "o/r", check: [] });
+    await validate("commits");
+    expect(verdicts(about())).toEqual(["fix"]);
+    expect(about()[0]?.text).toContain("run ccgh init to drop the step");
+  });
+
+  it("says nothing when they agree, or when there is no workflow yet", async () => {
+    await validate("require-a-home");
+    expect(about()).toEqual([]);
+
+    await configure({ repository: "o/r", check: [], commits: { ci: true } });
+    await validate("commits");
+    expect(about()).toEqual([]);
+
+    await rm(join(root, ".github", "workflows", "ccgh-validate.yml"));
+    expect(about()).toEqual([]);
+  });
+});
diff --git a/src/commands/init.test.ts b/src/commands/init.test.ts
--- a/src/commands/init.test.ts
+++ b/src/commands/init.test.ts
@@ -8,6 +8,7 @@ import { load } from "js-yaml";
 import { linkPackage, verdict } from "../../tests/host";
 import { spawnSync } from "../../tests/processes";
 import { faultsOf } from "../commit-message";
+import { judgesCommits } from "../commits-step";
 import { type Run, shellRun } from "../default-branch";
 import { callsSetupAction } from "../setup-action";
 import { run } from "./init";
@@ -691,6 +692,45 @@ describe("ccgh init and the repository's checks", () => {
     });
   });
 
+  describe("and the commits", () => {
+    const written = async (settings: string) => {
+      await writeFile(join(root, "ccgh.json"), settings, "utf8");
+      expect(await run({ diagnose: quiet, argv: [], cwd: root })).toBe(0);
+
+      return readFile(join(root, workflows, "ccgh-validate.yml"), "utf8");
+    };
+
+    it("judges them in a step before the checks, once ccgh.json asks for it", async () => {
+      const workflow = await written('{ "check": ["npm run lint"], "commits": { "ci": true } }');
+      const { steps } = (
+        load(workflow) as { jobs: { validate: { steps: Record<string, unknown>[] } } }
+      ).jobs.validate;
+
+      expect(steps.slice(-3).map(({ name, run: command }) => name ?? command)).toEqual([
+        "Every change belongs to an iteration or a fix",
+        "Every commit follows the convention",
+        "npm run lint",
+      ]);
+      expect(steps.at(-2)).toEqual({
+        name: "Every commit follows the convention",
+        if: "github.event_name == 'pull_request'",
+        uses: "Hova25/ccgh-bridge@v1",
+        with: { command: "commits" },
+      });
+      expect(judgesCommits({ workflow })).toBe(true);
+    });
+
+    it("leaves them alone otherwise, and drops the step once the key is off", async () => {
+      expect(judgesCommits({ workflow: await written('{ "commits": { "ci": true } }') })).toBe(
+        true,
+      );
+
+      for (const settings of ["{}", '{ "commits": { "ci": false } }', '{ "commits": {} }']) {
+        expect(judgesCommits({ workflow: await written(settings) }), settings).toBe(false);
+      }
+    });
+  });
+
   // Prettier, EditorConfig and most linters refuse a file without a final newline, so the
   // repository adopting ccgh would fail its own checks on a file it did not write.
   it("ends every workflow with exactly one newline, checks or not", async () => {
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./src/commands/commits.test.ts ./src/commands/init.test.ts ./src/commands/doctor.test.ts ./src/setup-action.test.ts
```

The first two files fail on the modules that do not exist yet, and the first new test of `doctor` on a finding
that is not reported. `src/setup-action.test.ts` passes and has to keep passing unchanged, since the reading of
the workflow moves out of `src/setup-action.ts`.

- [ ] **Write the implementation**

`src/commands/commits.ts`:

```ts
import { execFileSync } from "node:child_process";
import { commitFormat, faultsOf } from "../commit-message";
import { type Configuration, configurationFile, parseConfiguration } from "../configuration-file";
import { messageOf } from "../errors";
import { defaultContent, repositoryRoot } from "../project";

type Commit = { id: string; author: string; message: string };
type Judged =
  | { kind: "judged"; faults: string[] }
  | { kind: "left" }
  | { kind: "unread"; why: string };

const robotAuthor = /\[bot\]@users\.noreply\.github\.com$/;

const gitIn =
  (cwd: string) =>
  (...args: string[]): string =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "pipe"],
    });

type Git = ReturnType<typeof gitIn>;

const listed = (output: string): string[] => output.split("\0").filter(Boolean);

// Merges are left out, and so is a commit without a parent: the first of a repository.
const commitsSince = ({ git, base }: { git: Git; base: string }): Commit[] => {
  git("fetch", "--quiet", "--no-tags", "origin", `refs/heads/${base}`);

  const range = ["--reverse", "--min-parents=1", "--max-parents=1", "FETCH_HEAD..HEAD"];

  return listed(git("log", "-z", "--format=%H%n%ae%n%B", ...range)).map((record) => {
    const [id = "", author = "", ...message] = record.split("\n");

    return { id, author, message: message.join("\n") };
  });
};

const filesOf = ({ git, id }: { git: Git; id: string }): Set<string> => {
  const files = listed(git("ls-tree", "-r", "-z", "--name-only", id));

  // git lists files only, and a domain is a directory.
  return new Set(
    files.flatMap((file) => [
      file,
      ...[...file.matchAll(/\//g)].map(({ index }) => file.slice(0, index)),
    ]),
  );
};

// A commit is judged by what its own tree holds, so that one made before the setting never is.
const judge = ({ git, commit }: { git: Git; commit: Commit }): Judged => {
  const { id, author, message } = commit;
  const files = filesOf({ git, id });
  let settings: Configuration;

  if (!files.has(configurationFile)) return { kind: "left" };

  try {
    settings = parseConfiguration(git("show", `${id}:${configurationFile}`));
  } catch (error) {
    return { kind: "unread", why: messageOf(error) };
  }

  if (settings.commits?.ci !== true || settings.commits.convention === false) {
    return { kind: "left" };
  }
  if (message.startsWith("[bot] ") || robotAuthor.test(author)) return { kind: "left" };

  return {
    kind: "judged",
    faults: faultsOf({
      message,
      content: settings.content?.replace(/^\.\/|\/+$/g, "") ?? defaultContent,
      changed: listed(git("diff-tree", "-r", "-z", "--no-commit-id", "--name-only", id)),
      exists: (file) => files.has(file),
    }),
  };
};

const nameOf = ({ id, message }: Commit): string =>
  `${id.slice(0, 7)} ${JSON.stringify(message.split("\n")[0] ?? "")}`;

export const run = async ({
  argv,
  cwd,
  environment = process.env,
}: {
  argv: string[];
  cwd: string;
  environment?: Record<string, string | undefined>;
}): Promise<number> => {
  const base = argv[0] ?? environment.GITHUB_BASE_REF ?? "";

  if (!base) {
    process.stderr.write(
      "commits needs the branch the pull request targets: pass it, or run it on a pull_request event, where GITHUB_BASE_REF names it\n",
    );

    return 2;
  }

  let judged: Array<{ commit: Commit; result: Judged }>;

  try {
    // From the root, since git lists a tree from the directory it runs in.
    const git = gitIn(repositoryRoot({ from: cwd }));

    judged = commitsSince({ git, base }).map((commit) => ({
      commit,
      result: judge({ git, commit }),
    }));
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr?.trim() || messageOf(error);

    process.stderr.write(`cannot read the commits made since ${base} on origin: ${detail}\n`);

    return 2;
  }

  const refused = judged.flatMap(({ commit, result }) =>
    result.kind === "judged" && result.faults.length > 0
      ? [[nameOf(commit), ...result.faults.map((fault) => `- ${fault}`), ""].join("\n")]
      : [],
  );

  for (const { commit, result } of judged) {
    if (result.kind === "unread") {
      process.stderr.write(`not judged: ${nameOf(commit)}: ${result.why}\n`);
    }
  }

  if (refused.length > 0) {
    process.stderr.write(
      [
        "These commits do not follow the format:",
        "",
        ...refused,
        "The format, where the last line names a record of the content directory:",
        "",
        commitFormat,
        "",
        "Rewrite them on your own branch, then push it again with --force-with-lease.",
        "",
      ].join("\n"),
    );

    return 1;
  }

  const count = judged.filter(({ result }) => result.kind === "judged").length;

  process.stdout.write(`commits: ${count} judged, ${judged.length - count} left alone\n`);

  return 0;
};
```

`src/validate-steps.ts`, which two readers now share:

```ts
import { load } from "js-yaml";

// The steps of the `validate` job, read rather than matched as text: the repository's formatter may
// have moved them. Undefined when the workflow cannot be read.
export const validateSteps = ({ workflow }: { workflow: string }): unknown => {
  try {
    const read = load(workflow) as { jobs?: { validate?: { steps?: unknown } } } | undefined;

    return read?.jobs?.validate?.steps;
  } catch {
    return undefined;
  }
};
```

`src/commits-step.ts`:

```ts
import { validateSteps } from "./validate-steps";

// It comes after the template's last step, hence the blank line before it.
export const commitsStep = ({ action }: { action: string }): string =>
  [
    "",
    "      - name: Every commit follows the convention",
    "        if: github.event_name == 'pull_request'",
    `        uses: ${action}`,
    "        with:",
    "          command: commits",
    "",
  ].join("\n");

export const judgesCommits = ({ workflow }: { workflow: string }): boolean => {
  const steps = validateSteps({ workflow });

  return (
    Array.isArray(steps) &&
    steps.some((step: { with?: { command?: unknown } } | null) => step?.with?.command === "commits")
  );
};
```

The command, the step and the finding are then wired:

```diff
diff --git a/bin/ccgh b/bin/ccgh
--- a/bin/ccgh
+++ b/bin/ccgh
@@ -2,6 +2,7 @@
 import { run as base } from "../src/commands/base";
 import { run as bridge } from "../src/commands/bridge";
 import { run as checks } from "../src/commands/checks";
+import { run as commits } from "../src/commands/commits";
 import { run as docs } from "../src/commands/docs";
 import { run as doctor } from "../src/commands/doctor";
 import { run as init } from "../src/commands/init";
@@ -21,6 +22,7 @@ const commands: Record<string, (input: { argv: string[]; cwd: string }) => Promi
   doctor,
   checks,
   "require-a-home": requireAHome,
+  commits,
 };
 
 const usage = [
@@ -32,6 +34,7 @@ const usage = [
   "  ccgh scaffold task <domain>/<iteration> <slug> [--checks]",
   "  ccgh promote <domain>/<iteration> --to <status> [--dry-run]",
   "  ccgh require-a-home [<base> [<changed...>]]",
+  "  ccgh commits [<base>]",
   "  ccgh docs [--port <n>] [--build]",
   "  ccgh bridge <push|sync|fixes|complete|reconcile|relink> [--dry-run]",
   "  ccgh init [--from <owner/repo@ref>] [--no-doctor]",
diff --git a/src/commands/doctor.ts b/src/commands/doctor.ts
--- a/src/commands/doctor.ts
+++ b/src/commands/doctor.ts
@@ -3,6 +3,7 @@ import { join } from "node:path";
 import { isRepository, shortenedCommit } from "../action-reference";
 import { claudeCodeFinding } from "../claude-code";
 import { projectSettings, projectSettingsFile, whyTracked } from "../claude-settings";
+import { judgesCommits } from "../commits-step";
 import { baseBranch, type Configuration, configuration, isBranchName } from "../configuration";
 import { type Run, shellRun } from "../default-branch";
 import { messageOf } from "../errors";
@@ -388,10 +389,38 @@ const projectSettingsFindings = ({ run, root }: { run: Run; root: string }): Fin
 };
 
 // Null when there is no workflow, for which workflowFinding already asks for ccgh init.
-const workflowCallsSetup = ({ root }: { root: string }): boolean | null => {
+const validateWorkflow = ({ root }: { root: string }): string | null => {
   const file = join(root, ".github", "workflows", "ccgh-validate.yml");
 
-  return existsSync(file) ? callsSetupAction({ workflow: readFileSync(file, "utf8") }) : null;
+  return existsSync(file) ? readFileSync(file, "utf8") : null;
+};
+
+const workflowCallsSetup = ({ root }: { root: string }): boolean | null => {
+  const workflow = validateWorkflow({ root });
+
+  return workflow === null ? null : callsSetupAction({ workflow });
+};
+
+const commitsFindings = ({
+  root,
+  settings,
+}: {
+  root: string;
+  settings: Configuration;
+}): Finding[] => {
+  const workflow = validateWorkflow({ root });
+  const wanted = settings.commits?.ci === true;
+
+  if (workflow === null || judgesCommits({ workflow }) === wanted) return [];
+
+  return [
+    {
+      verdict: "fix",
+      text: wanted
+        ? "ccgh.json sets commits.ci and ccgh-validate.yml does not judge the commits; run ccgh init"
+        : "ccgh-validate.yml judges the commits and ccgh.json does not set commits.ci, so none is judged; run ccgh init to drop the step",
+    },
+  ];
 };
 
 const depthOf = (file: string): number => file.split("/").length;
@@ -571,6 +600,7 @@ export const diagnose = ({
     claudeCodeFinding({ run, cwd: root }),
     ...uncheckedFindings(settings),
     ...checkNeedsFindings({ run, root, settings }),
+    ...commitsFindings({ root, settings }),
     ...projectSettingsFindings({ run, root }),
     ...(unparsed
       ? [unparsed]
diff --git a/src/commands/init.ts b/src/commands/init.ts
--- a/src/commands/init.ts
+++ b/src/commands/init.ts
@@ -4,6 +4,7 @@ import { mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises
 import { dirname, join, relative, resolve, sep } from "node:path";
 import { fileURLToPath } from "node:url";
 import { shortenedCommit } from "../action-reference";
+import { commitsStep } from "../commits-step";
 import { baseBranch, configuration } from "../configuration";
 import { detectBase, type Run, shellRun } from "../default-branch";
 import { messageOf } from "../errors";
@@ -317,7 +318,11 @@ const install = async ({
       .replaceAll("__ACTION__", action)
       .replaceAll("__BASE__", base);
 
-    if (name === "ccgh-validate.yml") body += checks;
+    if (name === "ccgh-validate.yml") {
+      if (settings.commits?.ci) body += commitsStep({ action });
+
+      body += checks;
+    }
 
     const formatted = format({ file: destination, text: `${marker}\n${body}` });
 
diff --git a/src/project.ts b/src/project.ts
--- a/src/project.ts
+++ b/src/project.ts
@@ -5,7 +5,7 @@ import { configurationFile, parseConfiguration } from "./configuration-file";
 // A consuming repository usually documents itself in `docs/` already, and every file it
 // keeps there would otherwise be read as content and reported as unrecognised. The harness
 // takes a directory of its own inside it.
-const convention = join("docs", "ccgh-bridge");
+export const defaultContent = "docs/ccgh-bridge";
 
 export const repositoryRoot = ({ from }: { from: string }): string => {
   const start = resolve(from);
@@ -26,11 +26,11 @@ export const contentRoot = ({ from }: { from: string }): string => {
   const root = repositoryRoot({ from });
   const file = join(root, configurationFile);
 
-  if (!existsSync(file)) return join(root, convention);
+  if (!existsSync(file)) return join(root, defaultContent);
 
   const { content } = parseConfiguration(readFileSync(file, "utf8"));
 
-  if (content === undefined) return join(root, convention);
+  if (content === undefined) return join(root, defaultContent);
 
   return isAbsolute(content) ? content : join(root, content);
 };
diff --git a/src/setup-action.ts b/src/setup-action.ts
--- a/src/setup-action.ts
+++ b/src/setup-action.ts
@@ -1,6 +1,7 @@
 import { isDeepStrictEqual } from "node:util";
 import { load } from "js-yaml";
 import type { Run } from "./default-branch";
+import { validateSteps } from "./validate-steps";
 
 export const setupAction = ".github/actions/ccgh-setup";
 
@@ -26,20 +27,10 @@ export const trackedSetupAction = ({
     .split("\0")
     .find(Boolean);
 
-const stepsOf = ({ workflow }: { workflow: string }): unknown => {
-  try {
-    const read = load(workflow) as { jobs?: { validate?: { steps?: unknown } } } | undefined;
-
-    return read?.jobs?.validate?.steps;
-  } catch {
-    return undefined;
-  }
-};
-
 // Compared once read, not as text: the repository's formatter may have moved it.
 export const callsSetupAction = ({ workflow }: { workflow: string }): boolean => {
   const [written] = load(setupStep.join("\n")) as unknown[];
-  const steps = stepsOf({ workflow });
+  const steps = validateSteps({ workflow });
 
   return Array.isArray(steps) && steps.some((step) => isDeepStrictEqual(step, written));
 };
```

The README documents the key next to the one task 3 documented:

````diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -187,7 +187,7 @@ ccgh scaffold task <domain>/<iteration> configure-the-checks --checks
   "action": "Hova25/ccgh-bridge@v1",
   "base": "main",
   "format": true,
-  "commits": { "convention": true }
+  "commits": { "convention": true, "ci": false }
 }
 ```
 
@@ -275,6 +275,14 @@ A project that checks its messages with a `commit-msg` git hook keeps its own co
 aside when that hook is active. When the convention is only written down, set
 `"commits": { "convention": false }`, which turns ccgh's off.
 
+That hook sees Claude's commits only. For CI to refuse everyone's, set `"commits": { "ci": true }`, run
+`ccgh init`, and commit both files: `validate` then runs `ccgh commits`, which judges the commits a pull
+request adds. It judges a commit only when the `ccgh.json` of that commit sets `commits.ci`, so those made
+before never are, and it leaves merges and the commits of GitHub's bots alone. It exits 0 when none is
+refused, 1 when one is, and 2 when it cannot read them. `ccgh doctor` reports as `fix` a setting the
+workflow does not follow. Repairing a commit already pushed means rewriting it, which is why this is off
+by default.
+
 ### Setting up what the checks need
 
 In CI, `ccgh init` installs what a `package.json` asks for, with bun, pnpm, Yarn or npm. Anything
````

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add bin src README.md
```

```bash
git commit -F - <<'EOF'
feat(plugin): let CI judge the commits of a pull request

Claude's hook sees Claude's commits only. A project that wants the format from
everyone sets `commits.ci`, and nothing made before it is judged.

Record: 2027-01-01-1201-check-commit-messages/05-judge-the-commits-in-ci
EOF
```
