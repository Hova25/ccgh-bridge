---
title: Prepare the first commit
order: 6
issue: 332
github:
  state: closed
  pr: 340
  merged_at: 2026-12-27T17:04:02Z
  synced_at: 2026-12-27T21:37:24.280Z
---

# Prepare the first commit

Make `ccgh init` start a project in a repository that has no commit. It writes its files, stages those and
nothing else, says what enters the commit and what does not, and gives every step left with its command. It
commits nothing, pushes nothing and touches no GitHub account. A repository that has a commit is adopted as
before, and its tests are not touched. One test goes, "refuses a repository with no commit", because it
checks the very behaviour this changes; the specification says why.

**Files**

- Create: `src/snapshot.ts`, `src/commands/start.ts`, `src/commands/start-report.ts`,
  `src/templates/start/gitignore`
- Modify: `src/commands/init.ts`
- Test: `src/commands/start.test.ts`, `src/commands/init.test.ts`

**Interfaces**

- Consumes:
  - `isEmptyRepository({ repository, run })`, `startingBranch({ repository, run }): Start`
    (`src/starting-branch.ts`) and `visible(name)` (`src/visible.ts`), from task 1
  - `uncheckedNotice({ settings }): string | null` (`src/unchosen-checks.ts`), from task 2
  - `ccghDomain(): Scaffold` (`src/commands/adoption.ts`) and `ccgh scaffold task … --checks`, from task 3
  - `projectSettings({ repository })`, `projectSettingsFile`, `whyTracked`, `type ProjectSettings`
    (`src/claude-settings.ts`), from task 4
  - `rulesetFile`, `rulesetText` (`src/ruleset.ts`), from task 5
- Produces:
  - `snapshot({ files })`, whose result has `text(file)` and `restore()`
  - `start({ repository, run, install, workflows }): Promise<number>`
  - `startReport(prepared: Prepared): string`

- [ ] **Write the failing test**

