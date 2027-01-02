---
title: Refuse it in Claude's hook
order: 3
issue: 424
github:
  state: closed
  pr: 431
  merged_at: 2027-01-01T18:30:15Z
  synced_at: 2027-01-01T22:11:27.974Z
---

# Refuse it in Claude's hook

Refuse a commit by Claude whose message does not follow the format, before the commit exists, and say what to
change. The rule steps aside where the project checks its messages with a `commit-msg` git hook of its own, where
`commits.convention` is `false` in `ccgh.json`, and where no message could satisfy it: before the first commit,
while a merge is being concluded, and in a repository that has no content directory. From this task on, every
project that updates the plugin has the rule.

**Files**

- Create: `hooks/judged-message.ts`, `hooks/rules/check-commit-message.ts`
- Modify: `hooks/judge.ts`, `hooks/context.ts`, `hooks/shell.ts`, `hooks/commit.ts`
- Modify: `src/configuration-file.ts`, `src/git-hooks.ts`, `README.md`
- Test: `hooks/rules/check-commit-message.test.ts`, `hooks/commit-message-world.test.ts`,
  `hooks/judge.test.ts`, `hooks/first-commit.test.ts`, `src/configuration.test.ts`

**Interfaces**

- Consumes:
  - `faultsOf({ message, content, changed, exists }): string[]`, `withTrailers({ message, trailers }): string` and
    `commitFormat: string` from `src/commit-message.ts`, which task 1 wrote
  - `commitMessagesOf(input: HookInput): CommitMessage[]` from `hooks/commit-messages.ts`, which task 2 wrote: each
    is a `text`, a `file` with its `trailers`, `kept`, or `unreadable` with its `why`
- Produces:
  - In `hooks/judged-message.ts`, for the git hook of task 6: `isLeftAlone(context: Context): boolean`,
    `faultsIn({ text, changed, context }): string[]` and `refusalOf({ faults, advice }): string`
  - `commits?: { convention?: boolean; ci?: boolean }` in `Configuration`. Only `convention` is read here; task 5
    reads `ci`
  - `isMerging`, `commitMessageHook` and `textOf` in `Context`, all optional

- [ ] **Write the failing test**

`hooks/rules/check-commit-message.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import type { Context } from "../context";
import { fake } from "../fake-context";
import { decide } from "./check-commit-message";

const record = "2027-01-01-1040-judge-where-a-command-writes";
const files = new Set([
  "/repo/docs/notes",
  "/repo/docs/notes/plugin",
  `/repo/docs/notes/plugin/fixes/${record}.md`,
]);
const good = `fix(plugin): judge where a command writes\n\nwhy\n\nRecord: ${record}`;

const world = (given: Partial<Context> = {}): Context =>
  fake({
    configuration: () => ({}),
    hasCommits: () => true,
    isMerging: () => false,
    commitMessageHook: () => "absent",
    repository: () => "/repo",
    content: () => "docs/notes",
    fileExists: (file) => files.has(file),
    stagedChanges: () => ["src/a.ts"],
    textOf: () => null,
    ...given,
  });

const said = ({
  command,
  tool = "Bash",
  given,
}: {
  command: string;
  tool?: string;
  given?: Partial<Context>;
}): string | null =>
  decide({ input: { tool_name: tool, tool_input: { command } }, context: world(given) });

const bad = "git commit -m x";

describe("check-commit-message", () => {
  it("allows a message that follows the format, however it is given", () => {
    expect(said({ command: `git commit -F - <<'EOF'\n${good}\nEOF` })).toBeNull();
    expect(said({ command: `git commit -m "$(cat <<'EOF'\n${good}\nEOF\n)"` })).toBeNull();
    expect(said({ command: `git commit -m @'\n${good}\n'@`, tool: "PowerShell" })).toBeNull();
    expect(said({ command: "git commit -F m.txt", given: { textOf: () => good } })).toBeNull();
  });

  it("refuses another, with every fault, the format and the way out", () => {
    const reason = said({ command: bad });

    expect(reason).toStartWith("Refusing this commit message:\n- The title is not");
    expect(reason).toContain("- No description says why");
    expect(reason).toContain("- No `Record:` line");
    expect(reason).toContain("<type>(<domain>): <subject, in the imperative>");
    expect(reason).toContain('"commits": { "convention": false }');
  });

  it("refuses a message it cannot read, saying how to write it", () => {
    for (const command of ['git commit -m "$m"', "git commit", "git commit -F gone.txt"]) {
      const reason = said({ command });

      expect(reason, command).toContain("- It cannot be read: ");
      expect(reason, command).toContain("a heredoc whose delimiter is quoted");
    }
  });

  it("judges every commit of a command", () => {
    expect(said({ command: `git commit -F - <<'EOF'\n${good}\nEOF\n${bad}` })).not.toBeNull();
  });

  it("says nothing of a commit that keeps its message, nor of another command", () => {
    expect(said({ command: "git commit --amend --no-edit" })).toBeNull();
    expect(
      decide({ input: { tool_name: "Bash", tool_input: { command: "ls" } }, context: fake({}) }),
    ).toBeNull();
  });

  it("asks no record for content that belongs to none, when it can tell what is committed", () => {
    const command = `git commit -m "docs(plugin): decide" -m why`;
    const given = { stagedChanges: () => ["docs/notes/plugin/decisions/001-x.md"] };

    expect(said({ command, given })).toBeNull();
    expect(said({ command: `git add . && ${command}`, given })).toContain("No `Record:` line");
  });

  it.each<[string, Partial<Context>]>([
    [
      "the project turns the convention off",
      { configuration: () => ({ commits: { convention: false } }) },
    ],
    ["there is no commit yet", { hasCommits: () => false }],
    ["a merge is being concluded", { isMerging: () => true }],
    ["ccgh was never adopted", { fileExists: () => false }],
    ["the project checks its messages itself", { commitMessageHook: () => "active" }],
  ])("steps aside when %s", (_, given) => {
    expect(said({ command: bad, given })).toBeNull();
  });

  it("judges when it cannot tell whether the project checks its messages", () => {
    expect(said({ command: bad, given: { commitMessageHook: () => "unknown" } })).not.toBeNull();
  });
});
```

