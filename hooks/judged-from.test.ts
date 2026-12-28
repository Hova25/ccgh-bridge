import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "../tests/processes";

const entry = fileURLToPath(new URL("./run.ts", import.meta.url));

let root: string;
let clone: string;
let unreadable: string;
let onFix: string;
let gone: string;
let emptied: string;

const repository = ({ name, settings }: { name: string; settings: string }): string => {
  const directory = join(root, name);

  mkdirSync(directory);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: directory });
  writeFileSync(join(directory, "ccgh.json"), settings);

  return directory;
};

// The hook as Claude Code starts it: the directory of the call in the input, the one the session
// was opened in as CLAUDE_PROJECT_DIR. Every command here is only text handed to it.
const judged = async ({
  from,
  session = clone,
  tool = "Bash",
  ...input
}: {
  from: string;
  session?: string;
  tool?: string;
  command?: string;
  file_path?: string;
  content?: string;
}) => {
  const child = spawn(["bun", entry], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: session },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });

  child.stdin.write(JSON.stringify({ tool_name: tool, cwd: from, tool_input: input }));
  await child.stdin.end();

  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  return { code, stdout, stderr };
};

const allowed = { code: 0, stdout: "", stderr: "" };

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ccgh-judged-from-"));
  clone = repository({ name: "clone", settings: "{}" });
  unreadable = repository({ name: "unreadable", settings: "{ not json" });
  // A repository where a commit is allowed, so that only its directory can have it refused.
  onFix = repository({ name: "on-fix", settings: "{}" });
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "i"],
    { cwd: onFix },
  );
  execFileSync("git", ["switch", "-qc", "fix/plugin/x"], { cwd: onFix });
  gone = join(root, "gone");
  // What Windows leaves of a worktree removed under a running session, and as much a directory
  // that never was a repository.
  emptied = join(root, "emptied");
  mkdirSync(emptied);
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe.each([
  ["that is gone", () => gone],
  ["in no repository", () => emptied],
])("a call from a directory %s", (_, at) => {
  it("is allowed what the session's repository allows", async () => {
    expect(await judged({ from: at(), command: "ls" })).toEqual(allowed);
    expect(await judged({ from: at(), command: `cd "${clone}"` })).toEqual(allowed);
    expect(await judged({ from: at(), tool: "PowerShell", command: "Get-ChildItem" })).toEqual(
      allowed,
    );
  });

  it("is refused what the session's repository refuses", async () => {
    const written = await judged({
      from: at(),
      command: `echo x > ${clone.replaceAll("\\", "/")}/docs/ccgh-bridge/a.md`,
    });
    const skipped = await judged({ from: at(), command: "git push --no-verify" });

    expect(written.code).toBe(2);
    expect(written.stderr).toContain("Refusing to write into the content tree");
    expect(skipped.code).toBe(2);
    expect(skipped.stderr).not.toContain("hook failed");
  });

  it("is asked what the session's repository asks", async () => {
    const { code, stdout } = await judged({ from: at(), command: "rm a.test.ts" });

    expect(code).toBe(0);
    expect(JSON.parse(stdout).hookSpecificOutput.permissionDecision).toBe("ask");
  });

  it("may write a file no repository holds, judged like any other", async () => {
    const file = join(at(), "notes.md");

    expect(
      await judged({ from: at(), tool: "Write", file_path: file, content: "Ordinary." }),
    ).toEqual(allowed);
  });

  it("is refused when the session's repository cannot be judged", async () => {
    const { code, stderr } = await judged({ from: at(), session: unreadable, command: "ls" });

    expect(code).toBe(2);
    expect(stderr).toContain("hook failed in");
  });

  it("never commits, even when the session's repository would allow it", async () => {
    expect((await judged({ from: onFix, session: onFix, command: "git commit -m x" })).code).toBe(
      0,
    );

    for (const command of ["git commit -m x", "ls && git commit -m x"]) {
      expect((await judged({ from: at(), session: onFix, command })).code, command).toBe(2);
    }
  });
});

describe("a call no repository can judge", () => {
  it("is refused, saying what may have happened and what to do", async () => {
    const { code, stderr } = await judged({ from: gone, session: emptied, command: "ls" });

    expect(code).toBe(2);
    expect(stderr).toBe(
      `ccgh found no repository in \`${gone}\`, nor in the directory this session was opened in. One of them may have been deleted. Open a new Claude Code session in the clone.\n`,
    );
  });

  it("shows the name of the directory as it is, whatever it holds", async () => {
    const { stderr } = await judged({
      from: join(root, "a\u202Eb"),
      session: emptied,
      command: "ls",
    });

    expect(stderr).toContain("a\\u{202e}b");
    expect(stderr).not.toContain("\u202E");
  });

  it("is still allowed to write a file a repository holds", async () => {
    expect(
      await judged({
        from: gone,
        session: emptied,
        tool: "Write",
        file_path: join(clone, "a.md"),
        content: "Ordinary.",
      }),
    ).toEqual(allowed);
  });
});

describe("a call from a directory in a repository", () => {
  it("is judged there, not from the session's", async () => {
    const { code, stderr } = await judged({ from: unreadable, command: "ls" });

    expect(code).toBe(2);
    expect(stderr).toContain("hook failed in");
  });

  it("is judged there too when the directory itself is gone", async () => {
    expect(await judged({ from: join(clone, "gone"), session: unreadable, command: "ls" })).toEqual(
      allowed,
    );
  });
});
