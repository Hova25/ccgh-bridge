---
title: Follow it in this repository
order: 6
issue: 427
github:
  state: closed
  pr: 434
  merged_at: 2027-01-01T21:24:02Z
  synced_at: 2027-01-01T22:11:27.975Z
---

# Follow it in this repository

This repository is ccgh's first consumer. Turn `commits.ci` on here, and add a `commit-msg` git hook that refuses
the message of anyone who commits from a clone, before the commit exists rather than once it is pushed. The hook
belongs to this repository: `ccgh init` still installs none elsewhere. Claude's rule steps aside where it is
active, and judges in a worktree without its own `bun install`.

**Files**

- Create: `.husky/commit-msg`, `hooks/git/check-message.ts`
- Modify: `ccgh.json`, `CLAUDE.md`, `README.md`
- Modify, by `ccgh init`: `.github/workflows/ccgh-validate.yml`
- Test: `hooks/git/check-message.test.ts`

**Interfaces**

- Consumes:
  - `isLeftAlone(context: Context): boolean`, `faultsIn({ text, changed, context }): string[]` and
    `refusalOf({ faults, advice }): string` from `hooks/judged-message.ts`, which task 3 wrote
  - `shell({ directory }): Context` from `hooks/shell.ts`, whose `isMerging` task 3 added
  - `commits.ci` in `ccgh.json`, for which task 5 made `ccgh init` write the step that runs `ccgh commits`
- Produces: `checkMessage({ directory, file }: { directory: string; file: string }): string | null` in
  `hooks/git/check-message.ts`, the refusal, or null when the message is accepted.

- [ ] **Write the failing test**

`hooks/git/check-message.test.ts`, which commits in a real repository with the hook installed:

```ts
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "../../tests/processes";

const checkout = join(import.meta.dir, "..", "..");
const script = join(import.meta.dir, "check-message.ts").replaceAll("\\", "/");
const bun = process.execPath.replaceAll("\\", "/");
const dated = "2026-01-01-0900-probe";
const good = `fix(app): judge a command\n\nIt was wrong.\n\nRecord: ${dated}\n`;

let root = "";

const git = (...args: string[]): { code: number | null; said: string } => {
  const { exitCode, stderr } = spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
    { cwd: root },
  );

  return { code: exitCode, said: stderr.toString() };
};

const write = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};

const commit = ({ message, files = {} }: { message: string; files?: Record<string, string> }) => {
  for (const [file, text] of Object.entries(files)) write(file, text);

  write(".git/message", message);
  git("add", "-A");

  return git("commit", "-q", "--allow-empty", "-F", ".git/message");
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ccgh-check-message-"));
  git("init", "-q", "-b", "main");
  write(".git/hooks/commit-msg", `#!/bin/sh\nexec "${bun}" "${script}" "$1"\n`);
  chmodSync(join(root, ".git/hooks/commit-msg"), 0o755);
  write("a.txt", "a\n");
  write(`docs/ccgh-bridge/app/fixes/${dated}.md`, "x\n");
});

afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