`hooks/commit-message-world.test.ts`, which asks a real repository:

```ts
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "../tests/processes";
import { native } from "./commit";
import { shell } from "./shell";

let root = "";

const git = (...args: string[]) =>
  spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], {
    cwd: root,
  });

const write = async (file: string, text: string) => {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), text, "utf8");
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-message-"));
  git("init", "-q", "-b", "main");
  await write("a.txt", "a\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe("what the repository says of a commit's message", () => {
  it("is that a merge is being concluded, until it is", async () => {
    git("switch", "-q", "-c", "other");
    await write("a.txt", "b\n");
    git("commit", "-qam", "b");
    git("switch", "-q", "main");
    await write("a.txt", "c\n");
    git("commit", "-qam", "c");

    expect(shell({ directory: root }).isMerging?.()).toBe(false);

    git("merge", "other");
    expect(shell({ directory: root }).isMerging?.()).toBe(true);

    git("merge", "--abort");
    expect(shell({ directory: root }).isMerging?.()).toBe(false);
  });

  it("is whether a git hook checks messages", async () => {
    expect(shell({ directory: root }).commitMessageHook?.()).toBe("absent");

    await write(".git/hooks/commit-msg", "#!/bin/sh\nexit 1\n");
    chmodSync(join(root, ".git/hooks/commit-msg"), 0o755);

    expect(shell({ directory: root }).commitMessageHook?.()).not.toBe("absent");
  });

  it("is the text of a file named from where the command runs", async () => {
    await write("sub/m.txt", "why\n");

    expect(shell({ directory: join(root, "sub") }).textOf?.("m.txt")).toBe("why\n");
    expect(shell({ directory: root }).textOf?.(join(root, "sub", "m.txt"))).toBe("why\n");
    expect(shell({ directory: root }).textOf?.("m.txt")).toBeNull();
  });
});

// Git Bash mounts the user's temporary directory there.
describe.if(process.platform === "win32")("a path under /tmp", () => {
  it("is in the user's temporary directory, and no other path is", () => {
    expect(resolve(native("/tmp/m.txt"))).toBe(resolve(tmpdir(), "m.txt"));
    expect(native("/tmpfile")).toBe("/tmpfile");
    expect(native("/c/tmp/m.txt")).toBe("c:/tmp/m.txt");
  });
});
```

The six existing tests the specification names meet the new rule, and keep what they verify: the list of rules
gains one, the four rows that commit describe what the rule asks, and the commit that has to be allowed has a
message that follows the format.

