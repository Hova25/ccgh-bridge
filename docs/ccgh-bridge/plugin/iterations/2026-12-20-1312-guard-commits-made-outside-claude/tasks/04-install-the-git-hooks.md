---
title: Install the git hooks
order: 4
issue: 210
github:
  state: closed
  pr: 218
  merged_at: 2026-12-20T20:13:50Z
  synced_at: 2026-12-20T21:15:42.455Z
---

# Install the git hooks

Anyone who runs `bun install` in a clone of this repository gets two git hooks through Husky
9.1.7: before a commit, `bun hooks/git/check-staged.ts` (task 3); before a push, `bun run verify`.
So a commit made from a terminal or an IDE is checked as Claude's are. Three things come with
them. Every install that is not a developer's sets `HUSKY=0`: the action's own, which runs where
GitHub unpacked it, and the install steps `ccgh init` writes into workflows, where it is inert
unless the repository uses Husky. The test preload deletes every `GIT_*` variable, because
measured with Git for Windows, from a worktree, git exports `GIT_DIR` (and, before a commit,
`GIT_INDEX_FILE`) to its hooks. Without that, the pre-push hook would run a suite whose scratch
repositories `git init`, `git config` and `git commit` into the repository being pushed; a test
here reproduces it. And the README gains *What checks what*. Tested end to end: a real
`git commit` through Husky's wrapper and `sh`, on Windows here and on Linux in CI. macOS is not
tested.

Install with `HUSKY=0` throughout this task. Without it, `bun install` writes `core.hooksPath`
into the configuration every worktree of the clone shares, which turns the hooks on everywhere.
That is the point of the iteration, but it is tropi83's step, taken in the clone once the
iteration is merged.

**Files**

- Modify: `package.json`, `bun.lock`
- Create: `.husky/pre-commit`, `.husky/pre-push`
- Modify: `tests/temporary-directory.ts`
- Modify: `action.yml`
- Modify: `src/commands/init.ts`, regenerated into `.github/workflows/ccgh-validate.yml`
- Modify: `README.md`
- Test: `tests/git-hooks.test.ts` (new), `tests/action.test.ts`, `src/commands/init.test.ts`

**Interfaces**

- Consumes: `hooks/git/check-staged.ts` from task 3, run by the pre-commit hook and its test;
  `linkPackage({ home, name })` from `tests/host.ts`.
- Produces: `.husky/pre-commit` holding a command, which is what `gitHookState` (task 2) reads as
  `active` once Husky's wrapper is installed; `HUSKY` as the variable task 7 refuses to set.

- [ ] **Write the failing test**

`tests/git-hooks.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { linkPackage } from "./host";

const checkout = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(checkout, path), "utf8");

// The hook finds `bun` on the PATH, as it would in a developer's shell.
const environment = {
  ...process.env,
  PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`,
  HUSKY: "",
};

const repository = async () => {
  const root = mkdtempSync(join(tmpdir(), "ccgh-husky-"));
  const git = (...args: string[]) =>
    spawnSync("git", args, { cwd: root, encoding: "utf8", env: environment });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };

  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  await linkPackage({ home: root, name: "@biomejs/biome" });
  // A junction needs no privilege on Windows; elsewhere the type is ignored.
  symlinkSync(
    join(checkout, "node_modules", "husky"),
    join(root, "node_modules", "husky"),
    "junction",
  );

  for (const path of ["biome.json", ".husky/pre-commit", "hooks/git/check-staged.ts"]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(checkout, path), join(root, path));
  }

  write(".gitignore", "node_modules/\n");
  execFileSync(process.execPath, [join(root, "node_modules", "husky", "bin.js")], {
    cwd: root,
    env: environment,
  });

  return { root, git, write };
};

