---
title: Judge a file where it is
order: 1
issue: 276
github:
  state: open
  pr: null
  merged_at: null
  synced_at: 2026-12-24T17:30:19.897Z
---

# Judge a file where it is

A hook that watches `Write` and `Edit` judges the path it is given from the session's directory. From
a session open in the clone, a change to `hooks/` or `.claude/` in a worktree is not asked about, and
a generated field can be written by hand through another name of the content directory. This task
finds, once and at the entry point, the repository that holds the file and the name the disk gives
it. The rules do not change: they receive the path and the repository they always expected.

**Files**

- Create: `hooks/written-file.ts`
- Modify: `hooks/run.ts`
- Test: `hooks/written-file.test.ts`

**Interfaces**

- Consumes: `contentRoot({ from })` and `repositoryRoot({ from })` of `src/project.ts`.
- Produces, in `hooks/written-file.ts`:
  - `type WrittenFile = { file: string; directory: string }`
  - `const onDisk: (path: string) => string`
  - `const writtenFile: (given: { file: string; cwd: string }) => WrittenFile`

- [ ] **Write the failing test**

`hooks/written-file.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "../tests/processes";
import { writtenFile } from "./written-file";

const entry = fileURLToPath(new URL("./run.ts", import.meta.url));
const spec = "a/iterations/2026-01-01-0900-x/spec.md";

let root = "";
let clone = "";
let worktree = "";

const slashed = (path: string) => path.split(sep).join("/");
const put = async (path: string, text = "") => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, "utf8");
};
const git = ({ cwd, args }: { cwd: string; args: string[] }) =>
  expect(
    spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd }).exitCode,
  ).toBe(0);

beforeEach(async () => {
  // macOS keeps its temporary directory behind a link, and the disk's own names are compared here.
  root = realpathSync.native(await mkdtemp(join(tmpdir(), "ccgh-file-")));
  clone = join(root, "clone");
  worktree = join(root, "worktrees", "fix-x");

  await put(join(clone, "ccgh.json"), '{ "content": "notes" }');
  await put(join(clone, "notes", "a", "index.md"));
  await put(join(clone, "hooks", "run.ts"));
  git({ cwd: clone, args: ["init", "-q", "-b", "main"] });
  git({ cwd: clone, args: ["add", "."] });
  git({ cwd: clone, args: ["commit", "-q", "-m", "x"] });
  git({ cwd: clone, args: ["worktree", "add", "-q", worktree, "-b", "fix/a/x"] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const ignoresCase = () => existsSync(join(clone, "NOTES"));

const answer = async ({ rule, file, content }: { rule: string; file: string; content: string }) => {
  const child = spawn(["bun", entry, rule], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });

  child.stdin.write(
    JSON.stringify({ tool_name: "Write", cwd: clone, tool_input: { file_path: file, content } }),
  );
  await child.stdin.end();

  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);

  if (code !== 0) return code === 2 ? "refused" : `exit ${code}`;

  return out.includes('"ask"') ? "asked" : "silent";
};

describe("a file about to be written", () => {
  it("belongs to the repository that holds it, not to the session's", () => {
    const file = join(worktree, "hooks", "new", "x.ts");

    expect(writtenFile({ file, cwd: clone })).toEqual({ file: slashed(file), directory: worktree });
  });

  it("belongs to a worktree kept inside the clone, not to the clone", () => {
    const inside = join(clone, ".claude", "worktrees", "y");

    git({ cwd: clone, args: ["worktree", "add", "-q", inside, "-b", "fix/a/y"] });

    expect(writtenFile({ file: join(inside, "src", "a.ts"), cwd: clone }).directory).toBe(inside);
  });

  it("is judged from the session's directory when no repository holds it", () => {
    const file = join(root, "elsewhere", "a.md");

    expect(writtenFile({ file, cwd: clone })).toEqual({ file: slashed(file), directory: clone });
  });

  it("is found from the session's directory when its path is relative", () => {
    expect(writtenFile({ file: "hooks/run.ts", cwd: clone }).file).toBe(
      slashed(join(clone, "hooks", "run.ts")),
    );
  });

  it("is named as ccgh.json names the content directory, through a link", async () => {
    await symlink(join(clone, "notes"), join(clone, "linked"), "junction");

    expect(writtenFile({ file: join(clone, "linked", spec), cwd: clone }).file).toBe(
      slashed(join(clone, "notes", spec)),
    );
  });

  it("is content when the content directory is a link out of the repository", async () => {
    await mkdir(join(root, "shared"));
    await symlink(join(root, "shared"), join(clone, "outside"), "junction");
    await writeFile(join(clone, "ccgh.json"), '{ "content": "outside" }', "utf8");

    expect(writtenFile({ file: join(clone, "outside", spec), cwd: clone })).toEqual({
      file: slashed(join(clone, "outside", spec)),
      directory: clone,
    });
  });

  it("follows the disk on whether other capitals name the same directory", () => {
    const { file } = writtenFile({ file: join(clone, "Notes", spec), cwd: clone });

    expect(file).toBe(slashed(join(clone, ignoresCase() ? "notes" : "Notes", spec)));
  });

  it("is not content in a directory whose name only starts the same", () => {
    const file = join(clone, "notes-old", spec);

    expect(writtenFile({ file, cwd: clone }).file).toBe(slashed(file));
  });
});

describe("the rules, on a file outside the session's directory", () => {
  const generated = "---\nissue: 12\n---\n";

  it.each(["hooks/run.ts", "hooks/new.ts", ".claude/settings.json", "CLAUDE.md"])(
    "ask before %s changes in a worktree",
    async (path) => {
      const file = join(worktree, ...path.split("/"));

      expect(await answer({ rule: "require-decision-notice", file, content: "x" })).toBe("asked");
    },
  );

  it("stay silent on ordinary code in a worktree kept under .claude", async () => {
    const inside = join(clone, ".claude", "worktrees", "y");

    git({ cwd: clone, args: ["worktree", "add", "-q", inside, "-b", "fix/a/y"] });

    expect(
      await answer({
        rule: "require-decision-notice",
        file: join(inside, "src", "a.ts"),
        content: "x",
      }),
    ).toBe("silent");
  });

  it("refuse a generated field in a worktree and through a link", async () => {
    await symlink(join(worktree, "notes"), join(worktree, "linked"), "junction");

    for (const name of ["notes", "linked", ...(ignoresCase() ? ["Notes"] : [])]) {
      const file = join(worktree, name, ...spec.split("/"));

      expect(
        await answer({ rule: "protect-generated-frontmatter", file, content: generated }),
      ).toBe("refused");
    }
  });

  it("let a file outside every repository be written", async () => {
    const file = join(root, "elsewhere", "a.md");

    for (const rule of ["protect-generated-frontmatter", "enforce-language"]) {
      expect(await answer({ rule, file, content: generated })).toBe("silent");
    }
  });
});
```