```diff
diff --git a/hooks/first-commit.test.ts b/hooks/first-commit.test.ts
--- a/hooks/first-commit.test.ts
+++ b/hooks/first-commit.test.ts
@@ -236,7 +236,9 @@ describe("a commit that is not the first", () => {
     git({ at, args: ["checkout", "-q", "--detach"] });
     await stage({ at, files: { "docs/x/a/index.md": "x" } });
 
-    expect(judged({ at }).verdict).toBe("allow");
+    const command = `git commit -m "docs(a): say what the domain owns" -m "Nothing said it."`;
+
+    expect(judged({ at, command }).verdict).toBe("allow");
 
     await stage({ at, files: { "a.ts": "x" } });
 
diff --git a/hooks/judge.test.ts b/hooks/judge.test.ts
--- a/hooks/judge.test.ts
+++ b/hooks/judge.test.ts
@@ -122,6 +122,7 @@ describe("the table of rules", () => {
   it("gives a command and a write the rules that watch them", () => {
     for (const tool of ["Bash", "PowerShell"]) {
       expect(names(tool).sort(), tool).toEqual([
+        "check-commit-message",
         "check-staged-files",
         "confirm-first-commit",
         "enforce-iteration-isolation",
@@ -160,10 +161,13 @@ describe("the table of rules", () => {
       currentBranch: () => branch,
       hasCommits: () => true,
       stagedFiles: () => staged,
+      stagedChanges: () => staged,
       check: () => "",
       content: () => "docs/notes",
       repository: () => "/repo",
       fileExists: () => true,
+      isMerging: () => false,
+      commitMessageHook: () => "absent",
       configuration: () => ({ language: { refuse: ["avec", "pour"] } }),
     });
   const record = "docs/notes/a/fixes/2026-01-01-0900-b.md";
diff --git a/src/configuration.test.ts b/src/configuration.test.ts
--- a/src/configuration.test.ts
+++ b/src/configuration.test.ts
@@ -88,6 +88,7 @@ describe("the configuration", () => {
       check: null,
       format: null,
       language: null,
+      commits: null,
     };
 
     await writeFile(join(root, "ccgh.json"), JSON.stringify(nulls), "utf8");
@@ -95,6 +96,9 @@ describe("the configuration", () => {
 
     await writeFile(join(root, "ccgh.json"), '{ "language": { "refuse": null } }', "utf8");
     expect(configuration({ from: root })).toStrictEqual({ language: {} });
+
+    await writeFile(join(root, "ccgh.json"), '{ "commits": { "convention": null } }', "utf8");
+    expect(configuration({ from: root })).toStrictEqual({ commits: {} });
     expect(baseBranch({ from: root })).toBe("main");
   });
 
@@ -106,6 +110,8 @@ describe("the configuration", () => {
       [{ check: ["bun run lint", 3] }, "ccgh.json: check[1] must be a string"],
       [{ language: { refuse: "foo" } }, "ccgh.json: language.refuse must be a list of words"],
       [{ language: [] }, 'ccgh.json: language must be an object such as { "refuse": [] }'],
+      [{ commits: { ci: "on" } }, "ccgh.json: commits.ci must be true or false"],
+      [{ commits: true }, 'ccgh.json: commits must be an object such as { "ci": true }'],
       [[], "ccgh.json must hold an object"],
     ];
 
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./hooks/rules/check-commit-message.test.ts ./hooks/commit-message-world.test.ts ./hooks/judge.test.ts ./hooks/first-commit.test.ts ./hooks/judged-from.test.ts ./hooks/run.test.ts ./src/configuration.test.ts
```

The rule's file fails on its missing module, the list of rules on the missing name, and the configuration on the
key it does not check yet. `hooks/judged-from.test.ts` and `hooks/run.test.ts` pass and have to keep passing
unchanged: they commit in repositories that have no content directory.

- [ ] **Write the implementation**

`hooks/judged-message.ts`:

```ts
import { commitFormat, faultsOf } from "../src/commit-message";
import type { Context } from "./context";

// Where a commit owes no message of ours, whoever makes it.
export const isLeftAlone = (context: Context): boolean =>
  context.configuration().commits?.convention === false ||
  !context.hasCommits() ||
  context.isMerging?.() === true ||
  // Without a content directory there is no record to name, and nothing could satisfy the rule.
  !context.fileExists(`${context.repository()}/${context.content()}`);

export const faultsIn = ({
  text,
  changed,
  context,
}: {
  text: string;
  changed: string[] | null;
  context: Context;
}): string[] =>
  faultsOf({
    message: text,
    content: context.content(),
    changed,
    exists: (file) => context.fileExists(`${context.repository()}/${file}`),
  });

export const refusalOf = ({
  faults,
  advice = [],
}: {
  faults: string[];
  advice?: string[];
}): string =>
  [
    "Refusing this commit message:",
    ...faults.map((fault) => `- ${fault}`),
    "",
    ...advice,
    "The format, where the last line names a record of the content directory:",
    "",
    commitFormat,
    "",
    'A project with a convention of its own sets `"commits": { "convention": false }` in ccgh.json.',
  ].join("\n");
```