describe("the git hooks this repository installs", () => {
  it("are installed by bun install, through Husky", () => {
    const manifest = JSON.parse(read("package.json"));

    expect(manifest.devDependencies.husky).toBe("^9.1.7");
    expect(manifest.scripts.prepare).toBe("husky");
    expect(read(".husky/pre-commit")).toBe("bun hooks/git/check-staged.ts\n");
    expect(read(".husky/pre-push")).toBe("bun run verify\n");
  });

  it("refuse a commit whose staged content Biome refuses, and let a clean one through", async () => {
    const { git, write } = await repository();

    write("b.ts", "export const b   =  2\n");
    git("add", ".");

    const refused = git("commit", "-q", "-m", "bad");

    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain("husky - pre-commit script failed");

    write("b.ts", "export const b = 2;\n");
    git("add", ".");

    expect(git("commit", "-q", "-m", "good").status).toBe(0);
  });

  it("are skipped when HUSKY is 0, which is why the Claude hooks refuse it", async () => {
    const { root, write } = await repository();

    write("b.ts", "export const b   =  2\n");
    execFileSync("git", ["add", "."], { cwd: root });

    const skipped = spawnSync("git", ["commit", "-q", "-m", "bad"], {
      cwd: root,
      env: { ...environment, HUSKY: "0" },
    });

    expect(skipped.status).toBe(0);
  });

  // From a worktree, git exports GIT_DIR and GIT_INDEX_FILE to its hooks, and the pre-push hook
  // runs this suite: a test that inherited them would init, configure and commit into the
  // repository being pushed instead of its scratch one.
  it("leave the repository that runs them alone, whatever GIT_ variables they inherit", async () => {
    const { root, git } = await repository();

    git("config", "user.name", "someone else");

    const configuration = () => readFileSync(join(root, ".git", "config"), "utf8");
    const before = configuration();

    const run = spawnSync(
      process.execPath,
      ["test", "hooks/git/check-staged.test.ts", "-t", "nothing is staged"],
      {
        cwd: checkout,
        encoding: "utf8",
        env: {
          ...environment,
          GIT_DIR: join(root, ".git"),
          GIT_INDEX_FILE: join(root, ".git", "index"),
          GIT_WORK_TREE: root,
        },
      },
    );

    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    expect(configuration()).toBe(before);
    expect(git("rev-list", "--all").stdout).toBe("");
  });
});
```

In `tests/action.test.ts`, after `it("installs where GitHub put it, not where the workflow is running", …)`:

```ts
  it("installs without the plugin's git hooks, which an unpacked action has no clone for", async () => {
    const install = (await steps()).find(({ run }) => run?.startsWith("bun install"));

    expect(install?.env).toEqual({ HUSKY: "0" });
  });
```

In `src/commands/init.test.ts`, inside `describe("ccgh init and the repository's checks", …)`,
before `it("installs nothing for a repository without package.json", …)`:

```ts
  it("keeps Husky out of every install it writes, whatever the package manager", async () => {
    const lockfiles: Array<[Record<string, string>, string]> = [
      [{ "bun.lock": "" }, "bun install --frozen-lockfile"],
      [{ "pnpm-lock.yaml": "" }, "pnpm install --frozen-lockfile"],
      [{ "yarn.lock": "" }, "yarn install --frozen-lockfile"],
      [{ "yarn.lock": "", ".yarnrc.yml": "" }, "yarn install --immutable"],
      [{ "package-lock.json": "{}" }, "npm ci"],
      [{}, "npm install"],
    ];

    for (const [files, command] of lockfiles) {
      const written = await validate({ files: { "package.json": "{}", ...files } });

      expect(written, command).toContain(`- run: ${command}\n        env:\n          HUSKY: "0"\n`);

      for (const name of Object.keys(files)) await rm(join(root, name));
    }
  });
```

- [ ] **Run it to verify it fails**

```bash
bun test tests/git-hooks.test.ts tests/action.test.ts src/commands/init.test.ts
```

Expected: FAIL, six tests: the four of `tests/git-hooks.test.ts`, since Husky is not installed
and `.husky/` does not exist, then the action's and init's.

- [ ] **Write the implementation**

Add the dependency without turning the hooks on:

```bash
HUSKY=0 bun add -d husky@^9.1.7
```

In `package.json`, first in `scripts`:

```json
    "prepare": "husky",