`src/commands/start.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fake } from "../../hooks/fake-context";
import { decide as protectMainBranch } from "../../hooks/rules/protect-main-branch";
import { shell as hookShell } from "../../hooks/shell";
import { type Run, shellRun } from "../default-branch";
import { rulesetText } from "../ruleset";
import { run as init } from "./init";
import { run as validate } from "./validate";

let parent = "";
let project = "";

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: project, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const signedOut: Run = (input) => {
  if (input.command === "gh") throw new Error("please run: gh auth login");

  return shellRun(input);
};

const put = async (file: string, text: string) => {
  await mkdir(dirname(join(project, file)), { recursive: true });
  await writeFile(join(project, file), text, "utf8");
};

const read = (file: string) => readFile(join(project, file), "utf8");
const staged = () => git("ls-files", "-z").split("\0").filter(Boolean).sort();

const prepare = async (shell = signedOut) => {
  let out = "";
  let error = "";
  const stdout = spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out += String(chunk);
    return true;
  });
  const stderr = spyOn(process.stderr, "write").mockImplementation((chunk) => {
    error += String(chunk);
    return true;
  });

  try {
    return {
      code: await init({ argv: [], cwd: project, shell }),
      out: () => out,
      error: () => error,
    };
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
  }
};

const own = [
  ".github/workflows/ccgh-fixes.yml",
  ".github/workflows/ccgh-push.yml",
  ".github/workflows/ccgh-reconcile.yml",
  ".github/workflows/ccgh-sync.yml",
  ".github/workflows/ccgh-validate.yml",
  ".gitignore",
  "CLAUDE.md",
  "README.md",
  "ccgh.json",
  "docs/ccgh-bridge/ccgh/index.md",
];

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "ccgh-start-"));
  project = join(parent, "my project");
  await mkdir(project);
  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe("ccgh init in an empty repository", () => {
  it("writes and stages its own files, commits nothing and opens no worktree", async () => {
    const { code } = await prepare();

    expect(code).toBe(0);
    expect(staged()).toEqual([...own].sort());
    expect(git("rev-list", "--all")).toBe("");
    expect(existsSync(join(parent, "worktrees"))).toBe(false);
    expect(await read(".ccgh/github/ruleset.json")).toBe(rulesetText);
    expect(await read("README.md")).toStartWith("# my project\n");
  });

  it("writes content that ccgh validate accepts, with checks nobody has chosen", async () => {
    await prepare();

    const lines: string[] = [];
    const written = spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    try {
      expect(await validate({ argv: [], cwd: project, environment: {} })).toBe(0);
    } finally {
      written.mockRestore();
    }

    expect(lines.join("")).toContain("warn  check is missing");
    expect(JSON.parse(await read("ccgh.json"))).not.toHaveProperty("check");
  });

  it("records the base, without which the hooks would guard main alone", async () => {
    git("branch", "-m", "develop");
    expect((await prepare()).code).toBe(0);
    expect(JSON.parse(await read("ccgh.json")).base).toBe("develop");

    git("commit", "-q", "-m", "Start with ccgh");

    const input = { tool_input: { command: 'git commit -m "second"' } };
    const context = hookShell({ directory: project });
    const without = fake({
      currentBranch: () => "develop",
      hasCommits: () => true,
      configuration: () => ({}),
    });

    expect(protectMainBranch({ input, context })).toContain("while develop is checked out");
    expect(protectMainBranch({ input, context: without })).toBeNull();
  });

  it("ignores the secrets and the settings of one machine, and keeps the example", async () => {
    await prepare();
    await put(".env.local", "A=1");
    await put("api/.env", "A=1");
    await put("api/.env.example", "A=");
    await put(".claude/settings.local.json", "{}");

    const seen = git("ls-files", "--others", "--exclude-standard").trim();

    expect(seen).toBe("api/.env.example");
  });

  it("lists what was there without staging it, and what was staged before", async () => {
    await put("src/index.ts", "export {};\n");
    await put("notes.txt", "mine\n");
    git("add", "notes.txt");

    const { out } = await prepare();

    expect(staged()).toEqual([...own, "notes.txt"].sort());
    expect(out()).toContain("Staged before, so in this commit too:\n  notes.txt\n");
    expect(out()).toMatch(/Here and not staged\.[^\n]*\n {2}src\/\n/);
  });

  it("reports a secret first, and stages none", async () => {
    await put(".env", "TOKEN=abc");
    await put(".gitignore", "node_modules/\n");
    await put(".claude/settings.local.json", "{}");

    const { out } = await prepare();
    const said = out();

    expect(staged()).not.toContain(".env");
    expect(said.indexOf("Look at this first")).toBeLessThan(said.indexOf("Prepared on main"));
    expect(said).toContain("  .env is not ignored by git; add it to .gitignore");
    expect(said).toContain("  .claude/settings.local.json is not ignored by git");
    expect(said).not.toContain("abc");
    // The file is the project's own: the lines it lacks are given, never written.
    expect(await read(".gitignore")).toBe("node_modules/\n");
    expect(said).toContain("Add these lines to it:\n  .ccgh/\n  .claude/settings.local.json\n");
  });

  it("says that a secret is staged already, and that one is ignored from now on", async () => {
    await put(".env", "TOKEN=abc");
    await put("api/.env", "TOKEN=abc");
    git("add", ".env");

    const { out } = await prepare();

    expect(out()).toContain("  .env is staged already, and would enter the commit");
    expect(out()).toContain(
      "  api/.env was not ignored by git; the .gitignore written now ignores",
    );
  });

  it("completes CLAUDE.md and ccgh.json, and shows what it adds", async () => {
    await put("CLAUDE.md", "# Mine\n");
    await put("ccgh.json", '{ "title": "Mine" }\n');

    const { out } = await prepare();

    expect(await read("CLAUDE.md")).toStartWith("# Mine\n");
    expect(JSON.parse(await read("ccgh.json")).title).toBe("Mine");
    expect(out()).toContain('    + "base": "main"');
    expect(out()).not.toContain('    + "title"');
    expect(out()).toMatch(/CLAUDE\.md\n {4}\+ the ccgh block, lines 3 to \d+/);
    expect(out()).toContain("\ngit diff --cached -- CLAUDE.md\n");
    expect(git("diff", "--cached", "--", "CLAUDE.md")).toContain("\n+<!-- ccgh:begin");
  });

  it("explains .claude/settings.json without staging it or showing its values", async () => {
    await put(
      ".claude/settings.json",
      '{ "enabledPlugins": { "ccgh@ccgh-bridge": true }, "env": { "TOKEN": "abc" } }',
    );

    const { out } = await prepare();

    expect(staged()).not.toContain(".claude/settings.json");
    expect(out()).toContain("plugins it enables: ccgh@ccgh-bridge");
    expect(out()).toContain("other settings, whose values are not shown: env");
    expect(out()).toContain("\ngit add .claude/settings.json\n");
    expect(out()).toContain("worktree");
    expect(out()).not.toContain("abc");
  });

  it("gives the GitHub steps in order, only the private form, and no wider right", async () => {
    const said = (await prepare()).out();
    const steps = [
      'git commit -m "Start with ccgh"',
      "gh repo create --source=. --private --remote=origin --push",
      "-f default_workflow_permissions=read -F can_approve_pull_request_reviews=true",
      "gh repo edit --delete-branch-on-merge",
      "--input .ccgh/github/ruleset.json",
      "\nccgh doctor\n",
      "\n/ccgh:open-iteration <domain>/skeleton\n",
      "\nccgh scaffold task <domain>/<iteration> configure-the-checks --checks\n",
    ].map((step) => said.indexOf(step));

    expect(steps).not.toContain(-1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(said).toContain("gh auth login");
    expect(said).toContain("GitHub Pro or a public repository");
    expect(said).not.toContain("--public");
    expect(said).not.toContain("=write");
  });

  it("does the same thing again before the commit, and doubles nothing", async () => {
    await prepare();

    const before = await Promise.all(own.map(read));
    const { code, out } = await prepare();

    expect(code).toBe(0);
    expect(await Promise.all(own.map(read))).toEqual(before);
    expect(staged()).toEqual([...own].sort());
    expect(out()).not.toContain("Staged before");
  });

  it("puts everything back when it fails on the way", async () => {
    await put("CLAUDE.md", "# Mine\n");
    await put(".gitignore", "docs/\n");
    git("add", "CLAUDE.md");

    const index = await readFile(join(project, ".git", "index"));
    const { code, error } = await prepare();

    expect(code).toBe(1);
    expect(error()).toContain("start abandoned");
    expect(await read("CLAUDE.md")).toBe("# Mine\n");
    expect(await readFile(join(project, ".git", "index"))).toEqual(index);

    for (const made of [".github", ".ccgh", "docs", "README.md", "ccgh.json"]) {
      expect(existsSync(join(project, made)), made).toBe(false);
    }
  });

  it("writes nothing when a GitHub repository exists and gh cannot say its branch", async () => {
    const remote = join(parent, "remote.git");

    git("init", "-q", "--bare", remote);
    git("remote", "add", "origin", remote);

    const { code, error } = await prepare();

    expect(code).toBe(1);
    expect(error()).toContain("refusing to start");
    expect(error()).toContain("gh auth login");
    expect(git("status", "--porcelain")).toBe("");
  });
});
```