`hooks/rules/check-commit-message.ts`:

```ts
import { withTrailers } from "../../src/commit-message";
import { type CommitMessage, commitMessagesOf } from "../commit-messages";
import type { Context, Decide } from "../context";
import { faultsIn, isLeftAlone, refusalOf } from "../judged-message";
import { commandText, readCommits } from "../read-commits";

const howToWrite = [
  "Write it in full in the command: `-m` between single quotes, or `-F -` with a heredoc whose delimiter is quoted.",
  "",
];

const textOf = ({
  message,
  context,
}: {
  message: CommitMessage;
  context: Context;
}): { text: string } | { why: string } | null => {
  if (message.kind === "kept") return null;
  if (message.kind === "unreadable") return { why: message.why };
  if (message.kind === "text") return { text: message.text };

  const text = context.textOf?.(message.file) ?? null;

  return text === null
    ? { why: `${message.file} cannot be read before the command runs` }
    : { text: withTrailers({ message: text, trailers: message.trailers }) };
};

export const decide: Decide = ({ input, context }) => {
  const messages = commitMessagesOf(input);

  if (messages.length === 0 || isLeftAlone(context)) return null;
  // The project checks its messages itself, and two rules may contradict each other.
  if (context.commitMessageHook?.() === "active") return null;

  const { commits, readable } = readCommits(commandText(input));
  const changed = readable && commits === 1 ? context.stagedChanges() : null;

  for (const message of messages) {
    const read = textOf({ message, context });

    if (read === null) continue;

    if ("why" in read) {
      return refusalOf({ faults: [`It cannot be read: ${read.why}.`], advice: howToWrite });
    }

    const faults = faultsIn({ text: read.text, changed, context });

    if (faults.length > 0) return refusalOf({ faults });
  }

  return null;
};
```

The rest wires them. On Windows, a file under `/tmp` is read where Git Bash puts it, in the user's temporary
directory.

```diff
diff --git a/hooks/commit.ts b/hooks/commit.ts
--- a/hooks/commit.ts
+++ b/hooks/commit.ts
@@ -1,4 +1,4 @@
-import { homedir } from "node:os";
+import { homedir, tmpdir } from "node:os";
 import { resolve } from "node:path";
 
 const word = String.raw`(?:"[^"]*"|'[^']*'|[^\s;&|]+)`;