```

`.husky/pre-commit`, one line ending with a newline:

```sh
bun hooks/git/check-staged.ts
```

`.husky/pre-push`, one line ending with a newline:

```sh
bun run verify
```

No `--write` anywhere: a commit is refused, never rewritten. Husky writes `.husky/_/` with its
own `.gitignore`, so nothing else is ignored by hand.

In `tests/temporary-directory.ts`, after the loop that sets `TMPDIR`, `TEMP` and `TMP`, and
before the lines task 2 added for `GIT_CONFIG_GLOBAL`, which this loop would otherwise delete:

```ts
// A git hook exports GIT_DIR, GIT_INDEX_FILE and the like, and the pre-push hook runs this suite:
// inherited, they would turn every scratch repository's git into the repository being pushed.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) delete process.env[name];
}
```

In `action.yml`, the install step becomes:

```yaml
    - run: bun install --frozen-lockfile
      shell: bash
      working-directory: ${{ github.action_path }}
      # The plugin's own prepare script installs its git hooks; an unpacked action has no clone
      # to install them in.
      env:
        HUSKY: "0"
```

In `src/commands/init.ts`, before `installSteps`:

```ts
// A repository's prepare script may install git hooks through Husky, which CI has no use for;
// HUSKY=0 is inert where Husky is not used.
const quietInstall = (command: string): string[] => [
  `      - run: ${command}`,
  "        env:",
  '          HUSKY: "0"',
];
```

and in `installSteps`, each install line becomes a call to it, the rest unchanged:

```ts
    return [["      - uses: oven-sh/setup-bun@v2"], quietInstall("bun install --frozen-lockfile")];
      quietInstall("pnpm install --frozen-lockfile"),
      quietInstall("yarn install --immutable"),
      quietInstall("yarn install --frozen-lockfile"),
    return [setupNode({ repository, cache: "npm" }), quietInstall("npm ci")];
  if (manager === "npm") return [setupNode({ repository }), quietInstall("npm install")];
```

`corepack enable` is not an install and keeps its plain line. Regenerate this repository's
workflows from the template:

```bash
bun bin/ccgh init --from ./
```

It adds the two `env` lines under `bun install --frozen-lockfile` in
`.github/workflows/ccgh-validate.yml`, and changes nothing else.

In `README.md`, a new section between *Configuring it* and *Requirements*:

```markdown
## What checks what

Three layers check a change, each reaching whom it can:

- **The Claude hooks** run inside Claude Code, before each tool call. They refuse what the
  workflow forbids, and before a commit they run the commands of `check` in `ccgh.json` on the
  staged files.
- **The git hooks** run for anyone who commits from a clone of this repository, through Husky,
  which `bun install` sets up: before a commit, `bun hooks/git/check-staged.ts` runs Biome on the
  staged content itself, so a partially staged file is judged by what the commit records; before
  a push, `bun run verify`. They belong to this repository, not to the plugin: `ccgh init`
  installs none in a repository that uses ccgh.
- **CI**, the `validate` workflow, runs on every pull request and binds everyone, whatever ran
  or was skipped before.

The pre-commit hook copies the staged files into a temporary directory beside the root
`biome.json` and runs `biome check` there. A nested Biome configuration, or an `extends` that
names another file, is not copied and so not applied; symbolic links and submodules are left
out. Each staged file is read by a git process of its own, so a commit staging hundreds of files
waits a moment longer.

Husky writes `core.hooksPath` into the git configuration every worktree of a clone shares, as a
relative path: a worktree runs the hooks only once its own `bun install` has created `.husky/_`
in it. A client that commits without the shell's PATH, as some IDEs do, fails with
`husky - command not found in PATH`; Husky reads `~/.config/husky/init.sh` before each hook, so
`export PATH="$HOME/.bun/bin:$PATH"` there gives it Bun.

Every install that is not a developer's sets `HUSKY=0`: the action's own, and the install steps
of the workflows `ccgh init` writes, where it is inert unless the repository uses Husky.
```

- [ ] **Run the tests to verify they pass**

```bash
bun test tests/git-hooks.test.ts tests/action.test.ts src/commands/init.test.ts
HUSKY=0 bun run verify
git config --get core.hooksPath
```

Expected: PASS, 73 tests in the three files. Without the loop in `tests/temporary-directory.ts`,
*leave the repository that runs them alone* fails on `rev-list`. The full suite passes, and
`git config --get core.hooksPath` prints nothing and exits 1: the hooks are not turned on yet.

- [ ] **Commit**

```bash
git add package.json bun.lock .husky tests/temporary-directory.ts tests/git-hooks.test.ts action.yml tests/action.test.ts src/commands/init.ts src/commands/init.test.ts .github/workflows/ccgh-validate.yml README.md
git commit -m "Install git hooks that check the staged content and verify before a push"
```