In `src/commands/init.test.ts`, one test is replaced and one is added; no other line changes:

```diff
diff --git a/src/commands/init.test.ts b/src/commands/init.test.ts
--- a/src/commands/init.test.ts
+++ b/src/commands/init.test.ts
@@ -636,13 +636,30 @@ describe("ccgh init on a repository that has not adopted ccgh", () => {
     expect(worktrees()).toEqual([]);
   });
 
-  it("refuses a repository with no commit", async () => {
+  it("prepares a repository with no commit and no remote instead of adopting it", async () => {
     const empty = join(base, "empty");
 
     await mkdir(empty);
     git(["init", "-q", "-b", "main"], empty);
 
-    expect(await run({ diagnose: quiet, shell: signedOut, argv: [], cwd: empty })).toBe(1);
+    expect(await run({ diagnose: quiet, shell: signedOut, argv: [], cwd: empty })).toBe(0);
+    expect(worktrees()).toEqual([]);
+    expect(git(["ls-files"], empty)).toContain("ccgh.json");
+    expect(git(["rev-list", "--all"], empty)).toBe("");
+  });
+
+  it("says to switch when the branch checked out has no commit and another has", async () => {
+    git(["switch", "-q", "--orphan", "other"]);
+
+    const said = spyOn(process.stderr, "write").mockImplementation(() => true);
+
+    try {
+      expect(await run({ diagnose: quiet, argv: [], cwd: clone })).toBe(1);
+      expect(said.mock.calls.join("")).toContain("run git switch main first");
+    } finally {
+      said.mockRestore();
+    }
+
     expect(worktrees()).toEqual([]);
   });
 
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 src/commands/start.test.ts
```