@@ -27,10 +27,13 @@ const unquoted = (value: string) => value.replace(/^(["'])(.*)\1$/, "$2");
 
 // The Bash tool is Git Bash on Windows, which spells `C:\` as `/c/`: Node would read it as a
 // directory named `c` at the root of the current drive.
-const native = (path: string) => {
+export const native = (path: string) => {
   const home = path.replace(/^~(?=\/|$)/, homedir());
 
-  return process.platform === "win32" ? home.replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:") : home;
+  if (process.platform !== "win32") return home;
+
+  // Git Bash mounts the user's temporary directory there.
+  return home.replace(/^\/tmp(?=\/|$)/, tmpdir()).replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:");
 };
 
 const follow = ({ from, to }: { from: string; to: string }) => resolve(from, native(unquoted(to)));
diff --git a/hooks/context.ts b/hooks/context.ts
--- a/hooks/context.ts
+++ b/hooks/context.ts
@@ -1,6 +1,7 @@
 // What a rule may ask about the world. Task 4 wires it to the real shell; a test passes a
 // literal, which is what lets a rule about `git commit` be decided without a `git commit`.
 import type { Configuration } from "../src/configuration";
+import type { HookState } from "../src/git-hooks";
 
 export type Context = {
   // Its whole name, before its first commit too, or HEAD when none is checked out.
@@ -20,6 +21,12 @@ export type Context = {
   // Whether a repository, this one or another, holds the file under that name, or may hold it. A
   // world that does not say is taken to hold it, so that the file is judged.
   isHeld?: (file: string) => boolean;
+  // What the message of a commit is judged on. A world that does not say has no merge to conclude,
+  // no git hook that checks messages and no file to read, so that the message is judged.
+  isMerging?: () => boolean;
+  commitMessageHook?: () => HookState;
+  // A file named in the command, read from where the command runs; null when it cannot be read.
+  textOf?: (file: string) => string | null;
   // What the repository asked for. Read once, at the entry point, so that a rule stays a
   // decision rather than a reader of files.
   configuration: () => Configuration;
diff --git a/hooks/judge.ts b/hooks/judge.ts
--- a/hooks/judge.ts
+++ b/hooks/judge.ts
@@ -1,5 +1,6 @@
 import { messageOf } from "../src/errors";
 import type { Context, Decide, HookInput } from "./context";
+import { decide as checkCommitMessage } from "./rules/check-commit-message";
 import { decide as checkStagedFiles } from "./rules/check-staged-files";
 import { decide as confirmFirstCommit } from "./rules/confirm-first-commit";
 import { decide as enforceIterationIsolation } from "./rules/enforce-iteration-isolation";
@@ -40,6 +41,7 @@ const command: Rule[] = [
   language,
   { name: "refuse-bash-writes-to-content", decide: refuseBashWritesToContent },
   { name: "refuse-hook-bypass", decide: refuseHookBypass },
+  { name: "check-commit-message", decide: checkCommitMessage },
   notice,
   { name: "check-staged-files", decide: checkStagedFiles, slow: true },
 ];
diff --git a/hooks/shell.ts b/hooks/shell.ts
--- a/hooks/shell.ts
+++ b/hooks/shell.ts
@@ -1,9 +1,12 @@
 import { execFileSync } from "node:child_process";
-import { existsSync } from "node:fs";
+import { existsSync, readFileSync } from "node:fs";
+import { resolve } from "node:path";
 import { configuration } from "../src/configuration";
+import { gitHookState } from "../src/git-hooks";
 import { contentDirectory, repositoryRoot } from "../src/project";
 import { refusalIn, refusalOf } from "../src/refused-program";
 import { readCheck } from "./check-command";
+import { native } from "./commit";
 import type { Context } from "./context";
 import { isHeld } from "./written-file";
 
@@ -99,6 +102,16 @@ export const shell = ({ directory }: { directory: string }): Context => {
     repository: () => repositoryRoot({ from: directory }),
     fileExists: (file) => existsSync(file),
     isHeld,
+    isMerging: () =>
+      existsSync(resolve(directory, git("rev-parse", "--git-path", "MERGE_HEAD").trim())),
+    commitMessageHook: () => gitHookState({ directory, name: "commit-msg" }),
+    textOf: (file) => {
+      try {
+        return readFileSync(resolve(directory, native(file)), "utf8");
+      } catch {
+        return null;
+      }
+    },
     configuration: () => configuration({ from: directory }),
   };
 };
diff --git a/src/configuration-file.ts b/src/configuration-file.ts
--- a/src/configuration-file.ts
+++ b/src/configuration-file.ts
@@ -4,6 +4,7 @@ import { messageOf } from "./errors";
 export const configurationFile = "ccgh.json";
 
 const text = z.string({ error: "must be a string" }).optional();
+const flag = z.boolean({ error: "must be true or false" }).optional();
 const list = (what: string) =>
   z.array(z.string({ error: "must be a string" }), { error: `must be a list of ${what}` });
 
@@ -18,13 +19,19 @@ const schema = z.looseObject(
     action: text,
     base: text,
     check: list("commands").optional(),
-    format: z.boolean({ error: "must be true or false" }).optional(),
+    format: flag,
     language: z
       .looseObject(
         { refuse: list("words").optional() },
         { error: 'must be an object such as { "refuse": [] }' },
       )
       .optional(),
+    commits: z
+      .looseObject(
+        { convention: flag, ci: flag },
+        { error: 'must be an object such as { "ci": true }' },
+      )
+      .optional(),
   },
   { error: "must hold an object" },
 );
@@ -48,14 +55,22 @@ const withoutNulls = ({ value, keys }: { value: unknown; keys: string[] }): unkn
       )
     : value;
 
+// The keys inside the settings that are objects.
+const nested: Record<string, string[]> = { language: ["refuse"], commits: ["convention", "ci"] };
+
 // Every reader took a null for a missing key before the file was checked, so a file written by
 // hand with one has to keep working. Unknown keys are left as they are.
 const nullsDropped = (parsed: unknown): unknown => {
   const settings = withoutNulls({ value: parsed, keys: Object.keys(schema.shape) });
 
-  if (!isRecord(settings) || !isRecord(settings.language)) return settings;
+  if (!isRecord(settings)) return settings;
 
-  return { ...settings, language: withoutNulls({ value: settings.language, keys: ["refuse"] }) };
+  return Object.fromEntries(
+    Object.entries(settings).map(([key, value]) => [
+      key,
+      withoutNulls({ value, keys: nested[key] ?? [] }),
+    ]),
+  );
 };
 
 export const parseConfiguration = (source: string): Configuration => {
diff --git a/src/git-hooks.ts b/src/git-hooks.ts
--- a/src/git-hooks.ts
+++ b/src/git-hooks.ts
@@ -96,7 +96,7 @@ export const gitHookState = ({
   platform = process.platform,
 }: {
   directory: string;
-  name: "pre-commit" | "pre-push";
+  name: "pre-commit" | "pre-push" | "commit-msg";
   environment?: Environment;
   platform?: NodeJS.Platform;
 }): HookState => {
```

The README documents the format and the setting. The `ci` key is documented by the task that reads it.

````diff
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -186,7 +186,8 @@ ccgh scaffold task <domain>/<iteration> configure-the-checks --checks
   "site": "https://owner.github.io/name",
   "action": "Hova25/ccgh-bridge@v1",
   "base": "main",
-  "format": true
+  "format": true,
+  "commits": { "convention": true }
 }
 ```
 
@@ -240,6 +241,40 @@ front matter as prose unless `biome.json` holds
 Nothing ccgh writes in CI is formatted: there, it writes YAML that needs no quotes and changes
 only the front matter lines it owns.
 
+### Commit messages
+
+A commit says what changed, why, and where the reasoning is recorded:
+
+```
+fix(plugin): judge where a command writes
+
+The guard looked for a few spellings, so it refused harmless copies and let some
+in-place edits through.
+
+Record: 2027-01-01-1040-judge-where-a-command-writes
+```
+
+- **The title** is `<type>(<domain>): <subject>`, in 72 characters at most, without a capital after the
+  colon or a final period. The types are those of Conventional Commits: `build`, `chore`, `ci`, `docs`,
+  `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and `test`; a `!` before the colon marks a breaking
+  change. The domain is a directory of the content directory.
+- **The description** says why. ccgh sees that there is one, not that it explains anything.
+- **The record** names, under that domain, a fix, an iteration, or a task as `<iteration>/<task>`. It is a git
+  trailer, so it stands in the last paragraph with the others, such as `Co-Authored-By:`, and
+  `git log --format='%(trailers:key=Record)'` reads it.
+
+Some commits owe less. One that changes only content outside `fixes/` and `iterations/`, such as a
+decision, needs no record. The two commits that validate and launch an iteration need their title alone.
+Merges, reverts as git writes them and the first commit of a repository need nothing.
+
+The commit hook refuses any other message before the commit exists, with what to change. It reads it from
+the command, so it also refuses one it cannot read there: a variable, a pipe, or a commit that would open
+an editor. It says nothing in a repository without a content directory.
+
+A project that checks its messages with a `commit-msg` git hook keeps its own convention: ccgh steps
+aside when that hook is active. When the convention is only written down, set
+`"commits": { "convention": false }`, which turns ccgh's off.
+
 ### Setting up what the checks need
 
 In CI, `ccgh init` installs what a `package.json` asks for, with bun, pnpm, Yarn or npm. Anything
@@ -306,7 +341,8 @@ Three layers check a change, each reaching whom it can:
 
 - **The Claude hooks** run inside Claude Code, before each tool call. They refuse what the
   workflow forbids, and before each of Claude's commits they run the commands of `check` in
-  `ccgh.json`, whatever git hooks the clone has. They also refuse the obvious ways of skipping
+  `ccgh.json`, whatever git hooks the clone has. They refuse a
+  [commit message](#commit-messages) outside the format. They also refuse the obvious ways of skipping
   the git hooks, so that Claude does not skip them by mistake: `--no-verify`, `git commit -n`,
   setting `HUSKY`, and `git -c core.hooksPath=`. They ask you before a dependency is added or
   changed, a test disabled or a test file deleted, in JavaScript and TypeScript, in Kotlin with
````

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
feat(plugin): refuse a commit message outside the format

Nothing checked a message, so half of December's commits say what changed and not
why. Claude is now refused before the commit exists, with what to change.

Record: 2027-01-01-1201-check-commit-messages/03-refuse-it-in-claudes-hook
EOF
```
