import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "../tests/processes";

const entry = fileURLToPath(new URL("./run.ts", import.meta.url));

const invoke = async ({ rule, input }: { rule: string; input: unknown }) => {
  const child = spawn(["bun", entry, rule], { stdin: "pipe", stderr: "pipe" });

  child.stdin.write(JSON.stringify(input));
  await child.stdin.end();

  return { code: await child.exited, stderr: await new Response(child.stderr).text() };
};

describe("the hook entry point", () => {
  it("refuses with exit 2 and says why", async () => {
    const { code, stderr } = await invoke({
      rule: "protect-generated-frontmatter",
      input: {
        tool_input: {
          file_path: "docs/ccgh-bridge/engine/fixes/a.md",
          content: "---\nissue: 3\n---\n",
        },
      },
    });

    expect(code).toBe(2);
    expect(stderr).not.toBe("");
  });

  it("allows with exit 0 and says nothing", async () => {
    const { code, stderr } = await invoke({
      rule: "enforce-language",
      input: { tool_input: { file_path: "a.md", content: "This is an ordinary sentence." } },
    });

    expect(code).toBe(0);
    expect(stderr).toBe("");
  });

  it("refuses rather than allows when the rule name is unknown", async () => {
    const { code } = await invoke({ rule: "no-such-rule", input: {} });

    expect(code).toBe(2);
  });

  it("refuses rather than allows when the input is not JSON", async () => {
    const child = spawn(["bun", entry, "protect-main-branch"], {
      stdin: "pipe",
      stderr: "pipe",
    });

    child.stdin.write("{ not json");
    await child.stdin.end();

    expect(await child.exited).toBe(2);
  });

  it("asks rather than refuses for the rule that asks", async () => {
    const child = spawn(["bun", entry, "require-decision-notice"], {
      stdin: "pipe",
      stdout: "pipe",
    });

    child.stdin.write(JSON.stringify({ tool_input: { file_path: "CLAUDE.md", content: "x" } }));
    await child.stdin.end();

    const written = JSON.parse(await new Response(child.stdout).text());

    expect(await child.exited).toBe(0);
    expect(written.hookSpecificOutput.permissionDecision).toBe("ask");
  });

  it("judges the branch of the directory a cd leads the commit into", async () => {
    const root = await mkdtemp(join(tmpdir(), "ccgh-hook-"));
    const repository = async ({ name, branch }: { name: string; branch: string }) => {
      const directory = join(root, name);

      await mkdir(directory);
      execFileSync("git", ["init", "-q", "-b", branch], { cwd: directory });
      // An unborn branch has no HEAD to name, and the hook refuses what it cannot read.
      execFileSync(
        "git",
        ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "i"],
        { cwd: directory },
      );

      return directory;
    };

    const clone = await repository({ name: "clone", branch: "main" });
    const worktree = await repository({ name: "fix", branch: "fix/plugin/x" });

    const fromClone = await invoke({
      rule: "protect-main-branch",
      input: { cwd: clone, tool_input: { command: `cd "${worktree}" && git commit -m x` } },
    });
    const intoClone = await invoke({
      rule: "protect-main-branch",
      input: { cwd: worktree, tool_input: { command: `git -C "${clone}" commit -m x` } },
    });

    await rm(root, { recursive: true, force: true });

    expect(fromClone.code).toBe(0);
    expect(intoClone.code).toBe(2);
  });

  it("refuses a commit into a directory that does not exist, saying how to write it", async () => {
    const root = await mkdtemp(join(tmpdir(), "ccgh-run-missing-"));

    for (const [command, missing] of [
      ["mkdir fresh && cd fresh && git init -q && git commit -m x", "fresh"],
      ["cd $dir && git commit -m x", "$dir"],
    ]) {
      for (const rule of ["protect-main-branch", "check-staged-files", "require-a-home"]) {
        const { code, stderr } = await invoke({
          rule,
          input: { cwd: root, tool_input: { command } },
        });

        expect(code, `${rule}: ${command}`).toBe(2);
        expect(stderr).toContain(join(root, missing as string));
        // One message for both causes, since the hook cannot tell them apart.
        expect(stderr).toContain("write the path literally");
        expect(stderr).toContain("create it in a command of its own first");
        expect(stderr).not.toContain("ENOENT");
      }
    }
  });

  it("leaves a tool call that commits nothing alone, wherever the session stands", async () => {
    const gone = join(tmpdir(), "ccgh-run-no-such-directory");

    for (const input of [
      { cwd: gone, tool_input: { command: "git status" } },
      { cwd: gone, tool_input: { file_path: "a.md", content: "An ordinary sentence." } },
    ]) {
      expect((await invoke({ rule: "protect-main-branch", input })).code).toBe(0);
    }
  });

  it("reads a Windows path the way it reads any other", async () => {
    const { code } = await invoke({
      rule: "protect-generated-frontmatter",
      input: {
        tool_input: {
          file_path: "C:\\repo\\docs\\ccgh-bridge\\engine\\fixes\\a.md",
          content: "---\nissue: 3\n---\n",
        },
      },
    });

    expect(code).toBe(2);
  });
});