Expected: `init` refuses every repository, "cannot tell the default branch" or "the repository has no
commit yet".

- [ ] **Write the implementation**

`src/templates/start/gitignore`, without its dot so that git does not apply it here:

```text
# What ccgh writes for itself: the documentation site and the files it hands to GitHub.
.ccgh/

# Secrets, and settings that belong to one machine.
.env
.env.*
!.env.example
.claude/settings.local.json
```

`src/snapshot.ts`:

```ts
import { existsSync } from "node:fs";
import { readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const missingDirectories = (file: string): string[] => {
  const missing: string[] = [];

  for (let at = dirname(file); !existsSync(at) && dirname(at) !== at; at = dirname(at)) {
    missing.push(at);
  }

  return missing;
};

// The files as they are now, and the way back to them. Only a directory that was missing is
// removed again, and only when nothing else has been put in it.
export const snapshot = async ({ files }: { files: string[] }) => {
  const before = new Map<string, Buffer | null>();

  for (const file of files) before.set(file, existsSync(file) ? await readFile(file) : null);

  const made = [...new Set(files.flatMap(missingDirectories))].sort((a, b) => b.length - a.length);

  return {
    text: (file: string): string | null => before.get(file)?.toString("utf8") ?? null,
    restore: async (): Promise<void> => {
      for (const [file, content] of before) {
        if (content) await writeFile(file, content);
        else await rm(file, { force: true });
      }

      for (const directory of made) await rmdir(directory).catch(() => undefined);
    },
  };
};
```

`src/commands/start-report.ts`:

