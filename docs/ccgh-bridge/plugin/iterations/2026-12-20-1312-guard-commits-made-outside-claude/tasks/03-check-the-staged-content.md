---
title: Check the staged content
order: 3
issue: 209
github:
  state: closed
  pr: 217
  merged_at: 2026-12-20T19:47:23Z
  synced_at: 2026-12-20T21:15:42.457Z
---

# Check the staged content

`hooks/git/check-staged.ts` is the command the git pre-commit hook will run (task 4): Biome on
exactly what the commit records, not on the working-tree copy, so a partially staged file is
judged by its staged half. Biome's own `--stdin-file-path` cannot do it: in stdin mode `check`
exits 1 on every input, well formatted or not, and with `--write` a lint error that has no safe
fix passes in silence. So the script writes each staged regular file's blob into a temporary
directory, beside a copy of the root `biome.json` (unless that file is itself staged, in which case
the staged one is the configuration), and runs a real `biome check` there. Symbolic links and
submodules are left out, since their blob is a path or a commit; names travel NUL-separated and
as arguments, never through a shell; the paths go to Biome in batches that stay under Windows'
command-line limit; the directory is removed whatever happens. Its limits: a nested
configuration or an `extends` naming another file is not copied. Tested on real repositories with
the checkout's Biome linked in, on Windows here and on Linux in CI; macOS is not tested.

**Files**

- Create: `hooks/git/check-staged.ts`
- Test: `hooks/git/check-staged.test.ts`

**Interfaces**

- Consumes: `linkPackage({ home, name })` from `tests/host.ts`, which links the checkout's
  `node_modules/@biomejs/biome` into a test repository.
- Produces, in `hooks/git/check-staged.ts`:
  - the script itself, run as `bun hooks/git/check-staged.ts` from anywhere in a repository; it
    exits 0 when the staged content passes or nothing is staged, non-zero otherwise.
  - `const checkStaged: (input: { directory: string }) => number`
  - `const stagedRegularFiles: (raw: string) => string[]`, the paths of
    `git diff --cached --raw -z` entries whose new mode is `100644` or `100755`.
  - `const batches: (input: { paths: string[]; budget: number }) => string[][]`

- [ ] **Write the failing test**

