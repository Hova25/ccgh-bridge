---
title: Find the base of an empty project
order: 1
issue: 327
github:
  state: closed
  pr: 335
  merged_at: 2026-12-26T23:49:57Z
  synced_at: 2026-12-27T21:37:24.278Z
---

# Find the base of an empty project

Decide whether a repository is empty, and which branch its project starts on. A branch without a commit
has no `origin/HEAD`, and `gh repo view` answers nothing for an empty GitHub repository, so what an
adoption asks today cannot answer here. This part decides or refuses, and writes nothing; `ccgh init`
calls it in task 6.

**Files**

- Create: `src/visible.ts`, moved out of `hooks/first-commit.ts`
- Create: `src/starting-branch.ts`
- Modify: `hooks/first-commit.ts`, `hooks/rules/confirm-first-commit.ts`, `hooks/rules/refuse-first-commit.ts`
- Test: `src/starting-branch.test.ts`

**Interfaces**

- Consumes: `configuration`, `isBranchName` (`src/configuration.ts`); `Run`, `shellRun`
  (`src/default-branch.ts`); `messageOf` (`src/errors.ts`).
- Produces:
  - `visible(name: string): string`
  - `type Start = { base: string; remote: string | null; elsewhere: boolean }`
  - `isEmptyRepository({ repository, run }): boolean`
  - `startingBranch({ repository, run }): Start`, which throws an `Error` whose message says what to do

- [ ] **Write the failing test**

`src/starting-branch.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Run, shellRun } from "./default-branch";
import { isEmptyRepository, startingBranch } from "./starting-branch";

let parent = "";
let repository = "";

const git = (args: string[], cwd = repository) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// git is the real one; gh answers what the test says, and an answer that is an Error is thrown.
const withGitHub = (answer: string | Error): Run & { asked: string[] } => {
  const asked: string[] = [];
  const run: Run = (input) => {
    if (input.command !== "gh") return shellRun(input);

    asked.push(input.args.join(" "));

    if (answer instanceof Error) throw answer;

    return answer;
  };

  return Object.assign(run, { asked });
};

const signedOut = new Error("To get started with GitHub CLI, please run:  gh auth login");
const silent = new Error("error connecting to api.github.com");
const gitLab = new Error(
  "unable to expand placeholder in path: none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`",
);

const emptyRemote = async (name = "remote.git") => {
  const remote = join(parent, name);

  await mkdir(remote);
  git(["init", "-q", "--bare", "-b", "main"], remote);

  return remote;
};

const commit = (cwd: string) =>
  git(
    ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"],
    cwd,
  );

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "ccgh-start-"));
  repository = join(parent, "project");
  await mkdir(repository);
  git(["init", "-q", "-b", "main"]);
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe("isEmptyRepository", () => {
  it("is true before the first commit, and false after it", () => {
    expect(isEmptyRepository({ repository, run: shellRun })).toBe(true);

    commit(repository);
    expect(isEmptyRepository({ repository, run: shellRun })).toBe(false);
  });

  it("is false on a branch without a commit when another branch has one", () => {
    commit(repository);
    git(["switch", "-q", "--orphan", "other"]);

    expect(isEmptyRepository({ repository, run: shellRun })).toBe(false);
  });

  it("supposes nothing when git fails", () => {
    const failing: Run = () => {
      throw new Error("not a git repository");
    };

    expect(isEmptyRepository({ repository, run: failing })).toBe(false);
  });
});