```ts
import { type ProjectSettings, projectSettingsFile, whyTracked } from "../claude-settings";
import { rulesetFile } from "../ruleset";
import type { Start } from "../starting-branch";
import { visible } from "../visible";

export type Secret = { file: string; state: "staged" | "exposed" | "ignored" };
export type Completed = { file: string; added: string[] };

export type Prepared = {
  start: Start;
  secrets: Secret[];
  written: string[];
  completed: Completed[];
  staged: string[];
  others: string[];
  settings: ProjectSettings | null;
  missingRules: string[];
  notice: string | null;
};

const shown = 40;

const list = (files: string[]): string[] => [
  ...files.slice(0, shown).map((file) => `  ${visible(file)}`),
  ...(files.length > shown ? [`  and ${files.length - shown} more, which git status lists`] : []),
];

const section = ({ title, lines }: { title: string; lines: string[] }): string[] =>
  lines.length === 0 ? [] : [title, ...lines, ""];

const stateOf: Record<Secret["state"], string> = {
  staged: "is staged already, and would enter the commit; take it out with git rm --cached",
  exposed: "is not ignored by git; add it to .gitignore",
  ignored: "was not ignored by git; the .gitignore written now ignores it",
};

const holdings = ({ plugins, marketplaces, otherKeys }: ProjectSettings): string[] =>
  [
    { what: "plugins it enables", names: plugins },
    { what: "marketplaces it adds", names: marketplaces },
    { what: "other settings, whose values are not shown", names: otherKeys },
  ]
    .filter(({ names }) => names.length > 0)
    .map(({ what, names }) => `  ${what}: ${names.map(visible).join(", ")}`);

const settingsLines = (settings: ProjectSettings | null): string[] =>
  settings?.enablesCcgh
    ? [
        ...holdings(settings),
        `  It matters: ${whyTracked}.`,
        "  Read it, then stage it yourself:",
        `git add ${projectSettingsFile}`,
      ]
    : [];

const gitHubSteps = ({ base, remote, elsewhere }: Start): string[] => {
  if (elsewhere) {
    return [
      "",
      `The remote ${visible(remote ?? "")} is not on GitHub, and ccgh mirrors its work on GitHub only: its workflows run nowhere else.`,
    ];
  }

  return [
    "",
    ...(remote
      ? ["2. Push it:", `git push -u ${visible(remote)} ${base}`]
      : [
          "2. Create the GitHub repository, private, and push. gh has to be signed in: gh auth login",
          "gh repo create --source=. --private --remote=origin --push",
        ]),
    "",
    "3. Let the workflows open pull requests. Their own rights stay read-only:",
    "gh api --method PUT 'repos/{owner}/{repo}/actions/permissions/workflow' -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true",
    "",
    "4. Delete each branch as its pull request merges:",
    "gh repo edit --delete-branch-on-merge",
    "",
    `5. Require validate on ${base}, once it is pushed. Read ${rulesetFile} first:`,
    `gh api --method POST 'repos/{owner}/{repo}/rulesets' --input ${rulesetFile}`,
    "   On a free account this needs GitHub Pro or a public repository. Without it, nothing stops a",
    `   push straight to ${base}, which no check judges.`,
    "",
    "6. Check the result:",
    "ccgh doctor",
  ];
};

// The secrets come first, whatever else there is to say: they are what cannot be taken back.
export const startReport = (prepared: Prepared): string => {
  const { start, secrets, written, completed, staged, others, settings, missingRules, notice } =
    prepared;

  return [
    ...section({
      title: "Look at this first. ccgh never stages these:",
      lines: secrets.map(({ file, state }) => `  ${visible(file)} ${stateOf[state]}`),
    }),
    `Prepared on ${start.base}. Nothing is committed.`,
    "",
    ...section({ title: "Written by ccgh, and staged:", lines: list(written) }),
    ...section({
      title: "Yours, completed by ccgh, and staged whole:",
      lines: completed.flatMap(({ file, added }) => [
        `  ${visible(file)}`,
        ...(added.length === 0 ? ["    nothing to add"] : added.map((line) => `    + ${line}`)),
        ...(file === "CLAUDE.md" ? ["    Read it with:", "git diff --cached -- CLAUDE.md"] : []),
      ]),
    }),
    ...section({ title: "Staged before, so in this commit too:", lines: list(staged) }),
    ...section({
      title: "Here and not staged. Whether they belong to the first commit is yours to decide:",
      lines: list(others),
    }),
    ...section({
      title: `${projectSettingsFile} enables ccgh for this project, and git does not track it:`,
      lines: settingsLines(settings),
    }),
    ...section({
      title: "Your .gitignore is left as it is. Add these lines to it:",
      lines: missingRules.map((rule) => `  ${rule}`),
    }),
    ...(notice ? [`warn  ${notice}`, ""] : []),
    "Next, in this order:",
    "",
    "1. Make the first commit, in a command of its own. In Claude Code, a hook asks you to confirm it:",
    'git commit -m "Start with ccgh"',
    ...gitHubSteps(start),
    "",
    "Then open the first iteration, the project's skeleton:",
    "/ccgh:open-iteration <domain>/skeleton",
    "",
    ...(notice
      ? [
          "Once its other tasks are written, add the one that chooses the checks:",
          "ccgh scaffold task <domain>/<iteration> configure-the-checks --checks",
          "",
        ]
      : []),
  ].join("\n");
};
```

