import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "../tests/processes";
import { judgedFrom } from "./judged-from";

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
  env = process.env,
  ...input
}: {
  from: string;
  session?: string;
  tool?: string;
  env?: Record<string, string | undefined>;
  command?: string;
  file_path?: string;
  content?: string;
}) => {
  const child = spawn([process.execPath, entry], {
    cwd: root,
    env: { ...env, CLAUDE_PROJECT_DIR: session },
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

describe("a directory git cannot answer for", () => {
  const failing = (stderr: string) => () => {
    throw Object.assign(new Error(`Command failed: git\n${stderr}`), { status: 128, stderr });
  };

  it("is refused, not judged from the session's, when git is missing", async () => {
    const without = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH"),
    );

    const { code, stderr } = await judged({
      from: emptied,
      env: { ...without, PATH: emptied },
      command: "ls",
    });

    expect(code).toBe(2);
    expect(stderr).toContain("hook failed");
  });

  it("is not judged from the session's when git fails for any other reason", () => {
    for (const said of [
      "fatal: detected dubious ownership in repository at 'x'",
      "fatal: gitfile does not point to a valid repository: x/.git",
      "fatal: Unable to read current working directory: Permission denied",
      "",
    ]) {
      expect(
        () => judgedFrom({ directory: emptied, session: clone, ask: failing(said) }),
        said,
      ).toThrow("Command failed");
    }
  });

  it("is judged from the session's when git says there is no repository, wherever it stopped", () => {
    for (const said of [
      "fatal: not a git repository (or any of the parent directories): .git\n",
      "fatal: not a git repository (or any parent up to mount point /mnt)\nStopping at filesystem boundary (GIT_DISCOVERY_ACROSS_FILESYSTEM not set).\n",
    ]) {
      expect(judgedFrom({ directory: emptied, session: clone, ask: failing(said) })).toBe(clone);
    }
  });

  it("is refused where git sees a repository the rules cannot read", async () => {
    const bare = join(root, "bare.git");

    execFileSync("git", ["init", "-q", "--bare", bare]);

    const { code, stderr } = await judged({ from: bare, command: "ls" });

    expect(code).toBe(2);
    expect(stderr).toContain("hook failed in");
  });

  it("is refused when the disk does not say whether it is there", () => {
    expect(() => judgedFrom({ directory: `${root}/a\0b`, session: clone })).toThrow();
  });

  it("needs no answer from git once it is gone", () => {
    expect(judgedFrom({ directory: gone, session: clone, ask: failing("") })).toBe(clone);
  });
});

// git says "not a git repository" of one whose HEAD is lost, in the very words it has for a directory
// that never was one.
describe("a damaged repository", () => {
  it("is judged by its own settings, and refused its commits", async () => {
    const damaged = repository({ name: "damaged", settings: '{ "content": "notes" }' });

    rmSync(join(damaged, ".git", "HEAD"));

    const written = await judged({ from: damaged, command: "echo x > notes/a.md" });
    const commit = await judged({ from: damaged, session: onFix, command: "git commit -m x" });

    expect(written.code).toBe(2);
    expect(written.stderr).toContain("Refusing to write into the content tree");
    expect(commit.code).toBe(2);
    expect(commit.stderr).toContain("hook failed in");
  });
});
