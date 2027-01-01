import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "../tests/processes";
import { shell } from "./shell";

const entry = fileURLToPath(new URL("./run.ts", import.meta.url));

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ccgh-first-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const git = ({ at, args }: { at: string; args: string[] }) => {
  const { exitCode, stderr } = spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args],
    { cwd: at },
  );

  expect(exitCode, stderr.toString()).toBe(0);
};

const stage = async ({ at, files }: { at: string; files: Record<string, string> }) => {
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(at, file)), { recursive: true });
    await writeFile(join(at, file), text, "utf8");
  }

  git({ at, args: ["add", "--", ...Object.keys(files)] });
};

const repository = async ({
  branch,
  files = { "a.ts": "x\n" },
}: {
  branch: string;
  files?: Record<string, string>;
}) => {
  const at = join(root, "repository");

  await mkdir(at);
  git({ at, args: ["init", "-q", "-b", branch] });
  await stage({ at, files });

  return at;
};

const record = (at: string) =>
  git({ at, args: ["commit", "-q", "--allow-empty", "--no-gpg-sign", "-m", "one"] });

const judged = ({
  at,
  command = "git commit -m first",
  tool = "Bash",
  mode = "default",
}: {
  at: string;
  command?: string;
  tool?: string;
  mode?: string;
}): { verdict: "allow" | "ask" | "refuse"; reason: string } => {
  const input = { tool_name: tool, cwd: at, permission_mode: mode, tool_input: { command } };
  const { exitCode, stdout, stderr } = spawnSync(["bun", entry], {
    cwd: at,
    stdin: new TextEncoder().encode(JSON.stringify(input)),
  });

  if (exitCode === 2) return { verdict: "refuse", reason: stderr.toString() };

  expect(exitCode).toBe(0);

  const said = stdout.toString();

  if (said === "") return { verdict: "allow", reason: "" };

  const { permissionDecision, permissionDecisionReason } = JSON.parse(said).hookSpecificOutput;

  expect(permissionDecision).toBe("ask");

  return { verdict: "ask", reason: permissionDecisionReason };
};

describe("the first commit of a repository", () => {
  it.each(["main", "master", "trunk"])(
    "is put to the human on %s, with its files",
    async (branch) => {
      const at = await repository({ branch, files: { "README.md": "x", "src/a.ts": "x" } });

      expect(judged({ at })).toEqual({
        verdict: "ask",
        reason: [
          `This is the first commit of this repository, on ${branch}. No pull request will show it.`,
          "It records 2 files:",
          "  README.md",
          "  src/a.ts",
          "Confirm it before it happens.",
        ].join("\n"),
      });
    },
  );

  it("is put to the human when it holds only content", async () => {
    const files = { "ccgh.json": '{"content":"docs/x"}', "docs/x/a/index.md": "x" };

    expect(judged({ at: await repository({ branch: "main", files }) }).verdict).toBe("ask");
  });

  it("is put to the human in the clone of an empty repository", async () => {
    const at = join(root, "clone");

    git({ at: root, args: ["init", "-q", "--bare", "-b", "main", "empty.git"] });
    git({ at: root, args: ["clone", "-q", "empty.git", "clone"] });
    await stage({ at, files: { "a.ts": "x" } });

    expect(judged({ at }).verdict).toBe("ask");
  });

  it("is put to the human whichever shell writes it", async () => {
    const at = await repository({ branch: "main" });

    expect(judged({ at, tool: "PowerShell" }).verdict).toBe("ask");
    expect(judged({ at: root, command: `git -C "${at}" commit -m x` }).verdict).toBe("ask");
  });

  it("is put to the human on the base ccgh.json names", async () => {
    const at = await repository({ branch: "trunk", files: { "ccgh.json": '{"base":"trunk"}' } });

    expect(judged({ at }).verdict).toBe("ask");
  });

  it.each([
    { holding: "code", file: "a.ts" },
    { holding: "only content", file: "docs/x/a/index.md" },
  ])("is refused on another branch than that base, holding $holding", async ({ file }) => {
    const at = await repository({ branch: "main", files: { [file]: "x" } });

    await writeFile(join(at, "ccgh.json"), '{"base":"trunk","content":"docs/x"}', "utf8");

    const { verdict, reason } = judged({ at });

    expect(verdict).toBe("refuse");
    expect(reason).toContain('on main: its base branch is trunk ("base" in ccgh.json)');
    expect(reason).toContain("git branch -m trunk");

    // What the refusal says to do is what makes the commit possible, with the same files staged.
    git({ at, args: ["branch", "-m", "trunk"] });

    expect(judged({ at }).verdict).toBe("ask");
  });

  it.each([
    "git add -A && git commit -m x",
    "git commit -m one && git commit --allow-empty -m two",
    "git commit -a -m x",
    "git commit -m x -- a.ts",
  ])("is refused when what it records cannot be shown: %s", async (command) => {
    const { verdict, reason } = judged({ at: await repository({ branch: "main" }), command });

    expect(verdict).toBe("refuse");
    expect(reason).toContain("what this command records cannot be shown");
  });

  it("is refused in bypassPermissions mode, saying how to make it", async () => {
    const { verdict, reason } = judged({
      at: await repository({ branch: "main" }),
      mode: "bypassPermissions",
    });

    expect(verdict).toBe("refuse");
    expect(reason).toContain("bypassPermissions");
    expect(reason).toContain("run it in their own terminal, or leave this mode");
  });

  it("is refused rather than asked when another rule refuses it", async () => {
    const at = await repository({ branch: "main" });
    const { verdict, reason } = judged({ at, command: "git commit -n -m x" });

    expect(verdict).toBe("refuse");
    expect(reason).toContain("--no-verify");
  });
});