`src/commands/start.ts`:

```ts
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { projectSettings, projectSettingsFile } from "../claude-settings";
import { configuration } from "../configuration";
import { configurationFile } from "../configuration-file";
import type { Run } from "../default-branch";
import { messageOf } from "../errors";
import { contentDirectory } from "../project";
import { rulesetFile, rulesetText } from "../ruleset";
import { snapshot } from "../snapshot";
import { type Start, startingBranch } from "../starting-branch";
import { uncheckedNotice } from "../unchosen-checks";
import { visible } from "../visible";
import { ccghDomain } from "./adoption";
import { type Completed, type Secret, startReport } from "./start-report";

const ignoreRules = readFileSync(
  fileURLToPath(new URL("../templates/start/gitignore", import.meta.url)),
  "utf8",
).replaceAll("\r\n", "\n");

const readme = ({ repository }: { repository: string }): string =>
  `# ${visible(basename(repository))}\n\nThis project is developed with [ccgh](https://github.com/Hova25/ccgh-bridge).\n`;

const secretPaths = [
  ":(glob)**/.env",
  ":(glob)**/.env.*",
  ":(glob)**/.claude/settings.local.json",
  ":(exclude,glob)**/.env.example",
];

// What each rule of the .gitignore protects, asked of git rather than read in the file: a rule may
// be written in more than one way.
const probes = [
  { rule: ".ccgh/", path: ".ccgh/probe" },
  { rule: ".claude/settings.local.json", path: ".claude/settings.local.json" },
];

const sameText = (a: string, b: string): boolean =>
  a.replaceAll("\r\n", "\n") === b.replaceAll("\r\n", "\n");

const names = (output: string): string[] => output.split("\0").filter(Boolean);

const parsed = (text: string | null): Record<string, unknown> =>
  text === null ? {} : JSON.parse(text);

const addedKeys = ({ before, after }: { before: string | null; after: string }): string[] => {
  const old = parsed(before);

  return Object.entries(parsed(after))
    .filter(([key, value]) => JSON.stringify(old[key]) !== JSON.stringify(value))
    .map(([key, value]) => `"${key}": ${JSON.stringify(value)}`);
};

const blockOf = (text: string): { from: number; to: number; whole: boolean } => {
  const lines = text.trimEnd().split(/\r?\n/);
  const from = lines.findIndex((line) => line.startsWith("<!-- ccgh:begin")) + 1;
  const to = lines.findIndex((line) => line.startsWith("<!-- ccgh:end")) + 1;

  return { from, to, whole: from === 1 && to === lines.length };
};