- [ ] **Run it to verify it fails**

```bash
bun test hooks/written-file.test.ts
```

Expected: FAIL, `Cannot find module './written-file'`. Once the module below exists and before
`hooks/run.ts` changes, 5 tests still fail: the three harness files other than `CLAUDE.md`, the
worktree under `.claude`, and the generated field.

- [ ] **Write the implementation**

`hooks/written-file.ts`:

```ts
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { contentRoot, repositoryRoot } from "../src/project";

export type WrittenFile = {
  // With forward slashes, named as the disk names it, or as ccgh.json names the content directory.
  file: string;
  // Where the rules ask about the repository: the one that holds the file, or the session's when
  // none does.
  directory: string;
};

const deepestExisting = (path: string): string => {
  let at = path;

  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);

  return at;
};

// One directory answers to several names: other capitals on Windows and macOS, a link, the short
// name Windows keeps. The disk knows the real one. What does not exist yet has only the name given.
export const onDisk = (path: string): string => {
  const existing = deepestExisting(path);

  try {
    return join(realpathSync.native(existing), relative(existing, path));
  } catch {
    return path;
  }
};

const within = ({ directory, path }: { directory: string; path: string }): string | null => {
  const inside = relative(directory, path);

  return inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)
    ? null
    : inside;
};

const repositoryOf = (path: string): string | null => {
  try {
    return repositoryRoot({ from: deepestExisting(dirname(path)) });
  } catch {
    return null;
  }
};

// The session may be open in the clone while the file sits in a worktree beside it: a rule that
// starts from the session's directory judges the wrong repository.
export const writtenFile = ({ file, cwd }: { file: string; cwd: string }): WrittenFile => {
  const given = resolve(cwd, file);
  const real = onDisk(given);
  const spelled = (path: string) => path.split(sep).join("/");

  // The path as given comes first: a content directory may be a link that leads out of the
  // repository, and its files are content all the same.
  for (const repository of [repositoryOf(given), repositoryOf(real)]) {
    if (repository === null) continue;

    const content = contentRoot({ from: repository });
    const inside = within({ directory: onDisk(content), path: real });

    if (inside !== null) return { file: spelled(join(content, inside)), directory: repository };
  }

  return { file: spelled(real), directory: repositoryOf(real) ?? cwd };
};
```

In `hooks/run.ts`, import it after `./shell`:

```ts
import { writtenFile } from "./written-file";
```

End `readInput` with the parsed input, and place the file in a function of its own below it. The
comment about backslashes goes with the code it explained:

```ts
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
};

// The rules compare paths with forward-slash prefixes, from the root of a repository. Here, once,
// the path a tool was given becomes the one they expect, and the repository the one that holds the
// file: left alone, a rule would silently allow what it exists to refuse.
const placed = ({ input, cwd }: { input: HookInput; cwd: string }) => {
  const given = input.tool_input?.file_path;

  if (typeof given !== "string" || given === "") return { input, directory: cwd };

  const { file, directory } = writtenFile({ file: given.replaceAll("\\", "/"), cwd });

  return { input: { ...input, tool_input: { ...input.tool_input, file_path: file } }, directory };
};
```

And start the `try` block with:

```ts
  const read = await readInput();
  const { input, directory: cwd } = placed({ input: read, cwd: read.cwd ?? project() });
  const command = input.tool_input?.command ?? "";
  const directory = commitDirectory({ command, cwd });
```

- [ ] **Run the tests to verify they pass**

```bash
bun test hooks
bun run verify
```

Expected: PASS, 15 tests in `hooks/written-file.test.ts`, none skipped. On macOS, read in the log of
the `verify` workflow that `follows the disk on whether other capitals name the same directory`
passed: it is the proof the specification waits for.

- [ ] **Commit**

```bash
git add hooks/written-file.ts hooks/written-file.test.ts hooks/run.ts
git commit -m "Judge a file in the repository that holds it"
```