describe("startingBranch", () => {
  it("takes the branch git is on when there is no remote, without asking GitHub", () => {
    git(["branch", "-m", "trunk"]);

    const run = withGitHub(signedOut);

    expect(startingBranch({ repository, run })).toEqual({
      base: "trunk",
      remote: null,
      elsewhere: false,
    });
    expect(run.asked).toEqual([]);
  });

  it("asks GitHub through REST, the one that names the branch of an empty repository", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);

    const run = withGitHub("main");

    expect(startingBranch({ repository, run })).toEqual({
      base: "main",
      remote: "origin",
      elsewhere: false,
    });
    expect(run.asked).toEqual(["api repos/{owner}/{repo} --jq .default_branch"]);
  });

  it("takes the base ccgh.json names over what GitHub would say", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);
    git(["branch", "-m", "develop"]);
    await writeFile(join(repository, "ccgh.json"), '{ "base": "develop" }', "utf8");

    const run = withGitHub("main");

    expect(startingBranch({ repository, run }).base).toBe("develop");
    expect(run.asked).toEqual([]);
  });

  it("refuses when GitHub names another branch, and gives the command that renames this one", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);
    git(["branch", "-m", "master"]);

    expect(() => startingBranch({ repository, run: withGitHub("main") })).toThrow(
      "  git branch -m main",
    );
  });

  it("refuses rather than guesses when a remote exists and gh is signed out, or silent", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);

    for (const answer of [signedOut, silent]) {
      const start = () => startingBranch({ repository, run: withGitHub(answer) });

      expect(start).toThrow(answer.message);
      expect(start).toThrow("gh auth login");
    }
  });

  it("takes the branch git is on when gh says that no remote is on GitHub", async () => {
    git(["remote", "add", "origin", await emptyRemote()]);

    expect(startingBranch({ repository, run: withGitHub(gitLab) })).toEqual({
      base: "main",
      remote: "origin",
      elsewhere: true,
    });
  });

  it("refuses a remote that already has commits, whatever it is called", async () => {
    const remote = await emptyRemote();
    const other = join(parent, "other");

    git(["clone", "-q", remote, other], parent);
    commit(other);
    git(["push", "-q", "origin", "HEAD:main"], other);
    git(["remote", "add", "upstream", remote]);

    const start = () => startingBranch({ repository, run: withGitHub("main") });

    expect(start).toThrow("the remote upstream already has commits");
    expect(start).toThrow("git fetch upstream");
  });

  it("refuses a remote it cannot read", () => {
    git(["remote", "add", "origin", join(parent, "nowhere.git")]);

    expect(() => startingBranch({ repository, run: withGitHub("main") })).toThrow(
      "cannot read the remote origin",
    );
  });

  it("refuses a base that is not a plain branch name, before any question", async () => {
    await writeFile(join(repository, "ccgh.json"), '{ "base": "main; rm -rf ." }', "utf8");

    expect(() => startingBranch({ repository, run: withGitHub("main") })).toThrow(
      "is not a plain branch name",
    );
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test --timeout 30000 src/starting-branch.test.ts
```

Expected: it cannot find `./starting-branch`.

- [ ] **Write the implementation**

`src/visible.ts`, moved as it is so that `src/` does not import from `hooks/`:

```ts
// A name may hold a line break or a mark that reorders the text: whoever reads a message must see
// it as it is, not as a name would have it.
export const visible = (name: string): string =>
  name.replace(
    /[\p{C}\p{Zl}\p{Zp}]/gu,
    (character) => `\\u{${(character.codePointAt(0) as number).toString(16)}}`,
  );
```

```diff
diff --git a/hooks/first-commit.ts b/hooks/first-commit.ts
--- a/hooks/first-commit.ts
+++ b/hooks/first-commit.ts
@@ -3,11 +3,3 @@ import type { Context, HookInput } from "./context";
 
 export const isFirstCommit = ({ input, context }: { input: HookInput; context: Context }) =>
   commitCommand.test(input?.tool_input?.command ?? "") && !context.hasCommits();
-
-// A name may hold a line break or a mark that reorders the text: the human must read the message
-// as it is, not as a name would have it.
-export const visible = (name: string): string =>
-  name.replace(
-    /[\p{C}\p{Zl}\p{Zp}]/gu,
-    (character) => `\\u{${(character.codePointAt(0) as number).toString(16)}}`,
-  );
diff --git a/hooks/rules/confirm-first-commit.ts b/hooks/rules/confirm-first-commit.ts
--- a/hooks/rules/confirm-first-commit.ts
+++ b/hooks/rules/confirm-first-commit.ts
@@ -1,5 +1,6 @@
+import { visible } from "../../src/visible";
 import type { Decide } from "../context";
-import { isFirstCommit, visible } from "../first-commit";
+import { isFirstCommit } from "../first-commit";
 
 const listed = 40;
 
diff --git a/hooks/rules/refuse-first-commit.ts b/hooks/rules/refuse-first-commit.ts
--- a/hooks/rules/refuse-first-commit.ts
+++ b/hooks/rules/refuse-first-commit.ts
@@ -1,6 +1,7 @@
 import { isBranchName } from "../../src/configuration";
+import { visible } from "../../src/visible";
 import type { Decide } from "../context";
-import { isFirstCommit, visible } from "../first-commit";
+import { isFirstCommit } from "../first-commit";
 import { commandText, readCommits } from "../read-commits";
 
 export const decide: Decide = ({ input, context }) => {
```

`src/starting-branch.ts`:

```ts
import { configuration, isBranchName } from "./configuration";
import type { Run } from "./default-branch";
import { messageOf } from "./errors";
import { visible } from "./visible";

export type Start = {
  base: string;
  // The remote the first push goes to, or null when the project has none yet.
  remote: string | null;
  // True only when gh says that no remote is on GitHub.
  elsewhere: boolean;
};

const network = 30_000;

// gh's own words for a clone whose remotes are all on another host. Any other failure leaves the
// question open, and an open question is refused rather than guessed.
const noGitHubHost = /none of the git remotes configured .* point to a known GitHub host/;

// Empty only when git answers and knows no commit, on any branch, tag or remote branch: a git that
// fails says nothing of the repository.
export const isEmptyRepository = ({
  repository,
  run,
}: {
  repository: string;
  run: Run;
}): boolean => {
  try {
    const args = ["rev-list", "--all", "--max-count=1"];

    return run({ command: "git", args, cwd: repository }).trim() === "";
  } catch {
    return false;
  }
};

const refuseCommits = ({
  repository,
  run,
  remote,
}: {
  repository: string;
  run: Run;
  remote: string;
}): void => {
  let refs: string;

  try {
    refs = run({
      command: "git",
      args: ["ls-remote", "--", remote],
      cwd: repository,
      timeout: network,
    });
  } catch (error) {
    throw new Error(
      `cannot read the remote ${visible(remote)}, so cannot tell whether it is empty: ${messageOf(error).trimEnd()}`,
    );
  }

  if (refs.trim() !== "") {
    throw new Error(
      [
        `the remote ${visible(remote)} already has commits, so this project is not empty.`,
        "Bring them here, switch to its default branch, then run ccgh init again to adopt it:",
        `  git fetch ${visible(remote)}`,
        "  git switch <branch>",
      ].join("\n"),
    );
  }
};

const branchOnGitHub = ({ repository, run }: { repository: string; run: Run }): string | null => {
  // REST rather than gh repo view: for an empty repository, only REST names the default branch.
  const args = ["api", "repos/{owner}/{repo}", "--jq", ".default_branch"];

  try {
    return run({ command: "gh", args, cwd: repository, timeout: network }).trim();
  } catch (error) {
    const said = messageOf(error).trimEnd();

    if (noGitHubHost.test(said)) return null;

    throw new Error(
      [
        "a remote is configured, and GitHub did not say which branch is its default:",
        said,
        'Sign in with gh auth login, or name the branch in ccgh.json: { "base": "<branch>" }',
      ].join("\n"),
    );
  }
};

export const startingBranch = ({ repository, run }: { repository: string; run: Run }): Start => {
  const git = (...args: string[]) => run({ command: "git", args, cwd: repository }).trim();
  const current = git("symbolic-ref", "-q", "HEAD").replace(/^refs\/heads\//, "");
  const remotes = git("remote").split(/\r?\n/).filter(Boolean);
  const { base: named } = configuration({ from: repository });

  // Read before anything is asked of the network: a name ccgh cannot use is refused at once.
  if (named !== undefined && !isBranchName(named)) {
    throw new Error(`ccgh.json: base ${JSON.stringify(named)} is not a plain branch name`);
  }

  for (const remote of remotes) refuseCommits({ repository, run, remote });

  const remote = remotes.includes("origin") ? "origin" : (remotes[0] ?? null);
  const answered = named ?? (remote ? branchOnGitHub({ repository, run }) : null);
  const base = answered ?? current;

  if (!isBranchName(base)) {
    throw new Error(`${visible(base)} is not a branch name ccgh can write in a workflow`);
  }

  if (base !== current) {
    throw new Error(
      [
        `the base branch is ${base}, and git is on ${visible(current)}.`,
        "Nothing is committed yet, so the branch can still take that name:",
        `  git branch -m ${base}`,
      ].join("\n"),
    );
  }

  return { base, remote, elsewhere: remote !== null && answered === null };
};
```

- [ ] **Run the tests to verify they pass**

```bash
bun test --timeout 30000 src/starting-branch.test.ts hooks
```

Then, before pushing:

```bash
bun run verify
```

- [ ] **Commit**

```bash
git add src/visible.ts src/starting-branch.ts src/starting-branch.test.ts hooks
```

```bash
git commit -m "Find the base of an empty project"
```