`hooks/git/check-staged.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { linkPackage } from "../../tests/host";
import { batches, stagedRegularFiles } from "./check-staged";

const script = fileURLToPath(new URL("./check-staged.ts", import.meta.url));
const configuration = fileURLToPath(new URL("../../biome.json", import.meta.url));

const good = "export const b = 2;\n";
const badFormat = "export const b   =  2\n";
const badLint = "export interface A {\n  a: string;\n}\n";

const repository = async () => {
  const root = mkdtempSync(join(tmpdir(), "ccgh-check-staged-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };

  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  await linkPackage({ home: root, name: "@biomejs/biome" });
  copyFileSync(configuration, join(root, "biome.json"));
  write(".gitignore", "node_modules/\n");
  write("kept.ts", "export const kept = 1;\n");
  git("add", ".");
  git("commit", "-q", "-m", "base");

  const check = () => {
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });

    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  return { root, git, write, check };
};

describe("checking the staged content", () => {
  it("passes a staged file Biome accepts and refuses one it does not", async () => {
    for (const [text, status] of [
      [good, 0],
      [badFormat, 1],
      [badLint, 1],
    ] as const) {
      const { git, write, check } = await repository();

      write("b.ts", text);
      git("add", "b.ts");

      expect(check().status, text).toBe(status);
    }
  });

  it("judges the staged copy of a partially staged file, not the working tree's", async () => {
    const refused = await repository();

    refused.write("b.ts", badFormat);
    refused.git("add", "b.ts");
    refused.write("b.ts", good);
    expect(refused.check().status).toBe(1);

    const passed = await repository();

    passed.write("b.ts", good);
    passed.git("add", "b.ts");
    passed.write("b.ts", badFormat);
    expect(passed.check().status).toBe(0);
  });

  it("checks a new file, and passes a commit that only deletes one", async () => {
    const added = await repository();

    added.write("deep/new.ts", badFormat);
    added.git("add", "deep/new.ts");
    expect(added.check().status).toBe(1);

    const deleted = await repository();

    deleted.git("rm", "-q", "kept.ts");
    expect(deleted.check().status).toBe(0);
  });

  it("keeps a name with spaces whole", async () => {
    for (const [text, status] of [
      [badFormat, 1],
      [good, 0],
    ] as const) {
      const { git, write, check } = await repository();

      write("dir with space/b c.ts", text);
      git("add", ".");

      expect(check().status, text).toBe(status);
    }
  });

  it("leaves to Biome the files biome.json excludes or Biome does not handle", async () => {
    const { git, write, check } = await repository();

    write("bun.lock", "{ bad\n");
    write("notes.md", "# Notes\n");
    write("action.yml", "a:   1\n");
    git("add", ".");

    expect(check().status).toBe(0);
  });

  it("reads the blob's own line endings, whatever core.autocrlf says", async () => {
    const { git, write, check } = await repository();

    git("config", "core.autocrlf", "true");
    write("b.ts", good);
    git("add", "b.ts");
    // The copy a checkout leaves on disk under autocrlf, which Biome refuses: only the blob is read.
    write("b.ts", good.replaceAll("\n", "\r\n"));

    expect(check().status).toBe(0);
  });

  it("uses the staged biome.json rather than the working tree's", async () => {
    const { root, git, write, check } = await repository();
    const tabs = `{ "formatter": { "indentStyle": "tab" } }\n`;

    write("biome.json", tabs);
    git("add", "biome.json");
    write("b.ts", "export const f = () => {\n\treturn 1;\n};\n");
    git("add", "b.ts");
    copyFileSync(configuration, join(root, "biome.json"));

    expect(check().status).toBe(0);
  });

  it("leaves out symbolic links and submodules, whose blob is a path or a commit", async () => {
    const { root, git, check } = await repository();
    const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], {
      cwd: root,
      input: badFormat,
      encoding: "utf8",
    }).trim();

    git("update-index", "--add", "--cacheinfo", `120000,${blob},link.ts`);
    git("update-index", "--add", "--cacheinfo", `160000,${git("rev-parse", "HEAD")},module`);

    expect(check().status).toBe(0);
  });

  it("checks the first commit of a repository, which has no HEAD yet", async () => {
    const { git, write, check } = await repository();

    git("update-ref", "-d", "HEAD");
    write("b.ts", badFormat);
    git("add", "b.ts");

    expect(check().status).toBe(1);
  });

  it("runs no Biome when nothing is staged", async () => {
    const { check } = await repository();

    expect(check()).toEqual({ status: 0, output: "" });
  });

  it("refuses, naming the cure, when Biome is not installed", async () => {
    const { root, git, write, check } = await repository();

    write("b.ts", good);
    git("add", "b.ts");
    // rmSync removes the junction without entering it, so the checkout's Biome stays.
    rmSync(join(root, "node_modules"), { recursive: true, force: true });

    const result = check();

    expect(result.status).toBe(1);
    expect(result.output).toContain("run bun install");
  });

  it("removes its copy of the staged files", async () => {
    const { git, write, check } = await repository();
    const before = readdirSync(tmpdir()).filter((name) => name.startsWith("ccgh-staged-"));

    write("b.ts", badFormat);
    git("add", "b.ts");
    check();

    expect(readdirSync(tmpdir()).filter((name) => name.startsWith("ccgh-staged-"))).toEqual(before);
  });
});

describe("stagedRegularFiles", () => {
  it("keeps the regular files of git's raw listing, executable or not", () => {
    const raw = [
      ":000000 100644 0000000 1111111 A",
      "a b.ts",
      ":100644 100755 1111111 2222222 M",
      "run.ts",
      ":000000 120000 0000000 3333333 A",
      "link.ts",
      ":000000 160000 0000000 4444444 A",
      "module",
      "",
    ].join("\0");

    expect(stagedRegularFiles(raw)).toEqual(["a b.ts", "run.ts"]);
  });

  it("is empty for an empty listing", () => {
    expect(stagedRegularFiles("")).toEqual([]);
  });
});

describe("batches", () => {
  it("splits the paths so that no batch exceeds the budget", () => {
    expect(batches({ paths: ["aaaa", "bbbb", "cc", "dddddddddd"], budget: 10 })).toEqual([
      ["aaaa", "bbbb"],
      ["cc"],
      ["dddddddddd"],
    ]);
  });

  it("keeps every path, in order", () => {
    const paths = Array.from({ length: 50 }, (_, index) => `src/file-${index}.ts`);

    expect(batches({ paths, budget: 100 }).flat()).toEqual(paths);
  });
});
```