describe("a commit that is not the first", () => {
  it("is refused on the base, as soon as there is one", async () => {
    const at = await repository({ branch: "main" });

    record(at);
    await stage({ at, files: { "b.ts": "x" } });

    for (const mode of ["default", "bypassPermissions"]) {
      const { verdict, reason } = judged({ at, mode });

      expect(verdict).toBe("refuse");
      expect(reason).toStartWith("Refusing to commit while main is checked out.");
    }
  });

  it("is refused on a base not born yet, when another branch holds commits", async () => {
    const at = await repository({ branch: "old" });

    record(at);
    git({ at, args: ["symbolic-ref", "HEAD", "refs/heads/main"] });

    const { verdict, reason } = judged({ at });

    expect(verdict).toBe("refuse");
    expect(reason).toStartWith("Refusing to commit while main is checked out.");
  });

  it("is refused on a base not born yet, when only the remote holds commits", async () => {
    const at = await repository({ branch: "old" });

    record(at);
    git({ at: root, args: ["init", "-q", "-b", "main", "fresh"] });

    const fresh = join(root, "fresh");

    git({ at: fresh, args: ["fetch", "-q", at, "old:refs/remotes/origin/old"] });
    await stage({ at: fresh, files: { "a.ts": "x" } });

    expect(judged({ at: fresh }).verdict).toBe("refuse");
  });

  it("is judged on a detached HEAD as before", async () => {
    const files = { "ccgh.json": '{"content":"docs/x"}' };
    const at = await repository({ branch: "main", files });

    record(at);
    git({ at, args: ["checkout", "-q", "--detach"] });
    await stage({ at, files: { "docs/x/a/index.md": "x" } });

    const command = `git commit -m "docs(a): say what the domain owns" -m "Nothing said it."`;

    expect(judged({ at, command }).verdict).toBe("allow");

    await stage({ at, files: { "a.ts": "x" } });

    expect(judged({ at }).reason).toStartWith("Refusing to commit code from HEAD:");
  });

  // git shortens the branch to heads/main once a tag is named main too, which is no longer the base.
  it("is refused on main when a tag is named main too, holding only content", async () => {
    const at = await repository({ branch: "main", files: { "ccgh.json": '{"content":"docs/x"}' } });

    record(at);
    git({ at, args: ["tag", "main"] });
    await stage({ at, files: { "docs/x/a/index.md": "x" } });

    const { verdict, reason } = judged({ at });

    expect(verdict).toBe("refuse");
    expect(reason).toStartWith("Refusing to commit while main is checked out.");
  });
});

describe("the branch, as the hooks read it", () => {
  it("is the same before and after its first commit, slashes included", async () => {
    const at = await repository({ branch: "fix/a/b" });

    expect(shell({ directory: at }).currentBranch()).toBe("fix/a/b");
    expect(shell({ directory: at }).hasCommits()).toBe(false);

    record(at);

    expect(shell({ directory: at }).currentBranch()).toBe("fix/a/b");
    expect(shell({ directory: at }).hasCommits()).toBe(true);
  });

  it("cannot be read outside a repository, which breaks the rules rather than passing them", () => {
    expect(() => shell({ directory: root }).currentBranch()).toThrow();
    expect(() => shell({ directory: root }).hasCommits()).toThrow();
  });
});