// `install` is init's own, handed over: it writes the workflows, ccgh.json and the CLAUDE.md block
// of every repository, and answers non-zero when it refuses to touch one.
export const start = async ({
  repository,
  run,
  install,
  workflows,
}: {
  repository: string;
  run: Run;
  install: (input: { base: string }) => Promise<number>;
  workflows: string[];
}): Promise<number> => {
  const git = (...args: string[]) => run({ command: "git", args, cwd: repository });
  const at = (file: string) => join(repository, file);
  let from: Start;

  try {
    from = startingBranch({ repository, run });
  } catch (error) {
    process.stderr.write(`refusing to start: ${messageOf(error)}\n`);

    return 1;
  }

  const secretsNow = (...which: string[]) =>
    names(git("ls-files", "-z", ...which, "--", ...secretPaths));
  const hasReadme = readdirSync(repository).some((name) => /^readme(\.|$)/i.test(name));
  const domain = ccghDomain();
  const starters = [
    { file: ".gitignore", text: ignoreRules, wanted: !existsSync(at(".gitignore")) },
    { file: "README.md", text: readme({ repository }), wanted: !hasReadme },
    {
      file: `${contentDirectory({ from: repository })}/${domain.file}`,
      text: domain.content,
      wanted: true,
    },
  ];
  const shared = [configurationFile, "CLAUDE.md"];
  const installed = workflows.map((name) => `.github/workflows/${name}`);
  const targets = [...shared, ...installed, ...starters.map(({ file }) => file), rulesetFile];
  const index = resolve(repository, git("rev-parse", "--git-path", "index").trim());
  const before = await snapshot({ files: [...targets.map(at), index] });

  try {
    const exposedBefore = secretsNow("--others", "--exclude-standard");

    if ((await install({ base: from.base })) !== 0) {
      throw new Error("writing the workflows or CLAUDE.md was refused");
    }

    for (const { file, text, wanted } of starters) {
      if (!wanted || existsSync(at(file))) continue;

      await mkdir(dirname(at(file)), { recursive: true });
      await writeFile(at(file), text, "utf8");
    }

    await mkdir(dirname(at(rulesetFile)), { recursive: true });
    await writeFile(at(rulesetFile), rulesetText, "utf8");

    const read = (file: string) => readFileSync(at(file), "utf8");
    // What a second run finds as the first one left it is still ccgh's.
    const own = [
      ...installed.filter((file) => existsSync(at(file))),
      ...starters
        .filter(({ file, text }) => existsSync(at(file)) && sameText(read(file), text))
        .map(({ file }) => file),
    ];

    git("--literal-pathspecs", "add", "--", ...shared, ...own);

    const recorded = names(git("ls-files", "-z"));
    const skipped = [...shared, ...own].filter((file) => !recorded.includes(file));

    if (skipped.length > 0) throw new Error(`git did not record ${skipped.join(", ")}`);

    const block = blockOf(read("CLAUDE.md"));
    const written = [...own];
    const completed: Completed[] = [];

    if (before.text(at(configurationFile)) === null) written.unshift(configurationFile);
    else {
      completed.push({
        file: configurationFile,
        added: addedKeys({
          before: before.text(at(configurationFile)),
          after: read(configurationFile),
        }),
      });
    }

    if (block.whole) written.unshift("CLAUDE.md");
    else {
      const same = before.text(at("CLAUDE.md")) === read("CLAUDE.md");

      completed.push({
        file: "CLAUDE.md",
        added: same ? [] : [`the ccgh block, lines ${block.from} to ${block.to}`],
      });
    }

    const stagedSecrets = secretsNow("--cached");
    const exposed = secretsNow("--others", "--exclude-standard");
    const secrets: Secret[] = [
      ...stagedSecrets.map((file) => ({ file, state: "staged" as const })),
      ...exposed.map((file) => ({ file, state: "exposed" as const })),
      ...exposedBefore
        .filter((file) => !exposed.includes(file))
        .map((file) => ({ file, state: "ignored" as const })),
    ];
    const ignored = (path: string): boolean => {
      try {
        git("check-ignore", "-q", "--no-index", "--", path);

        return true;
      } catch {
        return false;
      }
    };
    const others = names(
      git(
        "ls-files",
        "-z",
        "--others",
        "--exclude-standard",
        "--directory",
        "--no-empty-directory",
      ),
    ).filter((file) => file !== ".ccgh/");

    process.stdout.write(
      `\n${startReport({
        start: from,
        secrets,
        written: written.sort(),
        completed,
        staged: recorded.filter((file) => ![...shared, ...own].includes(file)),
        others,
        settings: recorded.includes(projectSettingsFile) ? null : projectSettings({ repository }),
        missingRules: probes.filter(({ path }) => !ignored(path)).map(({ rule }) => rule),
        notice: uncheckedNotice({ settings: configuration({ from: repository }) }),
      })}`,
    );
  } catch (error) {
    await before.restore();
    process.stderr.write(
      `start abandoned, and every file put back as it was: ${messageOf(error)}\n`,
    );

    return 1;
  }

  return 0;
};
```

In `src/commands/init.ts`, the installation steps stay where they are and are handed over:

```diff
diff --git a/src/commands/init.ts b/src/commands/init.ts
--- a/src/commands/init.ts
+++ b/src/commands/init.ts
@@ -9,8 +9,10 @@ import { messageOf } from "../errors";
 import { hostFormat, indent, indentationOf, type Shape, warnOnStderr } from "../format";
 import { packageManagerOf } from "../package-manager";
 import { contentDirectory, contentRoot, repositoryRoot } from "../project";
