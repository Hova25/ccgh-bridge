import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fake } from "../../hooks/fake-context";
import { decide as protectMainBranch } from "../../hooks/rules/protect-main-branch";
import { shell as hookShell } from "../../hooks/shell";
import { type Run, shellRun } from "../default-branch";
import { rulesetText } from "../ruleset";
import { run as init } from "./init";
import { run as validate } from "./validate";

let parent = "";
let project = "";

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: project, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const signedOut: Run = (input) => {
  if (input.command === "gh") throw new Error("please run: gh auth login");

  return shellRun(input);
};

const put = async (file: string, text: string) => {
  await mkdir(dirname(join(project, file)), { recursive: true });
  await writeFile(join(project, file), text, "utf8");
};

const read = (file: string) => readFile(join(project, file), "utf8");
const staged = () => git("ls-files", "-z").split("\0").filter(Boolean).sort();

const prepare = async (shell = signedOut) => {
  let out = "";
  let error = "";
  const stdout = spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out += String(chunk);
    return true;
  });
  const stderr = spyOn(process.stderr, "write").mockImplementation((chunk) => {
    error += String(chunk);
    return true;
  });

  try {
    return {
      code: await init({ argv: [], cwd: project, shell }),
      out: () => out,
      error: () => error,
    };
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
  }
};

