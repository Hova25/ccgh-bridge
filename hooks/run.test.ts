import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "../tests/processes";

const entry = fileURLToPath(new URL("./run.ts", import.meta.url));

const invoke = async (input: unknown) => {
  const child = spawn(["bun", entry], { stdin: "pipe", stderr: "pipe" });

  child.stdin.write(JSON.stringify(input));
  await child.stdin.end();

  return { code: await child.exited, stderr: await new Response(child.stderr).text() };
};

describe("the hook entry point", () => {
  it("refuses with exit 2 and says why", async () => {
    const { code, stderr } = await invoke({
      tool_name: "Write",
      tool_input: {
        file_path: "docs/ccgh-bridge/engine/fixes/a.md",
        content: "---\nissue: 3\n---\n",
      },
    });

    expect(code).toBe(2);
    expect(stderr).not.toBe("");
  });

  it("allows with exit 0 and says nothing", async () => {
    const { code, stderr } = await invoke({
      tool_name: "Write",
      tool_input: { file_path: "a.md", content: "This is an ordinary sentence." },
    });

    expect(code).toBe(0);
    expect(stderr).toBe("");
  });

  it("refuses rather than allows a tool it has no rule for", async () => {
    for (const input of [{}, { tool_name: "NotebookEdit", tool_input: {} }]) {
      const { code, stderr } = await invoke(input);

      expect(code).toBe(2);
      expect(stderr).toContain("no rule for the tool");
    }
  });

  it("refuses rather than allows when the input is not JSON", async () => {
    const child = spawn(["bun", entry], { stdin: "pipe", stderr: "pipe" });

    child.stdin.write("{ not json");
    await child.stdin.end();

    expect(await child.exited).toBe(2);
  });

  it("asks rather than refuses for the rule that asks", async () => {
    const child = spawn(["bun", entry], { stdin: "pipe", stdout: "pipe" });

    child.stdin.write(
      JSON.stringify({ tool_name: "Write", tool_input: { file_path: "CLAUDE.md", content: "x" } }),
    );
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
      // A repository without a commit is judged by the rules of the first commit instead.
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
      tool_name: "Bash",
      cwd: clone,
      tool_input: { command: `cd "${worktree}" && git commit -m x` },
    });
    const intoClone = await invoke({
      tool_name: "Bash",
      cwd: worktree,
      tool_input: { command: `git -C "${clone}" commit -m x` },
    });

    await rm(root, { recursive: true, force: true });

    expect(fromClone.code).toBe(0);
    expect(intoClone.code).toBe(2);
    expect(intoClone.stderr).toContain("while main is checked out");
  });

  it("refuses a commit into a directory that does not exist, saying how to write it", async () => {
    const root = await mkdtemp(join(tmpdir(), "ccgh-run-missing-"));

    for (const [command, missing] of [
      ["mkdir fresh && cd fresh && git init -q && git commit -m x", "fresh"],
      ["cd $dir && git commit -m x", "$dir"],
    ]) {
      const { code, stderr } = await invoke({
        tool_name: "Bash",
        cwd: root,
        tool_input: { command },
      });

      expect(code, command).toBe(2);
      expect(stderr).toContain(join(root, missing as string));
      // One message for both causes, since the hook cannot tell them apart.
      expect(stderr).toContain("write the path literally");
      expect(stderr).toContain("create it in a command of its own first");
      expect(stderr).not.toContain("ENOENT");
    }
  });

  it("speaks of a commit's directory only when the call commits", async () => {
    const gone = join(tmpdir(), "ccgh-run-no-such-directory");

    for (const input of [
      { tool_name: "Bash", cwd: gone, tool_input: { command: "git status" } },
      {
        tool_name: "Write",
        cwd: gone,
        tool_input: { file_path: "a.md", content: "An ordinary sentence." },
      },
    ]) {
      expect((await invoke(input)).stderr).not.toContain("Refusing to judge a commit");
    }
  });

  it("reads a Windows path the way it reads any other", async () => {
    const { code } = await invoke({
      tool_name: "Write",
      tool_input: {
        file_path: "C:\\repo\\docs\\ccgh-bridge\\engine\\fixes\\a.md",
        content: "---\nissue: 3\n---\n",
      },
    });

    expect(code).toBe(2);
  });
});

describe("the hook entry point, broken", () => {
  it("refuses and gives the way out when its own code cannot be loaded", async () => {
    const alone = await mkdtemp(join(tmpdir(), "ccgh-broken-"));
    const copy = join(alone, "hooks", "run.ts");

    // All the entry point needs to say why it failed, and nothing of what it needs to judge.
    await mkdir(join(alone, "hooks"));
    await mkdir(join(alone, "src"));
    await copyFile(entry, copy);
    await copyFile(join(entry, "..", "..", "src", "errors.ts"), join(alone, "src", "errors.ts"));

    const child = spawn(["bun", copy], { stdin: "pipe", stderr: "pipe" });

    child.stdin.write("{}");
    await child.stdin.end();

    const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);

    await rm(alone, { recursive: true, force: true });

    expect(code).toBe(2);
    expect(stderr).toContain("hook failed: ");
    expect(stderr).toMatch(new RegExp(`\`bun install\` in .*${basename(alone)}`));
    expect(stderr).toContain("claude plugin disable ccgh@ccgh-bridge");
  });
});