describe("the git hook that judges a message", () => {
  it("is the one this repository installs", () => {
    expect(readFileSync(join(checkout, ".husky", "commit-msg"), "utf8")).toBe(
      'bun hooks/git/check-message.ts "$1"\n',
    );
  });

  it("lets the first commit through, then refuses a message outside the format", () => {
    expect(commit({ message: "first" }).code).toBe(0);

    const { code, said } = commit({ message: "Update things", files: { "b.txt": "b\n" } });

    expect(code).not.toBe(0);
    expect(said).toContain("Refusing this commit message:\n- The title is not");
    expect(commit({ message: good }).code).toBe(0);
  });

  it("reads the message as git will record it, without an editor's comments", () => {
    commit({ message: "first" });

    const shown = `${good}\n# Please enter the commit message\n# ------------------------ >8 ------------------------\n# Do not modify the line above.\ndiff --git a/a b/a\n`;

    expect(commit({ message: shown }).said).not.toContain("Refusing this commit message");
  });

  it("asks no record for content that belongs to none", () => {
    commit({ message: "first" });

    const message = "docs(app): decide\n\nIt had to be.\n";

    expect(
      commit({ message, files: { "docs/ccgh-bridge/app/decisions/001-x.md": "x\n" } }).code,
    ).toBe(0);
    expect(commit({ message, files: { "b.txt": "b\n" } }).said).toContain("No `Record:` line");
  });

  it("lets a merge and a revert through, with the messages git writes", () => {
    commit({ message: "first" });
    git("switch", "-q", "-c", "side");
    commit({ message: good, files: { "b.txt": "b\n" } });
    git("switch", "-q", "main");
    commit({ message: good, files: { "c.txt": "c\n" } });

    expect(git("merge", "--no-ff", "--no-edit", "side")).toMatchObject({ code: 0 });
    expect(git("revert", "--no-edit", "HEAD^1")).toMatchObject({ code: 0 });
  });

  it("lets a conflicting merge be concluded", () => {
    commit({ message: "first" });
    git("switch", "-q", "-c", "side");
    commit({ message: good, files: { "a.txt": "b\n" } });
    git("switch", "-q", "main");
    commit({ message: good, files: { "a.txt": "c\n" } });
    git("merge", "side");
    write("a.txt", "d\n");
    git("add", "a.txt");

    expect(git("commit", "-q", "-m", "Merge side")).toMatchObject({ code: 0 });
  });

  it("says nothing when ccgh.json turns the convention off", () => {
    commit({ message: "first", files: { "ccgh.json": '{ "commits": { "convention": false } }' } });

    expect(commit({ message: "Update things" }).code).toBe(0);
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 ./hooks/git/check-message.test.ts
```

It fails: `.husky/commit-msg` does not exist, and the hook each test installs runs a script that does not exist
either, so that even a first commit is refused.

- [ ] **Write the implementation**

`hooks/git/check-message.ts`:

```ts
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { faultsIn, isLeftAlone, refusalOf } from "../judged-message";
import { shell } from "../shell";

// What `git commit --verbose` shows under this line never reaches the commit.
const scissors = /^\S+ -+ >8 -+$/m;

// The file git hands over still holds the comments an editor shows.
const withoutComments = (text: string): string =>
  execFileSync("git", ["stripspace", "--strip-comments"], {
    input: text.split(scissors)[0] ?? "",
    encoding: "utf8",
  });

// The same judgement as Claude's hook, on everyone's commits. Null when the message is accepted.
export const checkMessage = ({
  directory,
  file,
}: {
  directory: string;
  file: string;
}): string | null => {
  const context = shell({ directory });

  if (isLeftAlone(context)) return null;

  const faults = faultsIn({
    text: withoutComments(readFileSync(file, "utf8")),
    changed: context.stagedChanges(),
    context,
  });

  return faults.length > 0 ? refusalOf({ faults }) : null;
};

if (import.meta.main) {
  const refusal = checkMessage({ directory: process.cwd(), file: process.argv[2] ?? "" });

  if (refusal) {
    console.error(refusal);
    process.exitCode = 1;
  }
}
```

`.husky/commit-msg`, which Husky runs as it runs the two other files of that directory:

```sh
bun hooks/git/check-message.ts "$1"
```

The setting, and the two places that say which hooks run here:

```diff
diff --git a/CLAUDE.md b/CLAUDE.md
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -26,8 +26,8 @@ Run `bun run verify` before pushing: Biome, a search for secrets, `tsc --noEmit`
 Three layers run checks, each for whom it reaches:
 
 - The git hooks, installed by `bun install` through Husky, for every commit and push from a
-  clone: Biome on the staged content before a commit, `bun run verify` before a push. A worktree
-  runs them only after its own `bun install`.
+  clone: Biome on the staged content before a commit, the commit message's format, `bun run verify`
+  before a push. A worktree runs them only after its own `bun install`.
 - The Claude commit hook runs `check` from `ccgh.json` before each of Claude's commits, whatever
   git hooks the clone has, and another Claude hook refuses the obvious ways of skipping them.
 - CI, the `validate` workflow, on every pull request, binds everyone.
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -359,8 +359,9 @@ Three layers check a change, each reaching whom it can:
 - **The git hooks** run for anyone who commits from a clone of this repository, through Husky,
   which `bun install` sets up: before a commit, `bun hooks/git/check-staged.ts` runs Biome on the
   staged content itself and looks for secrets in it, so a partially staged file is judged by what
-  the commit records; before a push, `bun run verify`. They belong to this repository, not to the
-  plugin: `ccgh init` installs none in a repository that uses ccgh.
+  the commit records; on the message, `bun hooks/git/check-message.ts` applies the
+  [format](#commit-messages) to everyone's commits; before a push, `bun run verify`. They belong
+  to this repository, not to the plugin: `ccgh init` installs none in a repository that uses ccgh.
 - **CI**, the `validate` workflow, runs on every pull request and binds everyone, whatever ran
   or was skipped before. `validate` runs on Linux; in this repository, the `verify` workflow
   runs `bun run verify` on Windows and macOS too, since the hooks and the command run on the
diff --git a/ccgh.json b/ccgh.json
--- a/ccgh.json
+++ b/ccgh.json
@@ -3,5 +3,6 @@
   "repository": "Hova25/ccgh-bridge",
   "site": "https://hova25.github.io/ccgh-bridge",
   "action": "./",
-  "language": { "refuse": [] }
+  "language": { "refuse": [] },
+  "commits": { "ci": true }
 }
```

Then generate the workflow from the setting, never by hand:

```bash
bun bin/ccgh init --from ./
```

Only `.github/workflows/ccgh-validate.yml` changes, by one step:

```diff
diff --git a/.github/workflows/ccgh-validate.yml b/.github/workflows/ccgh-validate.yml
--- a/.github/workflows/ccgh-validate.yml
+++ b/.github/workflows/ccgh-validate.yml
@@ -30,6 +30,12 @@ jobs:
         with:
           command: require-a-home
 
+      - name: Every commit follows the convention
+        if: github.event_name == 'pull_request'
+        uses: ./
+        with:
+          command: commits
+
       - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
 
       - run: bun install --frozen-lockfile
```

- [ ] **Run the tests to verify they pass**

The command of the second step passes, and so does:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add .husky hooks .github ccgh.json CLAUDE.md README.md
```

This commit is the first that the new git hook judges, and the first that CI will:

```bash
git commit -F - <<'EOF'
chore(plugin): follow the commit format in this repository

ccgh asks the format of others, so it asks it of everyone here: before the commit
exists through a git hook, and in CI for whoever has no hook.

Record: 2027-01-01-1201-check-commit-messages/06-follow-it-in-this-repository
EOF
```

Then check what CI will say, which needs no push:

```bash
bun bin/ccgh commits main
```
