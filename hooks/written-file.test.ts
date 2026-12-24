import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "../tests/processes";
import { namesOf } from "./written-file";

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

    expect(namesOf({ file, cwd: clone })).toEqual([{ file: slashed(file), directory: worktree }]);
  });

  it("belongs to a worktree kept inside the clone, not to the clone", () => {
    const inside = join(clone, ".claude", "worktrees", "y");

    git({ cwd: clone, args: ["worktree", "add", "-q", inside, "-b", "fix/a/y"] });

    const file = join(inside, "src", "a.ts");

    expect(namesOf({ file, cwd: clone })).toEqual([{ file: slashed(file), directory: inside }]);
  });

  it("is judged from the session's directory when no repository holds it", () => {
    const file = join(root, "elsewhere", "a.md");

    expect(namesOf({ file, cwd: clone })).toEqual([{ file: slashed(file), directory: clone }]);
  });

  it("is found from the session's directory when its path is relative", () => {
    expect(namesOf({ file: "hooks/run.ts", cwd: clone })).toEqual([
      { file: slashed(join(clone, "hooks", "run.ts")), directory: clone },
    ]);
  });

  it("goes by the name given and by the one ccgh.json gives the content directory", async () => {
    await symlink(join(clone, "notes"), join(clone, "linked"), "junction");

    expect(namesOf({ file: join(clone, "linked", spec), cwd: clone })).toEqual([
      { file: slashed(join(clone, "linked", spec)), directory: clone },
      { file: slashed(join(clone, "notes", spec)), directory: clone },
    ]);
  });

  it("goes by its name in each repository when a link leads from one to the other", async () => {
    await symlink(join(worktree, "hooks"), join(clone, "borrowed"), "junction");

    expect(namesOf({ file: join(clone, "borrowed", "run.ts"), cwd: clone })).toEqual([
      { file: slashed(join(clone, "borrowed", "run.ts")), directory: clone },
      { file: slashed(join(worktree, "hooks", "run.ts")), directory: worktree },
    ]);
  });

  it("is content when the content directory is a link out of the repository", async () => {
    await mkdir(join(root, "shared"));
    await symlink(join(root, "shared"), join(clone, "outside"), "junction");
    await symlink(join(root, "shared"), join(clone, "other"), "junction");
    await writeFile(join(clone, "ccgh.json"), '{ "content": "outside" }', "utf8");

    for (const name of ["outside", "other"]) {
      expect(namesOf({ file: join(clone, name, spec), cwd: clone })).toContainEqual({
        file: slashed(join(clone, "outside", spec)),
        directory: clone,
      });
    }
  });

  it("follows the disk on whether other capitals name the same directory", () => {
    const names = namesOf({ file: join(clone, "Notes", spec), cwd: clone }).map(({ file }) => file);

    expect(names.includes(slashed(join(clone, "notes", spec)))).toBe(ignoresCase());
  });

  it("is not content in a directory whose name only starts the same", () => {
    const file = join(clone, "notes-old", spec);

    expect(namesOf({ file, cwd: clone })).toEqual([{ file: slashed(file), directory: clone }]);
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

  it.each([".claude", "skills"])("ask before %s changes when it is a link", async (name) => {
    await mkdir(join(root, "shared"));
    await symlink(join(root, "shared"), join(clone, name), "junction");

    const file = join(clone, name, "a.json");

    expect(await answer({ rule: "require-decision-notice", file, content: "x" })).toBe("asked");
  });

  it("ask before the harness changes through a link of another name", async () => {
    await symlink(join(clone, "hooks"), join(clone, "h"), "junction");

    const file = join(clone, "h", "run.ts");

    expect(await answer({ rule: "require-decision-notice", file, content: "x" })).toBe("asked");
  });

  // Windows lets only an administrator, or a machine in developer mode, link a file.
  it.skipIf(process.platform === "win32")("ask before a CLAUDE.md that is a link", async () => {
    await writeFile(join(clone, "AGENTS.md"), "", "utf8");
    await symlink("AGENTS.md", join(clone, "CLAUDE.md"));

    const file = join(clone, "CLAUDE.md");

    expect(await answer({ rule: "require-decision-notice", file, content: "x" })).toBe("asked");
  });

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