const own = [
  ".github/workflows/ccgh-fixes.yml",
  ".github/workflows/ccgh-push.yml",
  ".github/workflows/ccgh-reconcile.yml",
  ".github/workflows/ccgh-sync.yml",
  ".github/workflows/ccgh-validate.yml",
  ".gitignore",
  "CLAUDE.md",
  "README.md",
  "ccgh.json",
  "docs/ccgh-bridge/ccgh/index.md",
];

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "ccgh-start-"));
  project = join(parent, "my project");
  await mkdir(project);
  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe("ccgh init in an empty repository", () => {
  it("writes and stages its own files, commits nothing and opens no worktree", async () => {
    const { code } = await prepare();

    expect(code).toBe(0);
    expect(staged()).toEqual([...own].sort());
    expect(git("rev-list", "--all")).toBe("");
    expect(existsSync(join(parent, "worktrees"))).toBe(false);
    expect(await read(".ccgh/github/ruleset.json")).toBe(rulesetText);
    expect(await read("README.md")).toStartWith("# my project\n");
  });

  it("writes content that ccgh validate accepts, with checks nobody has chosen", async () => {
    await prepare();

    const lines: string[] = [];
    const written = spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    try {
      expect(await validate({ argv: [], cwd: project, environment: {} })).toBe(0);
    } finally {
      written.mockRestore();
    }

    expect(lines.join("")).toContain("warn  check is missing");
    expect(JSON.parse(await read("ccgh.json"))).not.toHaveProperty("check");
  });

  // Claude reads both files in every session: told of an adoption, it proposes to open one.
  it("sends nobody to an adoption that a started project does not have", async () => {
    await prepare();

    const block = (await read("CLAUDE.md")).replace(/\s+/g, " ");
    const domain = (await read("docs/ccgh-bridge/ccgh/index.md")).replace(/\s+/g, " ");

    expect(staged().filter((file) => file.includes("/iterations/"))).toEqual([]);
    expect(block).toContain(
      "A repository started from nothing has that domain without an iteration: its first iteration is the project's skeleton",
    );
    expect(block).not.toContain("A repository that has just run `ccgh init`");
    expect(domain).not.toContain("the iteration that adopted it");
  });

  it("records the base, without which the hooks would guard main alone", async () => {
    git("branch", "-m", "develop");
    expect((await prepare()).code).toBe(0);
    expect(JSON.parse(await read("ccgh.json")).base).toBe("develop");

    git("commit", "-q", "-m", "Start with ccgh");

    const input = { tool_input: { command: 'git commit -m "second"' } };
    const context = hookShell({ directory: project });
    const without = fake({
      currentBranch: () => "develop",
      hasCommits: () => true,
      configuration: () => ({}),
    });

    expect(protectMainBranch({ input, context })).toContain("while develop is checked out");
    expect(protectMainBranch({ input, context: without })).toBeNull();
  });

  it("ignores the secrets and the settings of one machine, and keeps the example", async () => {
    await prepare();
    await put(".env.local", "A=1");
    await put("api/.env", "A=1");
    await put("api/.env.example", "A=");
    await put(".claude/settings.local.json", "{}");

    const seen = git("ls-files", "--others", "--exclude-standard").trim();

    expect(seen).toBe("api/.env.example");
  });

  it("lists what was there without staging it, and what was staged before", async () => {
    await put("src/index.ts", "export {};\n");
    await put("notes.txt", "mine\n");
    git("add", "notes.txt");

    const { out } = await prepare();

    expect(staged()).toEqual([...own, "notes.txt"].sort());
    expect(out()).toContain("Staged before, so in this commit too:\n  notes.txt\n");
    expect(out()).toMatch(/Here and not staged\.[^\n]*\n {2}src\/\n/);
  });

  it("reports a secret first, and stages none", async () => {
    await put(".env", "TOKEN=abc");
    await put(".gitignore", "node_modules/\n");
    await put(".claude/settings.local.json", "{}");

    const { out } = await prepare();
    const said = out();

    expect(staged()).not.toContain(".env");
    expect(said.indexOf("Look at this first")).toBeLessThan(said.indexOf("Prepared on main"));
    expect(said).toContain("  .env is not ignored by git; add it to .gitignore");
    expect(said).toContain("  .claude/settings.local.json is not ignored by git");
    expect(said).not.toContain("abc");
    // The file is the project's own: the lines it lacks are given, never written.
    expect(await read(".gitignore")).toBe("node_modules/\n");
    expect(said).toContain("Add these lines to it:\n  .ccgh/\n  .claude/settings.local.json\n");
  });

  it("says that a secret is staged already, and that one is ignored from now on", async () => {
    await put(".env", "TOKEN=abc");
    await put("api/.env", "TOKEN=abc");
    git("add", ".env");

    const { out } = await prepare();

    expect(out()).toContain("  .env is staged already, and would enter the commit");
    expect(out()).toContain(
      "  api/.env was not ignored by git; the .gitignore written now ignores",
    );
  });

  it("completes CLAUDE.md and ccgh.json, and shows what it adds", async () => {
    await put("CLAUDE.md", "# Mine\n");
    await put("ccgh.json", '{ "title": "Mine" }\n');

    const { out } = await prepare();

    expect(await read("CLAUDE.md")).toStartWith("# Mine\n");
    expect(JSON.parse(await read("ccgh.json")).title).toBe("Mine");
    expect(out()).toContain('    + "base": "main"');
    expect(out()).not.toContain('    + "title"');
    expect(out()).toMatch(/CLAUDE\.md\n {4}\+ the ccgh block, lines 3 to \d+/);
    expect(out()).toContain("\ngit diff --cached -- CLAUDE.md\n");
    expect(git("diff", "--cached", "--", "CLAUDE.md")).toContain("\n+<!-- ccgh:begin");
  });

  it("explains .claude/settings.json without staging it or showing its values", async () => {
    await put(
      ".claude/settings.json",
      '{ "enabledPlugins": { "ccgh@ccgh-bridge": true }, "env": { "TOKEN": "abc" } }',
    );

    const { out } = await prepare();

    expect(staged()).not.toContain(".claude/settings.json");
    expect(out()).toContain("plugins it enables: ccgh@ccgh-bridge");
    expect(out()).toContain("other settings, whose values are not shown: env");
    expect(out()).toContain("\ngit add .claude/settings.json\n");
    expect(out()).toContain("worktree");
    expect(out()).not.toContain("abc");
  });

  it("gives the GitHub steps in order, only the private form, and no wider right", async () => {
    const said = (await prepare()).out();
    const steps = [
      'git commit -m "Start with ccgh"',
      "gh repo create --source=. --private --remote=origin --push",
      "-f default_workflow_permissions=read -F can_approve_pull_request_reviews=true",
      "gh repo edit --delete-branch-on-merge",
      "--input .ccgh/github/ruleset.json",
      "\nccgh doctor\n",
      "\n/ccgh:open-iteration <domain>/skeleton\n",
      "\nccgh scaffold task <domain>/<iteration> configure-the-checks --checks\n",
    ].map((step) => said.indexOf(step));

    expect(steps).not.toContain(-1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(said).toContain("gh auth login");
    expect(said).toContain("GitHub Pro or a public repository");
    expect(said).not.toContain("--public");
    expect(said).not.toContain("=write");
  });

  it("does the same thing again before the commit, and doubles nothing", async () => {
    await prepare();

    const before = await Promise.all(own.map(read));
    const { code, out } = await prepare();

    expect(code).toBe(0);
    expect(await Promise.all(own.map(read))).toEqual(before);
    expect(staged()).toEqual([...own].sort());
    expect(out()).not.toContain("Staged before");
  });

  it("puts everything back when it fails on the way", async () => {
    await put("CLAUDE.md", "# Mine\n");
    await put(".gitignore", "docs/\n");
    git("add", "CLAUDE.md");

    const index = await readFile(join(project, ".git", "index"));
    const { code, error } = await prepare();

    expect(code).toBe(1);
    expect(error()).toContain("start abandoned");
    expect(await read("CLAUDE.md")).toBe("# Mine\n");
    expect(await readFile(join(project, ".git", "index"))).toEqual(index);

    for (const made of [".github", ".ccgh", "docs", "README.md", "ccgh.json"]) {
      expect(existsSync(join(project, made)), made).toBe(false);
    }
  });

  it("writes nothing when a GitHub repository exists and gh cannot say its branch", async () => {
    const remote = join(parent, "remote.git");

    git("init", "-q", "--bare", remote);
    git("remote", "add", "origin", remote);

    const { code, error } = await prepare();

    expect(code).toBe(1);
    expect(error()).toContain("refusing to start");
    expect(error()).toContain("gh auth login");
    expect(git("status", "--porcelain")).toBe("");
  });
});