The repositories' names start with `ccgh-check-staged-` and the script's copies with
`ccgh-staged-`, so the last test sees the copies only. Both live in the run's own temporary
directory, which the test preload `tests/temporary-directory.ts` removes.

- [ ] **Run it to verify it fails**

```bash
bun test hooks/git/check-staged.test.ts
```

Expected: FAIL, `hooks/git/check-staged.ts` does not exist.

- [ ] **Write the implementation**

`hooks/git/check-staged.ts`:

```ts
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const regularFile = new Set(["100644", "100755"]);
const configurations = ["biome.json", "biome.jsonc"];
// Well below the 32,767 characters Windows allows a command line, whatever the path lengths.
const argumentBudget = 8000;

const gitIn =
  (root: string) =>
  (args: string[]): Buffer =>
    execFileSync("git", args, { cwd: root, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });

// `--raw -z` gives ":<old mode> <new mode> <old id> <new id> <status>" then the path, each ended
// by a NUL. Renames are listed as an addition, so every entry carries exactly one path.
export const stagedRegularFiles = (raw: string): string[] => {
  const fields = raw.split("\0");
  const files: string[] = [];

  for (let index = 0; index + 1 < fields.length; index += 2) {
    const [, mode = ""] = (fields[index] ?? "").slice(1).split(" ");
    const path = fields[index + 1] ?? "";

    if (regularFile.has(mode) && path) files.push(path);
  }

  return files;
};

export const batches = ({ paths, budget }: { paths: string[]; budget: number }): string[][] =>
  paths.reduce<string[][]>((groups, path) => {
    const last = groups.at(-1);
    const used = last?.reduce((total, entry) => total + entry.length + 1, 0) ?? budget;

    if (last && used + path.length + 1 <= budget) last.push(path);
    else groups.push([path]);

    return groups;
  }, []);

export const checkStaged = ({ directory }: { directory: string }): number => {
  const root = gitIn(directory)(["rev-parse", "--show-toplevel"]).toString("utf8").trim();
  const git = gitIn(root);
  const staged = stagedRegularFiles(
    git(["diff", "--cached", "--raw", "-z", "--no-renames", "--diff-filter=ACMT"]).toString("utf8"),
  );

  if (staged.length === 0) return 0;

  const biome = join(root, "node_modules", "@biomejs", "biome", "bin", "biome");

  if (!existsSync(biome)) {
    console.error(`Biome is not installed in ${join(root, "node_modules")}: run bun install.`);
    return 1;
  }

  const copy = mkdtempSync(join(tmpdir(), "ccgh-staged-"));

  try {
    for (const path of staged) {
      mkdirSync(dirname(join(copy, path)), { recursive: true });
      writeFileSync(join(copy, path), git(["cat-file", "blob", `:${path}`]));
    }

    // A staged configuration is the one the commit records, so it is not replaced.
    for (const name of configurations) {
      if (!staged.includes(name) && existsSync(join(root, name))) {
        copyFileSync(join(root, name), join(copy, name));
      }
    }

    let status = 0;

    for (const paths of batches({ paths: staged, budget: argumentBudget })) {
      const result = spawnSync(
        process.execPath,
        [biome, "check", "--no-errors-on-unmatched", "--files-ignore-unknown=true", ...paths],
        { cwd: copy, stdio: "inherit" },
      );

      if (result.status !== 0) status = result.status ?? 1;
    }

    return status;
  } finally {
    rmSync(copy, { recursive: true, force: true, maxRetries: 3 });
  }
};

if (import.meta.main) process.exitCode = checkStaged({ directory: process.cwd() });
```

A blob git cannot read makes `execFileSync` throw: the script then exits non-zero with git's
error, after the `finally` has removed the copy, so a commit is never let through unchecked.

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks/git/check-staged.test.ts
bun run verify
```

Expected: PASS, 16 tests. Each mutation of the guards fails a test: copying the working tree's
`biome.json` over a staged one fails *uses the staged biome.json*, dropping the mode check
fails *leaves out symbolic links and submodules*, and copying the working tree's files instead of
the blobs fails *reads the blob's own line endings* among others.

- [ ] **Commit**

```bash
git add hooks/git/check-staged.ts hooks/git/check-staged.test.ts
git commit -m "Check the staged content with Biome"
```
