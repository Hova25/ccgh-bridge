import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "../tests/processes";
import { decide as checkStagedFiles } from "./rules/check-staged-files";
import { decide as enforceIterationIsolation } from "./rules/enforce-iteration-isolation";
import { decide as requireAHome } from "./rules/require-a-home";
import { shell } from "./shell";

let directory = "";

const configure = (check: string[]) =>
  writeFile(join(directory, "ccgh.json"), JSON.stringify({ check }), "utf8");

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "ccgh-shell-"));
  await mkdir(join(directory, ".git"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("the shell's check", () => {
  it("reports nothing when every command passes", async () => {
    await configure(["bun --version"]);

    expect(shell({ directory }).check()).toBe("");
  });

  it("reports a command that cannot start, rather than taking silence for a pass", async () => {
    await configure(["no-such-check-command-anywhere"]);

    expect(shell({ directory }).check()).toMatch(/^no-such-check-command-anywhere: could not run/);
  });

  it.skipIf(process.platform !== "win32")(
    "says that Windows refused a program, before what the command printed",
    async () => {
      const refused = join(directory, "tool.exe");

      await writeFile(refused, "not a program", "utf8");
      await writeFile(join(directory, "package.json"), '{ "scripts": { "lint": "./tool.exe x" } }');
      await configure([refused, "bun run lint"]);

      const said = shell({ directory }).check();

      expect(said).toStartWith(`Windows did not start ${refused}.`);
      expect(said).toContain("Windows did not start a program of `./tool.exe x`.");
      expect(said).toContain('error: script "lint" exited');
    },
  );

  it("reports a command that fails without printing anything", async () => {
    await configure(["bun -e process.exit(3)"]);

    expect(shell({ directory }).check()).toMatch(/exited with 3/);
  });

  it("runs each command as written, in the repository's root, with nothing appended", async () => {
    await configure(["bun -e console.log(process.cwd(),process.argv.length);process.exit(1)"]);
    await mkdir(join(directory, "deep", "deeper"), { recursive: true });

    const said = shell({ directory: join(directory, "deep", "deeper") }).check();
    const [, where, count] = said.match(/^(.+) (\d+)$/) ?? [];

    // macOS keeps its temporary directory behind a link, and a process names the place it leads to.
    expect(realpathSync(where as string)).toBe(realpathSync(directory));
    expect(count).toBe("1");
  });
});

describe("a check that only a shell could run whole", () => {
  const scripts = async () => {
    await writeFile(join(directory, "passes.ts"), "", "utf8");
    await writeFile(join(directory, "fails.ts"), 'throw new Error("it ran")', "utf8");
  };

  it.each([
    "bun passes.ts && bun fails.ts",
    "bun passes.ts ; bun fails.ts",
    "bun passes.ts | bun fails.ts",
    "bun passes.ts\nbun fails.ts",
  ])("is never taken for a pass: %j", async (check) => {
    await scripts();
    await configure([check]);

    expect(shell({ directory }).check()).toMatch(/list each command on its own/);
  });

  it("keeps none of the others from running", async () => {
    await scripts();
    await configure(["bun passes.ts && bun passes.ts", "bun fails.ts"]);

    expect(shell({ directory }).check()).toContain("it ran");
  });

  it("is not a command whose words are quoted", async () => {
    await configure(['bun -e "process.exit(process.argv.length - 2)" "two words"']);

    expect(shell({ directory }).check()).toBe("");

    await configure(['bun -e "process.exit(1)"']);

    expect(shell({ directory }).check()).toMatch(/exited with 1/);
  });
});

// git writes a name that holds an accent, a quote or a tab between quotes and in octal, unless it
// is asked for the names as they are. The rules compare names, so they need the real ones.
describe("the staged files", () => {
  const input = { tool_name: "Bash", tool_input: { command: "git commit -m x" } };

  const stage = async (files: string[]) => {
    await rm(join(directory, ".git"), { recursive: true });

    for (const file of files) {
      await mkdir(dirname(join(directory, file)), { recursive: true });
      await writeFile(join(directory, file), "x\n", "utf8");
    }

    for (const args of [
      ["init", "-q", "-b", "main"],
      ["add", "--", ...files],
    ]) {
      expect(spawnSync(["git", ...args], { cwd: directory }).exitCode).toBe(0);
    }

    // The branch is given: which one is checked out is not what is asked here.
    return { ...shell({ directory }), currentBranch: () => "main" };
  };

  it.each(["src/plain.ts", "src/café.ts", "src/日本.ts", "src/two words.ts", " leading.ts"])(
    "are named as they are: %s",
    async (file) => {
      expect((await stage([file])).stagedFiles()).toEqual([file]);
    },
  );

  // Windows allows neither character in a name.
  it.skipIf(process.platform === "win32")(
    "are named as they are, quotes and tabs too",
    async () => {
      const files = ["src/a\tb.ts", 'src/say "hi".ts'];

      expect((await stage(files)).stagedFiles()).toEqual(files);
    },
  );

  it("are none when nothing is staged", async () => {
    expect((await stage([])).stagedFiles()).toEqual([]);
    expect(shell({ directory }).stagedChanges()).toEqual([]);
  });

  // A deleted file is nowhere to be read, and the code that called it no longer builds.
  it("count, among the changes, a file deleted and both names of a file moved", async () => {
    await stage(["src/A.kt", "src/B.kt"]);

    for (const args of [
      ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "x"],
      ["rm", "-q", "src/A.kt"],
      ["mv", "src/B.kt", "B.md"],
    ]) {
      expect(spawnSync(["git", ...args], { cwd: directory }).exitCode).toBe(0);
    }

    expect(shell({ directory }).stagedChanges()).toEqual(["B.md", "src/A.kt", "src/B.kt"]);

    await configure(["no-such-check-command-anywhere"]);

    expect(checkStagedFiles({ input, context: shell({ directory }) })).toContain("could not run");
  });

  it("have their check run, whatever their names hold", async () => {
    await configure(["no-such-check-command-anywhere"]);
    const context = await stage(["src/café.ts"]);

    expect(checkStagedFiles({ input, context })).toContain("could not run");
  });

  it("are refused when two iterations are mixed, whatever their names hold", async () => {
    await writeFile(join(directory, "ccgh.json"), '{ "content": "notes" }', "utf8");
    const context = await stage([
      "notes/a/iterations/2026-01-01-0900-x/é.md",
      "notes/b/iterations/2026-01-01-0900-y/é.md",
    ]);

    expect(enforceIterationIsolation({ input, context })).toContain("more than one iteration");
  });

  it("are accepted when they are all content, whatever their names hold", async () => {
    await writeFile(join(directory, "ccgh.json"), '{ "content": "notes" }', "utf8");
    const context = await stage(["notes/plugin/guide/été.md"]);

    expect(requireAHome({ input, context })).toBeNull();
  });
});