+import { isEmptyRepository } from "../starting-branch";
 import { adoptionContent, checkProposal } from "./adoption";
 import { diagnose as examine, report } from "./doctor";
+import { start } from "./start";
 
 // Ownership is a line rather than a manifest: a manifest is one more file to go stale, and a
 // marker travels with the thing it marks.
@@ -193,8 +195,14 @@ const checkSteps = ({
   return `${steps.map((lines) => `\n${lines.join("\n")}`).join("\n")}\n`;
 };
 
-// `adopted` is the base an adoption resolved, the only time init records one: a re-run reads the
-// key, and adding it then would change the ccgh.json of every repository adopted before it.
+const workflowNames = async (): Promise<string[]> =>
+  [
+    ...(await readdir(templates)).filter((name) => name.endsWith(".yml")),
+    ...(await readdir(optional)),
+  ].sort();
+
+// `adopted` is the base an adoption or a start resolved, the only times init records one: a re-run
+// reads the key, and adding it then would change the ccgh.json of every repository adopted before it.
 const install = async ({
   argv,
   cwd,
@@ -227,10 +235,7 @@ const install = async ({
 
   const refused: string[] = [];
   const wanted = new Map<string, boolean>([["ccgh-pages.yml", Boolean(settings.site)]]);
-  const names = [
-    ...(await readdir(templates)).filter((name) => name.endsWith(".yml")),
-    ...(await readdir(optional)),
-  ].sort();
+  const names = await workflowNames();
 
   for (const name of names) {
     const source = existsSync(join(templates, name)) ? templates : optional;
@@ -350,7 +355,7 @@ const adoptionRefusal = ({
   base: string;
 }): string | null => {
   if (!succeeds({ cwd: repository, args: ["rev-parse", "--verify", "HEAD"] })) {
-    return `the repository has no commit yet; commit something to ${base} first`;
+    return `the branch checked out has no commit, and the repository has some; run git switch ${base} first`;
   }
 
   const current = git({ cwd: repository, args: ["rev-parse", "--abbrev-ref", "HEAD"] });
@@ -581,6 +586,19 @@ export const run = async ({
   diagnose?: (input: { cwd: string }) => string;
   shell?: Run;
 }): Promise<number> => {
+  const repository = repositoryRoot({ from: cwd });
+
+  // Before the content directory is looked for: a second run, before the first commit, finds the one
+  // the first run wrote. The doctor waits for the push: GitHub knows nothing of this project yet.
+  if (isEmptyRepository({ repository, run: shell })) {
+    return start({
+      repository,
+      run: shell,
+      install: ({ base }) => install({ argv, cwd: repository, adopted: base }),
+      workflows: await workflowNames(),
+    });
+  }
+
   const { code, at } = existsSync(contentRoot({ from: cwd }))
     ? { code: await install({ argv, cwd }), at: cwd }
     : await adopt({ argv, cwd, shell });
```

- [ ] **Run the tests to verify they pass**

```bash
bun test --timeout 30000 src/commands/start.test.ts src/commands/init.test.ts src/commands/adoption.test.ts
```

Read the real output once, in a new directory made for it, after `git init`, with a `.env`, a source file
and a `.claude/settings.json` in it: the secret comes first, its content is never shown, and each command
stands alone on its line.

Then, before pushing:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/snapshot.ts src/commands src/templates/start
```

```bash
git commit -m "Prepare the first commit of an empty project"
```
